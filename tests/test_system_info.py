"""Read-only host metrics must stay separate from island replay and activity."""
from copy import deepcopy
import gzip
from http.client import HTTPConnection
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest

from archives import Archives
from dashboard import Dashboard
from pages import SYSTEM, VIEW_RELEASE
from runtime import Runtime
from system_info import system_snapshot
from test_runtime import FixtureSampler


class SystemPageTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        self.world = Runtime(root, now=time.time() - 65)
        self.addCleanup(self.world.close)
        self.sampler = FixtureSampler()
        self.server = Dashboard(("127.0.0.1", 0), Archives(root), 18765, self.sampler)
        self.addCleanup(self.server.server_close)
        self.publish(0)
        thread = threading.Thread(target=self.server.serve_forever, args=(.02,))
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(self.server.stop)

    def publish(self, elapsed):
        self.server.publish(self.world.step(self.world.start + elapsed, self.sampler))

    def request(self, path, headers=None, method="GET", status=200):
        connection = HTTPConnection(*self.server.server_address, timeout=5)
        self.addCleanup(connection.close)
        connection.request(method, path, headers=headers or {})
        response = connection.getresponse()
        self.addCleanup(response.close)
        self.assertEqual(response.status, status, path)
        if status == 200:
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            self.assertEqual(response.getheader("X-Tide-View"), VIEW_RELEASE)
            self.assertEqual(response.getheader("Cross-Origin-Resource-Policy"), "same-origin")
        return response

    def test_routes_share_release_and_local_access_controls(self):
        for path in ("/system", "/system/"):
            page = self.request(path, {"Accept-Encoding": "gzip"})
            self.assertEqual(page.getheader("Content-Encoding"), "gzip")
            self.assertIn("text/html", page.getheader("Content-Type"))
            self.assertIn("frame-ancestors 'none'", page.getheader("Content-Security-Policy"))
            self.assertEqual(gzip.decompress(page.read()).decode(), SYSTEM)
        self.assertIn(VIEW_RELEASE, SYSTEM)
        self.assertNotIn("__TIDE_VIEW__", SYSTEM)
        self.assertIn("/system.json", SYSTEM)
        for path in ("/system", "/system.json"):
            self.assertEqual(self.request(path, method="HEAD").read(), b"")
            self.request(path, {"Host": "outside.invalid"}, status=403)
            self.request(path, {"Sec-Fetch-Site": "cross-site"}, status=403)
            self.request(path, method="POST", status=404)

    def test_only_new_minute_sends_history_and_reads_are_side_effect_free(self):
        original = deepcopy(self.server.state)
        response = self.request("/system.json")
        self.assertIn("application/json", response.getheader("Content-Type"))
        packet = json.load(response)
        self.assertEqual(set(packet), {"source", "status", "start", "last", "day", "checked", "minutes", "health"})
        self.assertEqual(packet["source"], "container")
        self.assertEqual(packet["minutes"], original["minutes"])
        self.assertEqual(packet["health"], json.load(self.request("/health.json")))
        self.assertIsNone(packet["minutes"][0][1])
        refresh = f'/system.json?since={packet["minutes"][-1][0]}'
        self.assertNotIn("minutes", json.load(self.request(refresh)))
        self.assertEqual(self.server.state, original)
        self.publish(10)
        newer = json.load(self.request(refresh))
        self.assertGreater(newer["last"], packet["last"])
        self.assertNotIn("minutes", newer)
        self.publish(60)
        new_rows = json.load(self.request(refresh))["minutes"]
        self.assertEqual(new_rows, self.server.state["minutes"])
        self.assertEqual([row[1] for row in new_rows], [None, 0])
        self.assertEqual(len(self.sampler.samples), 2)
        self.assertEqual((self.server.watchers, self.server.poll_until), (0, 0))
        self.assertFalse(self.server.presence.tabs)

    def test_invalid_cursors(self):
        for query in ("since", "since=", "since=-1", "since=NaN", "since=inf", "since=1&since=2", "extra=3"):
            self.request("/system.json?" + query, status=400)

    def test_vm_snapshot_filters_internals_and_handles_missing_observations(self):
        rows = [[i * 60, 0] + [None] * 19 + ["hidden"] for i in range(1441)]
        view = dict(self.server.state, minutes=rows, private="hidden")
        health = dict(ok=True, checked=time.time(), guestFreeMiB=0, issues=[], private="hidden")
        packet = system_snapshot(view, health, "vm")
        self.assertEqual(len(packet["minutes"]), 1440)
        self.assertEqual(packet["minutes"][0], rows[1][:21])
        self.assertEqual(packet["health"]["freeMiB"], 0)
        self.assertNotIn("hidden", json.dumps(packet))
        self.assertIn("guestFreeMiB", health)
        for report in (None, dict(health, checked=time.time() - 60)):
            empty = system_snapshot(dict(view, minutes=[]), report, "vm", "since=0")
            self.assertFalse(empty["health"]["ok"])
            self.assertTrue(empty["health"]["issues"])
            self.assertEqual(empty["minutes"], [])
