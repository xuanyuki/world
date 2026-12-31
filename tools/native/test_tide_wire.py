"""Test the optional native transport without VMware, live data or a network."""
import base64
import json
import subprocess
import threading
import unittest
from unittest.mock import Mock, patch
import zlib

import tide_wire as wire


def packet(text, tag="World"):
    variables = {}
    raw = json.dumps(text).encode()
    encoded = base64.b64encode(zlib.compress(raw, 0)).decode()
    wire.publish(tag, encoded, lambda key, value: variables.update({key: value.encode()}))
    return variables


class Transport(unittest.TestCase):
    def setUp(self):
        wire._banks.clear()
        self.stop = Mock()
        self.stop.wait.return_value = False
        self.reader = wire.SnapshotReader(self.stop)
        self.a = "A" * 62000
        self.b = "B" * 62000

    def test_atomic_channels_use_one_read(self):
        for tag in ("World", "Prior", "Stats0_01", "Fast"):
            read = Mock(side_effect=packet(7, tag).__getitem__)
            self.assertEqual(self.reader.receive(tag, read), 7)
            read.assert_called_once_with(tag)
        self.stop.wait.assert_not_called()

    def test_ordered_pairs_and_commit_check(self):
        text = "0123456789"*17000
        variables = packet(text, "Prior")
        entered = threading.Barrier(2, timeout=3)
        finished = []
        headers = []

        def read(key):
            if key == "Prior":
                headers.append(len(finished))
            else:
                entered.wait()
                finished.append(key)
            return variables[key]

        self.assertEqual(self.reader.receive("Prior", read), text)
        self.assertEqual(headers, [0, 4])
        self.assertEqual(set(finished), set(variables)-{"Prior"})
        self.assertFalse(any(t.name.startswith("world-part") for t in threading.enumerate()))

    def test_early_poll_checks_only_the_manifest_until_commit(self):
        previous, current = packet(self.a), packet(self.b)
        self.assertEqual(self.reader.receive("World", previous.__getitem__), self.a)
        calls = []

        def read(key):
            calls.append(key)
            return (previous if len(calls) <= 2 else current)[key]

        self.assertEqual(self.reader.receive("World", read), self.b)
        self.assertEqual(calls[:3], ["World"]*3)
        self.assertEqual(set(calls[3:-1]), set(current)-{"World"})
        self.assertEqual(calls[-1], "World")
        self.assertEqual(self.stop.wait.call_count, 2)

    def test_stalled_writer_revalidates_bytes_and_stops_promptly(self):
        current = packet(self.a)
        self.reader.receive("World", current.__getitem__)
        self.stop.wait.return_value = True
        with self.assertRaises(InterruptedError):
            self.reader.receive("World", current.__getitem__)
        self.stop.wait.reset_mock()
        self.stop.wait.return_value = False
        key = next(key for key in current if key != "World")
        current[key] = b"!" + current[key][1:]
        with self.assertRaises(wire.ChangedSnapshot):
            self.reader.receive("World", current.__getitem__)
        self.assertEqual(self.stop.wait.call_count, 3)

    def test_concurrent_commit_discards_all_old_bytes(self):
        previous, current = packet(self.a), packet(self.b)
        calls = []

        def read(key):
            calls.append(key)
            return (previous if len(calls) <= 3 else current)[key]

        self.assertEqual(self.reader.receive("World", read), self.b)
        self.assertEqual(calls.count("World"), 4)
        self.assertEqual(set(calls[1:3]), set(previous)-{"World"})
        self.assertEqual(set(calls[5:7]), set(current)-{"World"})
        self.assertEqual(self.reader.last_world_header, current["World"])

    def test_process_failure_drains_the_pair_then_uses_serial_reads(self):
        text = self.a * 4
        variables = packet(text)
        calls = []

        def failed(key):
            calls.append(key)
            if key.endswith("_0"):
                raise subprocess.TimeoutExpired("reader", 12)
            return variables[key]

        with self.assertRaises(subprocess.TimeoutExpired):
            self.reader.receive("World", failed)
        self.assertLessEqual(len(calls), 3)
        with patch.object(wire, "ThreadPoolExecutor", side_effect=AssertionError):
            self.assertEqual(self.reader.receive("World", variables.__getitem__), text)

    def test_invalid_parts_and_external_channel_names(self):
        variables = packet(self.a)
        key = next(key for key in variables if key != "World")
        variables[key] = variables[key][:-1]
        with self.assertRaises(ValueError):
            self.reader.receive("World", variables.__getitem__)
        with self.assertRaises(ValueError):
            self.reader.receive(key, self.fail)
        with self.assertRaises(ValueError):
            self.reader.receive("Prior", variables.__getitem__)


if __name__ == "__main__":
    unittest.main()
