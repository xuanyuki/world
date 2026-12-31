import gzip
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from archives import Archives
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
        self.assertEqual((first["crewFrom"], first["catchFrom"]), (0, 0))
        self.assertIsNone(first["avg"])
        self.assertIsNone(first["maxMem"])
        self.assertEqual(first["clockFrom"], 0)
        self.assertIs(first, self.run_until(14.999))
        self.assertEqual(self.run_until(15)["last"], START + 15)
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
        self.assertEqual(current, self.run_until(74.999))
        self.assertEqual(self.run_until(75)["last"], START + 75)

    def test_gap_does_not_invent_minute_samples_or_island_dates(self):
        self.run_until(0)
        self.runtime.close()
        self.open_world()
        resumed = self.run_until(3 * 60 + 22)
        self.assertEqual([r[0] for r in resumed["minutes"]], [START, START + 202])
        self.assertIn([12 / SPEED, "采样间隔 3 分钟"], resumed["events"])
        self.assertIn(12 / SPEED, [r[0] for r in resumed["frames"]])
        self.assertEqual([r[0] for r in resumed["harbor"]], [0, 12])
        self.assertFalse(any(4 <= round(r[0] * SPEED) < 12 for r in resumed["frames"]))
        archives = Archives(self.directory)
        health = archives.health(archives.publish(resumed))
        self.assertEqual((health["minutes"], health["missingMinutes"]), (2, 2))
        self.assertEqual((health["islandDays"], health["missingDays"]), (2, 2))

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
        self.assertEqual(closed["frames"][-1][0], (5760 - 1) / SPEED)
        self.assertEqual(new["habitat"]["seed"], closed["habitat"]["seed"])
        self.assertEqual(new["day"], 1)
        self.assertEqual(new["samples"], 1)
        self.assertEqual(new["frames"][0][0], 5760 / SPEED)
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

    def start_legacy_volume(self, version):
        # Recreate the saved schema and suppress rules absent in that release.
        with self.runtime._db as db:
            db.execute("ALTER TABLE progress DROP COLUMN clock_from")
            self.runtime.clock_from = None
            if version < 3:
                db.execute("ALTER TABLE progress DROP COLUMN catch_from")
                self.runtime.catch_from = DAY
            if version == 1:
                db.execute("ALTER TABLE progress DROP COLUMN crew_from")
                db.execute("PRAGMA user_version = 1")
                self.runtime.crew_from = DAY
            elif version == 2:
                db.execute("UPDATE progress SET crew_from=4 WHERE id=1")
                db.execute("PRAGMA user_version = 2")
                self.runtime.crew_from = 4
            else:
                self.assertEqual(version, 3)
                db.execute("PRAGMA user_version = 3")
        self.runtime._restore()
        self.run_until(0)

    def test_v1_open_volume_activates_both_rules_on_next_island_date(self):
        self.start_legacy_volume(1)
        before = self.run_until(4 * STEP)
        self.assertNotIn("crewFrom", before)
        self.assertNotIn("catchFrom", before)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.run_until(4 * STEP), before)
        self.assertEqual(self.sampler.samples, [START])
        pending = self.run_until(7 * STEP)
        self.assertNotIn("crewFrom", pending)
        self.assertNotIn("catchFrom", pending)
        active = self.run_until(8 * STEP)
        self.assertEqual((active["crewFrom"], active["catchFrom"]), (8, 8))
        later = self.run_until(12 * STEP)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.runtime._db.execute("PRAGMA user_version").fetchone(), (4,))
        self.assertEqual(self.run_until(12 * STEP), later)

    def test_v2_upgrade_keeps_crew_and_replays_across_catch_boundary(self):
        self.start_legacy_volume(2)
        before = self.run_until(6 * STEP)
        self.assertEqual(before["crewFrom"], 4)
        self.assertNotIn("catchFrom", before)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.runtime._db.execute("PRAGMA user_version").fetchone(), (4,))
        self.assertEqual((self.runtime.crew_from, self.runtime.catch_from), (4, 8))
        self.assertEqual(self.run_until(6 * STEP), before)
        pending = self.run_until(7 * STEP)
        self.assertNotIn("catchFrom", pending)
        self.assertNotIn("meals", pending)
        active = self.run_until(8 * STEP)
        self.assertEqual((active["crewFrom"], active["catchFrom"]), (4, 8))
        self.assertIn("meals", active)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.run_until(8 * STEP), active)
        self.assertEqual(self.sampler.samples, [START, START + 6 * STEP])
        following = self.run_until(DAY * STEP)
        self.assertEqual((following["crewFrom"], following["catchFrom"]), (4, 8))

    def test_v3_upgrade_is_stable_before_at_and_after_cutover(self):
        self.start_legacy_volume(3)
        before = self.run_until(67)
        self.assertNotIn("clockFrom", before)
        self.assertEqual([r[0] for r in before["harbor"]], [0, 4])
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.runtime.clock_from, 12)
        self.assertEqual(before, self.run_until(67))
        old_tip = self.run_until(119.999)
        self.assertNotIn("clockFrom", old_tip)
        self.assertEqual(old_tip["last"], START + 110)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.runtime.clock_from, 12)
        self.assertEqual(old_tip, self.run_until(119.999))
        current = self.run_until(120)
        self.assertEqual(current["clockFrom"], 12)
        self.assertIs(current, self.run_until(134.999))
        self.assertEqual(self.run_until(135)["last"], START + 135)
        after = self.run_until(180)
        self.assertEqual(after["clockFrom"], 12)
        self.assertEqual([r[0] for r in after["harbor"]], [0, 4, 8, 12, 16])
        self.assertEqual([r[0] for r in after["minutes"]], [START + s for s in (0, 67, 120, 180)])
        self.runtime.close()
        self.open_world()
        self.assertEqual(after, self.run_until(180))
        self.assertEqual(self.runtime.clock_from, 12)
        self.assertEqual(self.sampler.samples, [START + s for s in (0, 67, 120, 180)])
        archives = Archives(self.directory)
        health = archives.health(archives.publish(after))
        self.assertEqual((health["minutes"], health["missingMinutes"]), (4, 0))
        self.assertEqual((health["islandDays"], health["missingDays"]), (5, 0))

    def test_v3_upgrade_with_gap_and_mixed_volume_seal(self):
        self.start_legacy_volume(3)
        self.run_until(89)
        self.runtime.close()
        self.open_world()
        self.assertEqual(self.runtime.clock_from, 12)
        after = self.run_until(240)
        self.assertEqual([r[0] for r in after["harbor"]], [0, 4, 8, 20])
        self.assertIn([20 / SPEED, "采样间隔 3 分钟"], after["events"])
        self.run_until(86399)
        fresh = self.run_until(86400)
        archive = self.directory / "daily" / "000000.json.gz"
        sealed = archive.read_bytes()
        data = json.loads(gzip.decompress(sealed))
        self.assertEqual(data["clockFrom"], 12)
        self.assertEqual(data["frames"][-1][0], 5763 / SPEED)
        self.assertEqual(fresh["frames"][0][0], 5764 / SPEED)
        self.assertEqual(fresh["day"], 1)
        self.assertEqual(fresh["clockFrom"], 12)
        self.runtime.close()
        self.open_world()
        self.assertEqual(fresh, self.run_until(86400))
        archives = Archives(self.directory)
        rolling = archives.publish(fresh)
        self.assertEqual(rolling["days"], [0])
        self.assertEqual(rolling["habitat"]["history"][-1][0], 5764)
        self.assertEqual(rolling["minutes"][0][0], START + 89)
        self.assertEqual(len(rolling["minutes"]), 4)
        health = archives.health(rolling)
        self.assertEqual(health["journal"], health["indexed"])
        self.assertEqual(health["minutes"] + health["missingMinutes"], 1440)
        self.assertEqual(health["islandDays"] + health["missingDays"], 1441)
        self.assertEqual(archives.query({}, rolling)["clockFrom"], 12)
        self.assertEqual(archive.read_bytes(), sealed)

    def test_invalid_persisted_clock_is_rejected(self):
        with self.runtime._db as db:
            db.execute("UPDATE progress SET clock_from=5 WHERE id=1")
        self.runtime.close()
        with self.assertRaisesRegex(ValueError, "时钟切换刻"):
            self.open_world()

    def test_v1_published_volume_survives_interrupted_rollover(self):
        self.start_legacy_volume(1)
        self.check_interrupted_upgrade(DAY)

    def test_v2_published_volume_survives_interrupted_rollover(self):
        self.start_legacy_volume(2)
        self.check_interrupted_upgrade(4)

    def check_interrupted_upgrade(self, crew_from):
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
        self.assertNotIn("catchFrom", closed)
        self.assertNotIn("meals", closed)
        if crew_from == DAY:
            self.assertNotIn("crewFrom", closed)
        else:
            self.assertEqual(closed["crewFrom"], crew_from)
        self.runtime.close()
        self.open_world()
        self.assertEqual((self.runtime.crew_from, self.runtime.catch_from), (crew_from, DAY))
        self.assertEqual(self.runtime.clock_from, DAY)
        current = self.run_until(DAY * STEP)
        self.assertEqual(current["clockFrom"], DAY)
        self.assertEqual((current["day"], current["crewFrom"], current["catchFrom"]),
                         (1, crew_from, DAY))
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
