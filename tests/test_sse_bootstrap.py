"""SSE bootstrap, reconnect and compatibility, without launching a sampler."""
from http.client import HTTPConnection
import json
import re
import threading
import time
import unittest

from dashboard import Dashboard
from pages import archive_delta


class BootstrapTest(unittest.TestCase):
    def setUp(self):
        server = self.server = Dashboard(('127.0.0.1', 0), None, None, None)
        server.state = dict(start=1, day=0, speed=6, dailyFrames=True, last=10, status='running',
                            frames=[[0, 0], [1, 10]], minutes=[[1]], samples=1, events=[], days=[])
        server.fast = [[time.time(), *range(20)]]
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, args=(.01,))
        thread.start()
        self.addCleanup(thread.join, 3)
        self.addCleanup(server.stop)

    def request(self, url, headers=None):
        connection = HTTPConnection(*self.server.server_address, timeout=3)
        self.addCleanup(connection.close)
        connection.request('GET', url, headers=headers or {})
        response = connection.getresponse()
        self.addCleanup(response.close)
        self.assertEqual(response.status, 200)
        return response

    def boot(self):
        html = self.request('/').read().decode()
        self.assertNotIn('__TIDE_SNAPSHOT__', html)
        return re.search(r'data-snapshot="([a-f0-9]{24})"', html)[1]

    def event(self, stream):
        tag = None
        for _ in range(8):
            line = stream.readline()
            self.assertTrue(line)
            if line.startswith(b'id: '):
                tag = line[4:].decode().strip()
            if line.startswith(b'event: '):
                name = line[7:].decode().strip()
                data = json.loads(stream.readline().removeprefix(b'data: '))
                self.assertEqual(stream.readline(), b'\n')
                return name, data, tag
        self.fail('No event received')

    def advance(self, **changes):
        with self.server.updates:
            self.server.state = dict(self.server.state, **changes)
            self.server.updates.notify_all()
        return self.server.state

    def test_skip_duplicate_archive_then_resume_twice(self):
        token = self.boot()
        path = '/events?delta=1&base=' + token
        old = self.server.state
        stream = self.request(path)
        self.assertEqual(self.event(stream), ('pulse', [[self.server.fast[-1][0]]], None))
        self.assertEqual(self.event(stream)[0], 'presence')
        for i in (1, 2):
            current = self.advance(last=10 + i, frames=old['frames'] + [[i + 1, 10]])
            name, added, seen = self.event(stream)
            self.assertEqual((name, added), ('delta', archive_delta(old, current)))
            self.assertNotEqual(seen, token)
            self.assertEqual(seen, self.boot())
            stream.close()
            stream = self.request(path, {'Last-Event-ID': seen})
            self.assertEqual(self.event(stream)[0], 'pulse')
            self.assertEqual(self.event(stream)[0], 'presence')
            old = current

    def test_render_race_correction_and_world_change(self):
        old = self.server.state
        path = '/events?delta=1&base=' + self.boot()
        current = self.advance(last=20, events=[[2, 'new']])
        first = self.event(self.request(path))
        self.assertEqual(first[:2], ('delta', archive_delta(old, current)))
        next_path = '/events?delta=1&base=' + first[2]
        corrected = self.advance(events=[[2, 'corrected']])
        complete = self.event(self.request(next_path))
        self.assertEqual(complete[:2], ('archive', corrected))
        another = self.advance(start=2, last=30)
        self.assertEqual(self.event(self.request(next_path))[:2], ('archive', another))
        self.assertEqual(self.event(self.request(path))[:2], ('archive', another))

    def test_unknown_and_legacy_requests(self):
        for key in ('', '0'*24):
            first = self.event(self.request('/events?delta=1&base=' + key))
            self.assertEqual(first[:2], ('archive', self.server.state))
            self.assertEqual(first[2], self.boot())
        for route in ('/events', '/events?delta=1'):
            stream = self.request(route)
            self.assertEqual(self.event(stream), ('archive', self.server.state, None))
            self.assertEqual(self.event(stream), ('pulse', self.server.fast, None))
        for route in ('/replay.html', '/logs', '/system'):
            self.assertNotIn(b'data-snapshot=', self.request(route).read())
