"""Exercise the running Compose service and compare before and after recreation."""
from contextlib import closing
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import sys
import time


def connect():
    return HTTPConnection("127.0.0.1", int(os.environ.get("WORLD_PORT", 8765)), timeout=15)


def fetch(path):
    with closing(connect()) as connection:
        connection.request("GET", path)
        with connection.getresponse() as response:
            assert response.status == 200, (path, response.status)
            return response.read()


def check():
    health = json.loads(fetch("/health.json"))
    assert health["ok"], health
    assert b'id="isle"' in fetch("/")
    assert b'watchBar' in fetch("/logs")
    system = fetch("/system")
    assert b'id="chart"' in system and system == fetch("/system/")
    snapshot = json.loads(fetch("/system.json"))
    assert snapshot["source"] == "container" and len(snapshot["minutes"][-1]) == 21
    assert "frames" not in snapshot and "events" not in snapshot
    assert b'const live=false;' in fetch("/replay.html")
    first = json.loads(fetch("/state.json"))
    assert len(first["minutes"][-1]) == 21 and snapshot["start"] == first["start"]
    assert first["events"] and first["harbor"]
    assert json.loads(fetch("/journal"))["start"] == first["start"]
    assert json.loads(fetch("/live.json"))["points"]
    with closing(connect()) as connection:
        connection.request("GET", "/events?delta=1")
        with connection.getresponse() as stream:
            assert stream.status == 200
            seen = set()
            deadline = time.monotonic() + 25
            while time.monotonic() < deadline and len(seen) < 3:
                line = stream.readline()
                assert line, "event stream closed"
                if line.startswith(b"event: "):
                    name = line[7:].strip()
                    if name in (b"archive", b"pulse", b"delta"):
                        seen.add(name)
            assert len(seen) == 3, seen
    state = json.loads(fetch("/state.json"))
    assert state["last"] > first["last"]
    marker = Path(sys.argv[1])
    identity = [state["start"], state["habitat"]["seed"], state["minutes"][0], state["events"][0]]
    if marker.exists():
        assert json.loads(marker.read_text(encoding="utf-8")) == identity, "world changed after restart"
        print("Original world, sampler and journal preserved")
    else:
        marker.write_text(json.dumps(identity), encoding="utf-8")
    print("Live dashboard, SSE, rolling replay and journal OK")


if __name__ == "__main__":
    check()
