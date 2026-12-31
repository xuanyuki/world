"""Catch records preserve the original choices and random stream."""
from copy import deepcopy
from random import Random
import unittest

from island_mind import _new, decide_people


def opening(stores):
    return dict(weather=0, climate=dict(wind=2, gust=3, rate=0), mind=dict(_new(), stores=stores))


class FishingTest(unittest.TestCase):
    def test_empty_full_and_capped_catches(self):
        for seed, stores, haul, before, after in (
            (6, 22, 0, 18, 18),
            (5, 22, 52, 16, 68),
            (2, 97, 42, 94, 100),
        ):
            with self.subTest(seed=seed):
                a = opening(stores)
                trips, row = decide_people(a, Random(seed), 0, 8, 45, record_catch=True)
                trip = next(t for t in trips if t['kind'] == 'fisher')
                self.assertEqual(trip['action'], 'fish')
                self.assertEqual((trip['haul'], trip['stockBefore'], trip['stockAfter']),
                                 (haul, before, after))
                self.assertEqual(row[8], 100 - before)
                self.assertEqual(a['mind']['stores'], after)

    def test_recording_changes_only_fishing_outings(self):
        original = opening(55)
        recorded = deepcopy(original)
        old_rng, new_rng = Random(131), Random(131)
        seen = set()
        for k in range(0, 512, 4):
            old_trips, old_row = decide_people(original, old_rng, k, 8, 45)
            trips, row = decide_people(recorded, new_rng, k, 8, 45, record_catch=True)
            self.assertEqual(len(row), 11)
            self.assertEqual(row, old_row)
            self.assertEqual(original, recorded)
            self.assertEqual(old_rng.getstate(), new_rng.getstate())
            for trip in trips:
                seen.add(trip['action'])
                if trip['kind'] == 'fisher' and trip['action'] == 'fish':
                    for key in ('haul', 'stockBefore', 'stockAfter'):
                        self.assertIs(type(trip.pop(key)), int)
            self.assertEqual(trips, old_trips)
        self.assertTrue({'fish', 'net', 'moor', 'inspect', 'look'} <= seen)
