import gzip
from http.client import HTTPConnection
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

from archives import Archives
from dashboard import Dashboard
from metrics import Sampler
from pages import VIEW_RELEASE, archive_delta
from runtime import Runtime
from service import writer_lock


class DashboardTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.world = Runtime(self.root, now=time.time() - 10)
        self.addCleanup(self.world.close)
        self.sampler = Sampler(self.root, self.world.start)
        self.archives = Archives(self.root)
        server = self.server = Dashboard(("127.0.0.1", 0), self.archives, 18765, Sampler(self.root))
        self.addCleanup(server.server_close)
        server.publish(self.step(0))
        threads = [threading.Thread(target=server.serve_forever, args=(.02,)),
                   threading.Thread(target=server.sample_fast)]
        for thread in threads:
            thread.start()
            self.addCleanup(thread.join, 5)
        self.addCleanup(server.stop)

    def step(self, seconds):
        return self.world.step(self.world.start + seconds, self.sampler)

    def request(self, path, headers=None, method="GET", body=None):
        connection = HTTPConnection(*self.server.server_address, timeout=5)
        self.addCleanup(connection.close)
        connection.request(method, path, headers=headers or {}, body=body)
        response = connection.getresponse()
        self.addCleanup(response.close)
        return response

    def fetch(self, path):
        r = self.request(path)
        self.assertEqual(r.status, 200, path)
        return json.load(r)

    def test_templates_initial_state_and_offline_download(self):
        for path, marker in [("/", b"function paintRiver("), ("/logs", b"watchBar"),
                             ("/replay.html", b"const live=false;")]:
            r = self.request(path, {"Accept-Encoding": "gzip"})
            self.assertEqual(r.status, 200)
            self.assertEqual(r.getheader("Content-Encoding"), "gzip")
            self.assertEqual(r.getheader("X-Tide-View"), VIEW_RELEASE)
            page = gzip.decompress(r.read())
            self.assertIn(marker, page)
            self.assertNotIn(b"/*PACKET*/", page)
            self.assertNotIn(b"__TIDE_VIEW__", page)
            if path != "/logs":
                for group in (b'class="stats"', b'class="telemetry"', b'id="detailCsv"'):
                    self.assertNotIn(group, page)
                for control in (b'id="csv"', b'id="weatherGrid"', b'id="crewReview"'):
                    self.assertIn(control, page)
        self.assertIn("attachment", r.getheader("Content-Disposition"))
        state = self.fetch("/state.json")
        self.assertEqual(state["start"], self.world.start)
        self.assertEqual(state["frames"][0][0], 0)
        self.assertEqual(len(state["decisions"]), 1)
        self.assertEqual(self.fetch("/health.json")["indexed"], len(state["events"]))
        self.assertEqual(len(self.fetch("/live.json")["points"][-1]), 21)

    def test_data_volume_space_warning_and_recovery(self):
        # Unit tests use /tmp, a 32 MiB tmpfs in Compose. The smoke test checks real /data.
        with patch("archives.shutil") as disk:
            for seconds, free_mib in [(10, 1023), (20, 1024)]:
                with self.subTest(free_mib=free_mib):
                    disk.disk_usage.return_value.free = free_mib * 1024**2
                    self.server.publish(self.step(seconds))
                    disk.disk_usage.assert_called_with(self.root)
                    health = self.fetch("/health.json")
                    self.assertEqual(health["freeMiB"], free_mib)
                    self.assertEqual(health["ok"], free_mib >= 1024, health)
                    expected = ["数据卷可用空间不足 1 GiB"] if free_mib < 1024 else []
                    self.assertEqual(health["issues"], expected)

    def test_sse_full_pulse_and_incremental_replay(self):
        stream = self.request("/events?delta=1")
        self.assertEqual(stream.status, 200)
        self.assertIn("text/event-stream", stream.getheader("Content-Type"))

        def read_event(name):
            for _ in range(20):
                line = stream.readline()
                if line == f"event: {name}\n".encode():
                    return json.loads(stream.readline().removeprefix(b"data: "))
                self.assertTrue(line)
            self.fail(f"missing event {name}")

        original = read_event("archive")
        self.assertEqual(len(read_event("pulse")[-1]), 21)
        self.server.publish(self.step(15))
        delta = read_event("delta")
        self.assertEqual(delta, archive_delta(original, self.fetch("/state.json")))
        self.assertGreater(delta["set"]["last"], original["last"])

    def test_journal_rollover_and_index_rebuild(self):
        self.server.publish(self.step(86399))
        self.server.publish(self.step(86400))
        archived = self.fetch("/day/0.json")
        self.assertEqual(archived["status"], "completed")
        self.assertEqual(archived["clockFrom"], 0)
        self.assertEqual(archived["observedThrough"], 5760)
        self.assertEqual(self.request("/day/0").status, 200)
        self.assertEqual(self.request("/day/1.json").status, 404)
        log = self.fetch("/journal?" + urlencode(dict(view="calendar", q="诊所", place="east")))
        self.assertEqual(log["start"], self.world.start)
        self.assertEqual(log["day"], 1)
        self.assertEqual(log["days"], [0])
        self.assertEqual(log["clockFrom"], 0)
        self.assertTrue(any("开诊" in message for _, message, _ in log["events"]))
        archive = Archives(self.root)
        archive.journal = self.root / "rebuilt.sqlite3"
        rebuilt = archive.publish(self.step(86400))
        self.assertEqual(archive.query({}, rebuilt), self.fetch("/journal"))

    def test_presence_on_remapped_port(self):
        headers = {"Host": "localhost:18765", "Origin": "http://localhost:18765",
                   "Content-Type": "application/json"}
        for tab, active, count in [("1", True, 1), ("2", True, 1), ("1", False, 1), ("2", False, 0)]:
            data = json.dumps(dict(device="a" * 32, tab=tab * 32, active=active))
            response = self.request("/presence", headers, "POST", data)
            self.assertEqual(response.status, 200)
            self.assertEqual(json.load(response)["count"], count)

    def test_single_writer_and_release(self):
        with writer_lock(self.root):
            with self.assertRaises(RuntimeError):
                with writer_lock(self.root):
                    self.fail("a data volume must only have one writer")
        with writer_lock(self.root):
            pass
