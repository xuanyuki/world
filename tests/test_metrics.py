import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

import metrics


class SamplerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.proc = self.root / "proc"
        self.sys = self.root / "sys"
        self.group = self.sys / "fs/cgroup"
        self.enterContext(mock.patch.multiple(metrics, PROC=self.proc, SYS=self.sys))
        self.enterContext(mock.patch.object(os, "getloadavg", return_value=(1.1, 1.2, 1.3), create=True))
        self.write(self.proc / "self/cgroup", "0::/\n")
        self.write(self.proc / "meminfo", "MemTotal: 204800 kB\nMemAvailable: 153600 kB\n"
                                          "SwapTotal: 16384 kB\nSwapFree: 4096 kB\n")
        self.write(self.proc / "stat", "cpu  20 0 0 75 5 0 0 0 0 0\ncpu0 20 0 0 75 5\n")
        self.write(self.proc / "17/status", "")
        self.write(self.sys / "class/net/test0/operstate", "up\n")
        self.net(100, 200)

    def write(self, file, text):
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="ascii")

    def net(self, rx, tx):
        self.write(self.proc / "net/dev",
                   f"lo: 9999 0 0 0 0 0 0 0 9999 0\n test0: {rx} 0 0 0 0 0 0 0 {tx} 0\n")

    def test_container_quota_and_independent_intervals(self):
        self.write(self.group / "cpu.max", "50000 100000")
        self.write(self.group / "cpu.stat", "usage_usec 1000000\n")
        self.write(self.group / "memory.current", str(16 * metrics.MIB))
        self.write(self.group / "memory.max", str(64 * metrics.MIB))
        self.write(self.group / "memory.swap.current", "0")
        self.write(self.group / "memory.swap.max", "0")
        self.write(self.group / "io.stat", "8:0 rbytes=100 wbytes=200 rios=1\n8:1 rbytes=0 wbytes=0\n")
        sampler = metrics.Sampler(self.root, 0)
        first = sampler.sample(60)
        self.assertEqual(1, first["minute"])
        self.assertEqual(60, first["elapsed_s"])
        self.assertIsNone(first["cpu_pct"])
        self.assertEqual(21, len(metrics.minute(first)))
        self.assertIsNone(sampler.fast_sample(60)[1])
        self.net(200, 600)
        self.write(self.group / "cpu.stat", "usage_usec 1250000")
        self.write(self.group / "io.stat", "8:0 rbytes=400 wbytes=400\n8:1 rbytes=100 wbytes=100\n")
        self.write(self.proc / "stat", "cpu  60 0 0 125 15 0 0 0 60 0\ncpu0 60 0 0 125 15\n")
        fast = sampler.fast_sample(62)
        self.assertEqual(21, len(fast))
        self.assertEqual([62, 25, 16, 1.1], fast[:4])
        self.assertEqual([1, 50, 200, 40, None, 200, 150, 48, 0, 1.2, 1.3, 10, 1, 64], fast[5:19])
        self.assertEqual(0, fast[20])
        self.write(self.group / "cpu.stat", "usage_usec 16000000")
        second = sampler.sample(120)
        self.assertEqual(50, second["cpu_pct"])
        self.assertEqual(2, second["rx_Bps"])
        self.assertEqual("up", second["network"])
        self.assertEqual(metrics.minute(second), metrics.minute(json.loads(json.dumps(second, allow_nan=False))))

    def test_kernel_fallback_and_counter_reset(self):
        self.write(self.proc / "self/io", "read_bytes: 200\nwrite_bytes: 50\n")
        sampler = metrics.Sampler(self.root)
        initial = sampler.sample(120)
        self.assertEqual(0, initial["minute"])
        self.assertEqual(50, initial["memory_mib"])
        self.assertEqual(12, initial["swap_used_mib"])
        self.write(self.proc / "stat", "cpu  20 0 0 175 5 0 0 0\n")
        self.write(self.proc / "self/io", "read_bytes: 20\nwrite_bytes: 650\n")
        self.net(0, 800)
        self.write(self.sys / "class/net/test0/operstate", "down")
        row = sampler.sample(180)
        self.assertEqual(0, row["cpu_pct"])
        self.assertEqual(0, row["network_up"])
        self.assertIsNone(row["read_Bps"])
        self.assertIsNone(row["rx_Bps"])
        self.assertEqual(10, row["write_Bps"])
        self.assertEqual(10, row["tx_Bps"])
        self.assertIsNone(sampler.sample(300)["tx_Bps"])

    def test_missing_metrics_and_long_gaps(self):
        sampler = metrics.Sampler(self.root)
        self.write(self.proc / "net/dev", "lo: 5 0 0 0 0 0 0 0 5\n")
        with mock.patch.object(os, "getloadavg", side_effect=OSError):
            row = sampler.fast_sample(120)
        for index in (1, 3, 5, 6, 7, 8, 9, 10, 11, 14, 15, 16):
            self.assertIsNone(row[index])
        self.assertGreaterEqual(row[4], 0)
        self.assertGreaterEqual(row[19], row[4])
        self.net(50, 100)
        self.assertIsNone(sampler.fast_sample(122)[6])
        self.net(100, 250)
        self.assertIsNone(sampler.fast_sample(240)[6])
        self.assertEqual(0, sampler.fast_sample(242)[6])

    def test_nested_cgroup_and_unlimited_memory(self):
        self.write(self.proc / "self/cgroup", "0::/services/world\n")
        self.write(self.group / "services/world/memory.current", str(24 * metrics.MIB))
        self.write(self.group / "services/world/memory.max", "max")
        row = metrics.Sampler(self.root).sample(0)
        self.assertEqual(24, row["memory_mib"])
        self.assertEqual(200, row["memory_total_mib"])
        self.assertEqual(150, row["available_mib"])
