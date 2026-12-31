import gzip
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from island_v3 import DAY, SPEED, STEP, World, initial_life
from metrics import COLUMNS
from restore import restore
from runtime import Runtime


START = 1_000_000_000.123


class FixtureSampler:
    def __init__(self):
        self.samples = []

    def sample(self, timestamp):
        self.samples.append(timestamp)
        i = len(self.samples)
        return dict(dict.fromkeys(COLUMNS), epoch=timestamp, free_disk_mib=8192,
                    cpu_total=i * 150, cpu_idle=i * 90, cpu_pct=0.0 if i > 1 else None)


class RuntimeTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.directory = Path(work.name)
        self.sampler = FixtureSampler()
        self.open_world()

    def open_world(self):
        self.runtime = Runtime(self.directory, now=START)
        self.addCleanup(self.runtime.close)

    def run_until(self, offset):
        return self.runtime.step(START + offset, self.sampler)

    def test_restart_replays_saved_rows_and_keeps_zero_readings(self):
        first = self.run_until(0)
        self.assertEqual(len(first["frames"][0]), 13)
        self.assertEqual(len(first["minutes"][0]), 21)
        self.assertEqual(first["frames"][0][1:6], first["minutes"][0][1:6])
        self.assertEqual(first["start"], START)
        self.assertIsNone(first["avg"])
        self.assertIsNone(first["maxMem"])
        self.assertIs(first, self.run_until(9.9))
        self.assertEqual(self.run_until(10)["last"], START + 10)
        current = self.run_until(61)
        self.assertEqual(current["avg"], 0)
        self.assertEqual(current["samples"], 2)
        self.assertEqual(first["samples"], 1)
        self.assertEqual(len(first["minutes"]), 1)
        self.runtime.close()
        self.open_world()
        self.assertEqual(current, self.run_until(61))
        self.assertEqual(current, self.run_until(50))
        self.assertEqual(self.sampler.samples, [START, START + 61])
        self.assertEqual(self.run_until(70)["last"], START + 70)

    def test_gap_does_not_invent_minute_samples_or_island_dates(self):
        self.run_until(0)
        self.runtime.close()
        self.open_world()
        resumed = self.run_until(3 * 60 + 22)
        self.assertEqual([r[0] for r in resumed["minutes"]], [START, START + 202])
        self.assertIn([3, "采样间隔 3 分钟"], resumed["events"])
        self.assertIn(3, [r[0] for r in resumed["frames"]])
        self.assertEqual([r[0] for r in resumed["harbor"]], [0, 4, 20])
        self.assertFalse(any(1 <= r[0] < 3 for r in resumed["frames"]))

    def test_stopped_backup_restores_once_into_empty_volume(self):
        before = self.run_until(0)
        self.runtime.close()
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            restore(self.directory, root)
            with self.assertRaises(ValueError):
                restore(self.directory, root)
            restored = Runtime(root)
            try:
                self.assertEqual(before, restored.step(START, self.sampler))
            finally:
                restored.close()

    def test_day_rollover_seals_only_observed_volumes(self):
        old = self.run_until(0)
        self.run_until(86399)
        new = self.run_until(86400)
        archive = self.directory / "daily" / "000000.json.gz"
        saved = archive.read_bytes()
        closed = json.loads(gzip.decompress(saved))
        self.assertEqual(closed["status"], "completed")
        self.assertEqual(closed["samples"], 2)
        self.assertEqual(closed["frames"][0], old["frames"][0])
        self.assertEqual(closed["frames"][-1][0], (DAY - 1) / SPEED)
        self.assertEqual(new["habitat"]["seed"], closed["habitat"]["seed"])
        self.assertEqual(new["day"], 1)
        self.assertEqual(new["samples"], 1)
        self.assertEqual(new["frames"][0][0], 1440)
        self.runtime.close()
        self.open_world()
        self.assertEqual(new, self.run_until(86400))
        self.assertEqual(self.run_until(3 * 86400)["day"], 3)
        self.assertEqual(archive.read_bytes(), saved)
        self.assertTrue((archive.parent / "000001.json.gz").is_file())
        self.assertFalse((archive.parent / "000002.json.gz").exists())

    def test_recover_if_publication_precedes_rollover_commit(self):
        self.run_until(0)
        seal = self.runtime._seal

        def fail_after_publish():
            seal()
            raise OSError("transaction interrupted")

        with patch.object(self.runtime, "_seal", fail_after_publish):
            with self.assertRaises(OSError):
                self.run_until(86400)
        archive = self.directory / "daily" / "000000.json.gz"
        saved = archive.read_bytes()
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.run_until(86400)["day"], 1)
        self.assertEqual(archive.read_bytes(), saved)

    def start_v1_volume(self):
        # Reproduce the old progress schema and keep crew rules out of day zero.
        with self.runtime._db as db:
            db.execute("ALTER TABLE progress DROP COLUMN crew_from")
            db.execute("PRAGMA user_version = 1")
        self.runtime._world.crew_from = DAY
        return self.run_until(0)

    def test_v1_open_volume_activates_crew_on_next_island_date(self):
        self.start_v1_volume()
        before = self.run_until(4 * STEP)
        self.assertNotIn("crewFrom", before)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.run_until(4 * STEP), before)
        self.assertEqual(self.sampler.samples, [START])
        self.assertNotIn("crewFrom", self.run_until(7 * STEP))
        self.assertEqual(self.run_until(8 * STEP)["crewFrom"], 8)
        later = self.run_until(12 * STEP)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.runtime._db.execute("PRAGMA user_version").fetchone(), (2,))
        self.assertEqual(self.runtime.crew_from, 8)
        self.assertEqual(self.run_until(12 * STEP), later)

    def test_v1_published_volume_survives_interrupted_rollover(self):
        self.start_v1_volume()
        seal = self.runtime._seal

        def interrupt_after_seal():
            seal()
            raise OSError("rollover interrupted")

        with patch.object(self.runtime, "_seal", interrupt_after_seal):
            with self.assertRaisesRegex(OSError, "rollover interrupted"):
                self.run_until(DAY * STEP)
        archive = self.directory / "daily" / "000000.json.gz"
        saved = archive.read_bytes()
        closed = json.loads(gzip.decompress(saved))
        self.assertEqual(closed["status"], "completed")
        self.assertNotIn("crewFrom", closed)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.runtime.crew_from, DAY)
        current = self.run_until(DAY * STEP)
        self.assertEqual((current["day"], current["crewFrom"]), (1, DAY))
        self.assertEqual(archive.read_bytes(), saved)

    def test_full_day_live_and_replayed_packets_match(self):
        seed = initial_life()
        live, replay = World(START, 0, seed), World(START, 0, seed)
        for i in range(DAY // SPEED):
            row = self.sampler.sample(START + i * STEP * SPEED)
            row.update(minute=i, elapsed_s=i * STEP * SPEED)
            for tick in range(i * SPEED, (i + 1) * SPEED):
                live.advance(row, tick)
            replay.advance(row, DAY - 1)
        self.assertEqual(live.packet(), replay.packet())
        self.assertEqual(len(live.harbor), DAY // 4)
        self.assertEqual(len(live.services), len(live.harbor))
        self.assertEqual(len(live.decisions), len(live.harbor))
        self.assertEqual(live.life, replay.life)
