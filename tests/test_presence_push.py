"""Check the counter in isolation from simulation data and telemetry cadence."""
from http.client import HTTPConnection
import json
import threading
import time
import unittest

from dashboard import Dashboard, Presence


class PresenceTest(unittest.TestCase):
    def test_expiry_and_deduplication(self):
        counter = Presence()
        one = counter.update('a', 'tab1', True, now=0)
        self.assertIs(one, counter.update('a', 'tab2', True, now=1))
        self.assertIs(one, counter.update('a', 'tab1', False, now=2))
        two = counter.update('b', 'tab3', True, now=3)
        self.assertEqual(two['count'], 2)
        self.assertIs(two, counter.snapshot(1 + counter.LEASE - .001))
        expired = counter.snapshot(1 + counter.LEASE)
        self.assertEqual(expired['count'], 1)
        self.assertGreater(expired['revision'], two['revision'])
        self.assertEqual(counter.snapshot(3 + counter.LEASE)['count'], 0)
        self.assertEqual(two['count'], 2)  # Previously published values are immutable.

    def test_departure_overtakes_join_or_heartbeat(self):
        for joined in (False, True):
            with self.subTest(joined=joined):
                counter = Presence()
                counter.update('shared', 'first', True, now=0)
                counter.update('other', 'third', True, now=0)
                if joined:
                    counter.update('temporary', 'old', True, now=1)
                counter.update('temporary', 'old', False, now=2)
                current = counter.update('shared', 'second', True, now=3)
                self.assertEqual(current['count'], 2)
                for at in (4, 8, 11):
                    self.assertIs(counter.update('temporary', 'old', True, now=at), current)
                    self.assertNotIn(('temporary', 'old'), counter.tabs)
                self.assertEqual(counter.update('temporary', 'new', True, now=11)['count'], 3)
                self.assertIsNotNone(counter.tabs.get(('temporary', 'new')))

    def test_departure_history_is_bounded_and_expires(self):
        counter = Presence()
        for tab in range(4097):
            counter.update('device', str(tab), False, now=0)
        self.assertEqual(len(counter.departed), 4096)
        self.assertNotIn(('device', '0'), counter.departed)
        counter.update('device', '1', False, now=1)
        counter.snapshot(now=counter.LEASE)
        self.assertFalse(counter.departed)
        self.assertEqual(counter.update('device', '1', True, now=counter.LEASE)['count'], 1)

    def test_broadcast_even_without_pulses(self):
        server = Dashboard(('127.0.0.1', 0), None, None, None)
        server.state = dict(status='running', last=time.time())
        server.presence.LEASE = .6
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, args=(.02,))
        thread.start()
        self.addCleanup(thread.join, 3)
        self.addCleanup(server.stop)

        def request(path, body=None):
            connection = HTTPConnection(*server.server_address, timeout=2.5)
            self.addCleanup(connection.close)
            headers = {'Origin': f'http://127.0.0.1:{server.server_port}', 'Content-Type': 'application/json'}
            connection.request('POST' if body else 'GET', path, body, headers)
            response = connection.getresponse()
            self.addCleanup(response.close)
            self.assertEqual(response.status, 200)
            return response

        def event(stream):
            for _ in range(18):
                line = stream.readline()
                self.assertTrue(line)
                if line == b'event: presence\n':
                    info = json.loads(stream.readline().removeprefix(b'data: '))
                    self.assertEqual(set(info), {'count', 'revision'})
                    return info
            self.fail('Missing SSE notification')

        def post(device, active):
            record = dict(device=device * 32, tab='1' * 32, active=active)
            return json.load(request('/presence', json.dumps(record)))

        stream = request('/events?delta=1')
        self.assertEqual(event(stream)['count'], 0)
        for name, active, count in [('a', True, 1), ('b', True, 2), ('a', False, 1)]:
            result = post(name, active)
            self.assertEqual(result['count'], count)
            self.assertEqual(result, event(stream))
        self.assertEqual(event(request('/events')), result)
        # No fast sampler, heartbeat or world update wakes the server at expiry.
        dropped = event(stream)
        self.assertEqual(dropped['count'], 0)
        self.assertGreater(dropped['revision'], result['revision'])
        server.fast = [[time.time()]]
        self.assertEqual(json.load(request('/live.json'))['presence'], dropped)
        self.assertEqual(server.presence.tabs, {})
