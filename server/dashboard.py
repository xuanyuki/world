"""Local dashboard, live events, polling and read-only archive queries."""
import gzip
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import re
import sqlite3
import threading
import time
from urllib.parse import parse_qsl
import zlib

from island_v3 import SPEED
from pages import LOGS, SYSTEM, VIEW_RELEASE, StreamBases, StreamFrame, html, serialized
from system_info import system_snapshot
from lan import local_request


class Presence:
    """In-memory leases for visible dashboard tabs. Only publish the aggregate."""
    LEASE = 12

    def __init__(self):
        self.tabs = {}
        self.departed = {}
        self.lock = threading.Lock()
        self.next_expiry = float('inf')
        # A new process must supersede counts cached in reconnecting tabs.
        self.current = dict(count=0, revision=time.time_ns() // 1000)

    def _refresh(self):
        self.next_expiry = min(self.tabs.values(), default=float('inf'))
        count = len({device for device, _ in self.tabs})
        if count != self.current['count']:
            # Replace, never mutate, so a delayed HTTP reply cannot overwrite
            # a newer count delivered on a different connection.
            self.current = dict(count=count, revision=max(self.current['revision'] + 1, time.time_ns() // 1000))

    def _expire(self, now):
        # Deadlines follow insertion order under the same monotonic clock.
        while self.departed and next(iter(self.departed.values())) <= now:
            del self.departed[next(iter(self.departed))]
        if now >= self.next_expiry:
            for key in [key for key, deadline in self.tabs.items() if deadline <= now]:
                del self.tabs[key]
            self._refresh()

    def snapshot(self, now=None):
        with self.lock:
            self._expire(time.monotonic() if now is None else now)
            return self.current

    def expire(self):
        self.snapshot()

    def wait_timeout(self):
        with self.lock:
            return max(0, min(6, self.next_expiry - time.monotonic()))

    def update(self, device, tab, active, now=None):
        with self.lock:
            if now is None:
                now = time.monotonic()
            self._expire(now)
            key = device, tab
            if key in self.departed:
                return self.current
            if active:
                if len(self.tabs) >= 4096 and key not in self.tabs:
                    raise OverflowError
                self.tabs[key] = now + self.LEASE
            else:
                self.tabs.pop(key, None)
                # A visit gets a fresh tab ID. Its leave can overtake even the
                # first POST, so suppress late arrivals for one lease interval.
                if len(self.departed) >= 4096:
                    del self.departed[next(iter(self.departed))]
                self.departed[key] = now + self.LEASE
            self._refresh()
            return self.current


def accepts_gzip(headers):
    """Require explicit client support. A named refusal beats a wildcard."""
    fields = headers.get_all("Accept-Encoding", []) if hasattr(headers,"get_all") else [headers.get("Accept-Encoding","")]
    weights = {}
    for field in fields:
        for part in field.lower().split(","):
            name, *params = [s.strip() for s in part.split(";")]
            if name not in ("gzip", "*", "identity"):
                continue
            q = 1.0
            if params:
                match = re.fullmatch(r"q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)",params[0])
                q = float(match[1]) if match and len(params)==1 else 0
            weights[name] = min(q,weights.get(name,1.0))
    weight = weights.get("gzip",weights.get("*",0))
    return weight > 0 and weight >= weights.get("identity",0)


def fresh_points(points):
    # Match the page's seven-second live-data window, including after idle.
    return bool(points) and time.time()-points[-1][0] <= 7


class Dashboard(ThreadingHTTPServer):
    def __init__(self, address, archives, public_port, sampler):
        self.archives = archives
        self.bases = StreamBases()
        self.presence = Presence()
        self.updates = threading.Condition()
        self.shutdown_event = threading.Event()
        self.watchers = self.poll_until = 0
        self.state = self.report = None
        self.fast = []
        self.sampler = sampler
        self.full_frame, self.change_frame, self.pulse_frame = StreamFrame(), StreamFrame(), StreamFrame()
        super().__init__(address, Reader)
        self.ports = {public_port or self.server_port, self.server_port}

    def get_request(self):
        sock, address = super().get_request()
        sock.settimeout(5)
        return sock, address

    def publish(self, today):
        state = self.archives.publish(today)
        report = self.archives.health(state)
        if self.report is None or self.report["issues"] != report["issues"]:
            logging.info("观测检查 %s", "、".join(report["issues"]) or "正常")
        self.presence.expire()
        with self.updates:
            self.state, self.report = state, report
            self.updates.notify_all()

    def sample_fast(self):
        # Pulse statistics are independent of the sampler that drives the world.
        while not self.shutdown_event.is_set():
            with self.updates:
                self.updates.wait_for(lambda: self.watchers or self.poll_until > time.monotonic()
                                      or self.shutdown_event.is_set())
            if self.shutdown_event.is_set():
                break
            try:
                row = self.sampler.fast_sample(time.time())
                with self.updates:
                    self.fast = [r for r in self.fast if row[0] - 60 <= r[0] < row[0]][-30:] + [row]
                    self.updates.notify_all()
            except (OSError, ValueError, TypeError):
                logging.exception("无法获取实时统计")
            self.shutdown_event.wait(2)

    def stop(self):
        self.shutdown_event.set()
        with self.updates:
            self.updates.notify_all()
        self.shutdown()


class Reader(BaseHTTPRequestHandler):
    server_version = "Tide"
    sys_version = ""

    def log_message(self, *args):
        pass

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        if self.path != "/presence":
            return self.send_error(404)
        host = self.headers.get("Host")
        if (not local_request(self, self.server.ports)
                or self.headers.get("Origin") != f"http://{host}"
                or self.headers.get("Sec-Fetch-Site","same-origin") != "same-origin"):
            return self.send_error(403)
        if self.headers.get_content_type() != "application/json":
            return self.send_error(415)
        try:
            size = int(self.headers.get("Content-Length","0"))
            if not 1 <= size <= 256 or self.headers.get("Transfer-Encoding"):
                return self.send_error(400)
            record = json.loads(self.rfile.read(size).decode("utf8"))
            if (type(record) is not dict or set(record) != {"device","tab","active"}
                    or type(record["active"]) is not bool or
                    not all(isinstance(record[key],str) and re.fullmatch("[0-9a-f]{32}",record[key])
                            for key in ("device","tab"))):
                return self.send_error(400)
            counter = self.server.presence
            with self.server.updates:
                previous = counter.snapshot()
                result = counter.update(**record)
                if result is not previous:
                    self.server.updates.notify_all()
            content = serialized(result).encode()
        except (ValueError, TimeoutError):
            return self.send_error(400)
        except OverflowError:
            return self.send_error(503)
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        try:
            self.wfile.write(content)
        except (ConnectionError, TimeoutError):
            pass

    def stream(self):
        feed = self.server
        # Old clients still receive a full first archive without event IDs.
        resume = re.fullmatch(r"/events\?delta=1&base=([0-9a-f]{24}|)", self.path)
        incremental = resume is not None or self.path == "/events?delta=1"
        self.send_response(200)
        self.send_header("Content-Type","text/event-stream; charset=utf-8")
        self.send_header("Cache-Control","no-cache, no-store, no-transform")
        self.send_header("X-Accel-Buffering","no")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Cross-Origin-Resource-Policy","same-origin")
        self.end_headers()
        if self.command=="HEAD":
            return
        with feed.updates:
            feed.watchers+=1
            feed.updates.notify_all()
        try:
            self.wfile.write(b"retry: 3500\n\n")
            sent_state=sent_points=sent_presence=None
            if resume:
                # Native EventSource retries the original URL after disconnects.
                # Its last delivered state ID takes precedence over the HTML boot ID.
                key = self.headers.get("Last-Event-ID", resume[1])
                sent_state = self.server.bases.resume(key)
            while not feed.shutdown_event.is_set():
                with feed.updates:
                    feed.updates.wait_for(lambda: feed.state is not sent_state or feed.fast is not sent_points
                                     or feed.presence.snapshot() is not sent_presence or feed.shutdown_event.is_set(),
                                     timeout=feed.presence.wait_timeout())
                    current,points=feed.state,feed.fast
                    viewers=feed.presence.snapshot()
                buf=[]
                if current is not sent_state:
                    if resume:
                        buf.append(f"id: {self.server.bases.token(current)}\n".encode())
                    if incremental and sent_state is not None:
                        buf.append(feed.change_frame.encode("archive",current,sent_state))
                    else:
                        buf.append(feed.full_frame.encode("archive",current))
                    sent_state=current
                if current["status"]=="running" and points is not sent_points and fresh_points(points):
                    if resume:
                        # The live viewer only consumes the latest sample time.
                        buf.append(("event: pulse\ndata: "+serialized([[points[-1][0]]])+"\n\n").encode())
                    else:
                        buf.append(feed.pulse_frame.encode("pulse",points))
                sent_points=points
                if viewers is not sent_presence:
                    buf.append(("event: presence\ndata: "+serialized(viewers)+"\n\n").encode())
                    sent_presence=viewers
                self.wfile.write(b"".join(buf) if buf else b": heartbeat\n\n")
                self.wfile.flush()
                if current["status"]!="running":
                    break
        except (ConnectionError,TimeoutError):
            pass
        finally:
            with feed.updates:
                feed.watchers-=1

    def do_GET(self):
        feed = self.server
        if not local_request(self, feed.ports):
            return self.send_error(403)
        if self.headers.get("Sec-Fetch-Site") == "cross-site" and self.headers.get("Sec-Fetch-Mode") != "navigate":
            return self.send_error(403)
        data = feed.state
        if not data:
            return self.send_error(503)
        url = self.path.partition("?")[0]
        if url=="/events":
            return self.stream()
        if url in ("/", "/index.html"):
            body = html(data, True, self.server.bases.token(data))
            mime = "text/html"
        elif (match:=re.fullmatch(r"/day/([0-9]{1,6})(\.json)?",url)):
            day=int(match[1])
            if day not in data.get('days',[]):
                return self.send_error(404)
            # Range playback can cross a volume boundary without reloading the
            # viewer. Read at most one previously sealed volume per request.
            try:
                archived=dict(feed.archives.read(day),days=data['days'],
                              observedThrough=round(data['frames'][-1][0]*SPEED))
                # Navigate from a sealed pre-upgrade volume to later volumes
                # without changing the compressed data on disk.
                if 'clockFrom' in data:
                    archived['clockFrom'] = data['clockFrom']
            except (OSError, EOFError, ValueError, zlib.error):
                return self.send_error(503)
            if match[2]:
                body=serialized(archived)
                mime='application/json'
            else:
                body=html(archived,False)
                mime='text/html'
        elif url in ("/logs", "/logs/"):
            body=LOGS
            mime="text/html"
        elif url in ("/system", "/system/"):
            body = SYSTEM
            mime = "text/html"
        elif url == "/system.json":
            with feed.updates:
                # Pair the report and its state, then release the publisher lock
                # before serializing up to a day of minute measurements.
                data, report = feed.state, feed.report
            try:
                snapshot = system_snapshot(data, report, "container", self.path.partition("?")[2])
            except ValueError:
                return self.send_error(400)
            body = serialized(snapshot)
            mime = "application/json"
        elif url == "/replay.html":
            body = html({k: v for k, v in data.items() if k != "days"}, False)
            mime = "text/html"
        elif url == "/state.json":
            body = serialized(data)
            mime = "application/json"
        elif url == "/health.json":
            report=feed.report
            if not report or time.time()-report['checked']>55:
                report=dict(ok=False,issues=['等待新一轮观测检查'])
            body=serialized(report)
            mime="application/json"
        elif url == "/journal":
            try:
                pairs=parse_qsl(self.path.partition("?")[2],keep_blank_values=True,
                                strict_parsing=True,max_num_fields=10)
                if len(dict(pairs))!=len(pairs):
                    raise ValueError("duplicate journal filter")
                body=serialized(feed.archives.query(dict(pairs), data))
            except ValueError:
                return self.send_error(400)
            except (OSError, sqlite3.Error):
                return self.send_error(503)
            mime="application/json"
        elif url == "/live.json":
            with feed.updates:
                if feed.state["status"]=="running":
                    feed.poll_until=time.monotonic()+8
                    feed.updates.notify_all()
                    feed.updates.wait_for(lambda: fresh_points(feed.fast) or feed.state["status"]!="running"
                                     or feed.shutdown_event.is_set(), timeout=1)
                data,points=feed.state,feed.fast
            body=serialized(dict(points=points if data["status"]=="running" and fresh_points(points) else [],
                                 last=data["last"],status=data["status"],presence=feed.presence.snapshot()))
            mime="application/json"
        else:
            return self.send_error(404)
        content = body.encode("utf-8")
        negotiate = url != "/live.json"
        use_gzip = False
        if negotiate and len(content) >= 512 and accepts_gzip(self.headers):
            encoded = gzip.compress(content, compresslevel=4, mtime=0)
            if len(encoded) < len(content):
                content, use_gzip = encoded, True
        self.send_response(200)
        if url == "/replay.html":
            self.send_header("Content-Disposition", 'attachment; filename="world-replay.html"')
        self.send_header("X-Tide-View", VIEW_RELEASE)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        if negotiate:
            self.send_header("Vary", "Accept-Encoding")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; "
                         "script-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(content)
            except (ConnectionError, TimeoutError):
                return
