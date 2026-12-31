"""Check a day opening in isolation, without changing a saved world."""
from copy import deepcopy
import json
import random
import unittest

from crew_team import settle
from island_mind import _new
from journal_index import category_of, place_of


def opening(task="net", seed=3):
    mind = _new()
    mind.update(rope=0, road=0, net=0)
    mind[task] = 65
    mind["fisher"]["energy"] = mind["keeper"]["energy"] = 100
    c = dict(k=0, t=2, wind=3, gust=5, rate=0, hail=0, storm=0)
    life = dict(seed=seed, weather=0, climate=c, mind=mind)
    d = [0, 0, 0, 3, 3, 80, 80, mind["tower"], mind["net"], 0, 0]
    return dict(life=life, decision=d, trips=[], k=0, hour=10, tide=55,
                snow=.6 if task == "road" else 0)


class TeamTest(unittest.TestCase):
    def blocked(self, case):
        before = deepcopy(case)
        self.assertIsNone(settle(**case))
        self.assertEqual(case, before)

    def test_idle_pair_costs_and_only_the_selected_backlog(self):
        for task, label, lead in [("net", "pairNet", 1), ("rope", "pairRope", 1),
                                  ("road", "pairSnow", 0)]:
            with self.subTest(task=task):
                case = opening(task)
                before = deepcopy(case)
                pair, note = settle(**case)
                self.assertTrue(note.startswith("人物 · "))
                self.assertIn("合力", note)
                self.assertEqual((category_of(note), place_of(note)), ("人物", "main"))
                self.assertEqual([p["kind"] for p in pair], ["keeper", "fisher"])
                self.assertEqual(len({p["seed"] for p in pair}), 1)
                self.assertTrue(0 < pair[0]["seed"] < 2**32)
                self.assertEqual(json.loads(json.dumps(pair)), pair)
                gain = pair[0]["gain"]
                self.assertTrue(0 < gain <= 65)
                expected = before["life"]["mind"]
                for i, p in enumerate(pair):
                    self.assertIs(p["lead"], i == lead)
                    self.assertEqual((p["at"], p["until"], p["action"]), (0, 4, label))
                    self.assertEqual((p["need"], p["gain"]), (65, gain))
                    self.assertTrue(0 < p["cost"] < 30)
                    expected[p["kind"]]["energy"] = 80 - p["cost"]
                expected[task] -= gain
                expected["teamNext"] = case["life"]["mind"]["teamNext"]
                self.assertIn(expected["teamNext"], range(16, 33, 4))
                self.assertEqual(case, before)

    def test_active_lead_never_pays_twice(self):
        for task, job, action, lead, paid in [("rope", "moor", 7, 1, 12),
                                              ("net", "net", 6, 1, 15),
                                              ("road", "sweep", 4, 0, 21)]:
            with self.subTest(task=task):
                case = opening(task)
                person = ("keeper", "fisher")[lead]
                case["trips"] = [dict(kind=person, at=0, until=4, action=job, seed=85)]
                d = case["decision"]
                d[lead + 1], d[lead + 7] = action, 95
                mind = case["life"]["mind"]
                mind[person]["energy"] = 80 - paid
                pair, _ = settle(**case)
                self.assertEqual(pair[lead]["cost"], paid)
                self.assertEqual(mind[person]["energy"], 80 - paid)
                self.assertEqual(mind[task], 65 - pair[lead]["gain"])
                self.assertEqual(pair[lead]["need"], 65)

    def test_no_trip_in_unsafe_or_incomplete_observations(self):
        for field, value in [("tide", 93), ("tide", 3), ("hour", 5), ("hour", 17.99),
                             ("snow", None), ("decision", None), ("k", 1)]:
            self.blocked(dict(opening(), **{field: value}))
        for code in (3, 4, 9, 12, 14, 25, 26, 29, 32, None):
            case = opening()
            case["life"]["weather"] = code
            self.blocked(case)
        for field, value in [("wind", 8), ("gust", 10.8), ("rate", .1),
                             ("storm", .3), ("hail", 2), ("k", -4), ("t", 37)]:
            case = opening()
            c = case["life"]["climate"]
            c[field] = value
            self.blocked(case)
            del c[field]
            self.blocked(case)
        self.blocked(dict(opening("road"), snow=0))
        snow = opening("road")
        snow["life"]["weather"] = 4
        snow["life"]["climate"].update(rate=.4, t=-2)
        self.assertEqual(settle(**snow)[0][0]["action"], "pairSnow")

    def test_only_voluntary_rest_is_available(self):
        for col, value in [(1, 1), (2, 5), (3, 0), (4, 1), (3, 2), (5, 47), (6, 30)]:
            case = opening()
            case["decision"][col] = value
            self.blocked(case)
        case = opening()
        case["life"]["mind"]["net"] = 0
        self.blocked(case)
        case = opening()
        case["life"]["exchange"] = dict(visit=[0, 1, 0, 2, 3, 4])
        self.blocked(case)
        case = opening()
        case["trips"] = [dict(kind="fisher", at=0, until=4, action="fish", seed=8)]
        self.blocked(case)
        case["decision"][2] = 6  # A net choice cannot replace a conflicting fishing trip.
        self.blocked(case)

    def test_seeded_choice_cooldown_and_same_day_retry(self):
        state = random.getstate()
        case = opening()
        clone = json.loads(json.dumps(case))
        self.assertEqual(settle(**case), settle(**clone))
        self.assertEqual(case, clone)
        self.assertEqual(random.getstate(), state)
        self.blocked(case)
        resume = case["life"]["mind"]["teamNext"]
        for k in range(4, resume, 4):
            case["k"] = case["decision"][0] = case["life"]["climate"]["k"] = k
            case["life"]["mind"]["net"] = 85
            self.blocked(case)
        outcomes = set()
        for seed in range(32):
            c = deepcopy(case)
            c["life"]["seed"] = seed + 1
            c["k"] = c["decision"][0] = c["life"]["climate"]["k"] = resume
            outcomes.add(bool(settle(**c)))
        self.assertEqual(outcomes, {True, False})

    def test_competing_jobs_respond_to_provisions_and_tide(self):
        def nets(stores, tide):
            picked = set()
            for seed in range(1, 129):
                case = opening(seed=seed)
                case["life"]["mind"].update(stores=stores, rope=65)
                case["tide"] = tide
                result = settle(**case)
                if result and result[0][0]["action"] == "pairNet":
                    picked.add(seed)
            return picked

        # Compare identical draws so that only the priority changes.
        typical = nets(50, 50)
        self.assertLess(nets(100, 50), typical)
        self.assertGreater(nets(0, 50), typical)
        self.assertLess(nets(50, 85), typical)
        self.assertGreater(nets(50, 15), typical)
