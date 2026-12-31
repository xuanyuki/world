"""Check final assignments against the live resident accounts, not just the UI."""
from copy import deepcopy
import unittest

from archives import combined
from island_v3 import DAY, SPEED, STEP, World, initial_life
from test_runtime import FixtureSampler, START


ROLES = ("keeper", "fisher")


def world(seed, **options):
    life = initial_life()
    life.update(seed=seed, entropy=seed, tideA=.1, tideB=.2, weather=0,
                trees=4, moisture=55, bloom=4, gulls=3)
    return World(START, 0, life, **options)


def sample(sampler, minute):
    elapsed = minute * SPEED * STEP
    return dict(sampler.sample(START + elapsed), minute=minute, elapsed_s=elapsed)


def rest_count(mind, role):
    contexts = mind.get(role, {}).get("memory", {})
    return sum(history.get("0", [0])[0] for history in contexts.values())


class RoutineTest(unittest.TestCase):
    def test_actual_roster_energy_and_learning_at_every_opening(self):
        observed = set()
        for seed, minutes in ((528, 81), (126, 76), (16, 13)):
            w, sampler = world(seed), FixtureSampler()
            for minute in range(minutes):
                row = sample(sampler, minute)
                for k in range(minute * SPEED, (minute + 1) * SPEED):
                    if k % 4:
                        w.advance(row, k)
                        continue
                    with self.subTest(seed=seed, tick=k):
                        old = w.life.get("mind", {})
                        counts = [rest_count(old, role) for role in ROLES]
                        w.advance(row, k)
                        stamp, *duties = w.routines[-1]
                        decision, mind = w.decisions[-1], w.life["mind"]
                        self.assertEqual((stamp, decision[0], len(duties)), (k, k, 2))
                        if k:
                            previous = [p[1] for p in w.routines[-2][1:]]
                            if w.prep_results and w.prep_results[-1][:2] == [k-4, "prepShutter"]:
                                self.assertEqual(previous[0], w.prep_results[-1][3])
                                previous[0] = w.prep_results[-1][4]
                            self.assertEqual(decision[5:7], previous)
                        trips = [p for p in w.people[-2:] if p["at"] == k]
                        visit = w.visits[-1] if w.visits and w.visits[-1][0] == k else None
                        meal = w.meals[-1] if w.meals and w.meals[-1][0] == k else None
                        for i, role in enumerate(ROLES):
                            task, energy, *change = duties[i]
                            observed.add(task)
                            self.assertEqual(energy, mind[role]["energy"])
                            self.assertIn(energy, range(101))
                            booked = [p["action"] for p in trips if p["kind"] == role]
                            if visit and visit[3] == i:
                                booked.append("visit")
                            if visit and visit[2] == 0 and visit[5] & 1 == i:
                                booked.append("host")
                            if meal and meal[1] == i:
                                booked.append("fishMeal")
                            if booked:
                                self.assertEqual(booked, [task])
                            else:
                                self.assertIn(task, ("sleep", "nap", "shelter", "read", "mend",
                                                     "tea", "meal", "porch", "greet"))
                            rested = not booked or task == "fishMeal"
                            self.assertEqual(rest_count(mind, role) - counts[i], int(rested))
                            if change:
                                key, before, after = change
                                self.assertIn(before, range(101))
                                self.assertIn(after, range(101))
                                if key == "energy":
                                    self.assertEqual(after, energy)
                            if task == "greet":
                                self.assertEqual(duties[1-i][0], "greet")
                        for p in trips:
                            i = ROLES.index(p["kind"])
                            if "cost" in p:
                                self.assertEqual(decision[5+i] - duties[i][1], p["cost"])
                            if "haul" in p:
                                self.assertEqual(duties[i][2:], ["stores", p["stockBefore"], p["stockAfter"]])
                            if p.get("lead"):
                                self.assertEqual(duties[i][4], p["need"] - p["gain"])
                                self.assertEqual(len(duties[1-i]), 2)
            self.assertEqual(len(w.routines), minutes * SPEED // 4 + bool(minutes * SPEED % 4))
        self.assertTrue({"host", "visit", "fishMeal", "fish", "greet", "porch",
                         "prepNet", "prepShutter", "pairRope"} <= observed)

    def test_ferry_effects_and_retry_never_pay_twice(self):
        for seed, tick, task, key, gain in (
            (528, 376, "visit", "stores", 6), (126, 68, "visit", "stores", 12),
            (7, 408, "host", "energy", 4), (4, 8, "visit", "energy", 3),
            (13322, 0, "visit", "energy", 12), (663, 0, "visit", "watch", -8),
        ):
            with self.subTest(seed=seed, tick=tick):
                w, sampler = world(seed), FixtureSampler()
                if key == "watch":
                    w.life["tideA"] = -.1
                for m in range(tick // SPEED + 1):
                    w.advance(sample(sampler, m), tick)
                self.assertEqual(w.visits[-1][0], tick)
                duty, = [r for r in w.routines[-1][1:] if r[0] == task]
                self.assertEqual(duty[2], key)
                self.assertEqual(duty[4], min(100, max(0, duty[3] + gain)))
                if key != "energy":
                    self.assertEqual(w.life["mind"][key], duty[4])
                before = deepcopy((w.life, w.routines, w.services, w.harbor, w.visits, w.events))
                w.settle_harbor(tick)
                self.assertEqual(before, (w.life, w.routines, w.services, w.harbor, w.visits, w.events))

    def test_activation_gaps_and_rolling_window(self):
        w, sampler = world(528, catch_from=4), FixtureSampler()
        row = sample(sampler, 0)
        w.advance(row, 3)
        legacy = w.packet()
        self.assertTrue({"routines", "prepResults", "meals"}.isdisjoint(legacy))
        w.advance(row, 5)
        w.advance(sample(sampler, 3), 23)
        packet = w.packet()
        self.assertEqual([r[0] for r in packet["routines"]], [4, 20])
        self.assertNotIn("routines", legacy)
        today = dict(day=1, frames=[[(DAY + 8) / SPEED]], minutes=[], events=[],
                     start=START, habitat={"builds": {}}, routines=[], prepResults=[])
        self.assertEqual(combined(today, dict(packet, minutes=[]), [0])["routines"], w.routines[1:])
        self.assertEqual(combined(today, dict(legacy, minutes=[]), [0])["routines"], [])
