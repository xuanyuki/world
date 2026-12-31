"""Residents act on the public forecast and settle against observed weather once."""
from copy import deepcopy
import json
import unittest
from unittest.mock import Mock, patch

from archives import combined
from forecast import outlook, tomorrow
from island_mind import _new
from island_v3 import DAY, SPEED, World, initial_life
from preparations import finish, settle
from test_runtime import FixtureSampler, START


JOBS = {
    "prepRope": ("fisher", "gale", 10),
    "prepShutter": ("keeper", "gale", 10),
    "prepNet": ("fisher", "precip", 38),
    "prepSnow": ("keeper", "snow", 10),
}


def island():
    life = initial_life()
    life.update(seed=528, entropy=528, tideA=.1, tideB=.2, weather=0,
                trees=4, moisture=55, bloom=4, gulls=3)
    return life


def proposal(action, k=8):
    role, risk, threshold = JOBS[action]
    climate = dict(k=k, storm=0, hail=0, t=-1 if risk == "snow" else 16,
                   gust=9, wind=6, rate=0, low=7, cloud=.8)
    life = dict(seed=3, climate=climate, weather=6, snow=.4, mind=_new())
    life["mind"].update(road=30, snow=.4)
    reasons = (3, 2) if role == "keeper" else (2, 3)
    decision = [k, 0, 0, *reasons, 64, 65, 0, 0, 0, 0]
    day = dict(k=k+4, gale=0, precip=0, snow=0)
    day[risk] = threshold
    return dict(life=life, k=k, hour=11, tide=50, decision=decision, today=[],
                read_forecast=Mock(return_value=day))


def sample(sampler, minute):
    row = sampler.sample(START + 60 * minute)
    row.update(minute=minute, elapsed_s=60 * minute)
    return row


class PreparationTest(unittest.TestCase):
    def test_thresholds_costs_and_cooldown(self):
        for action, (role, risk, threshold) in JOBS.items():
            with self.subTest(action=action):
                args = proposal(action)
                read = args["read_forecast"]
                read.return_value[risk] -= 1
                self.assertIsNone(settle(**args))
                read.return_value[risk] += 1
                read.reset_mock()
                (trip,), note = settle(**args)
                read.assert_called_once_with()
                self.assertEqual((trip["kind"], trip["action"], trip["until"]), (role, action, 12))
                self.assertEqual(trip["prep"], dict(at=8, forTick=12, risk=risk, chance=threshold))
                self.assertIn(f"{threshold}%", note)
                mind = args["life"]["mind"]
                self.assertIn(trip["cost"], range(8, 15))
                self.assertEqual(mind[role]["energy"], args["decision"][5 + (role == "fisher")] - trip["cost"])
                self.assertEqual(mind["prepared"], [12, action])
                self.assertGreater(mind["prepNext"], 12)
                self.assertIsNone(settle(**args))
                read.assert_called_once_with()

    def test_skip_missing_or_wrong_forecast_and_unsafe_conditions(self):
        for day in (None, dict(k=8, gale=100, precip=100, snow=100)):
            args = proposal("prepRope")
            args["read_forecast"].return_value = day
            self.assertIsNone(settle(**args))
            self.assertNotIn("prepared", args["life"]["mind"])
        for overrides in (dict(hour=5.99), dict(hour=17.99), dict(tide=7), dict(tide=91),
                          dict(wind=8), dict(gust=10.8), dict(hail=1), dict(rate=.35),
                          dict(storm=1), dict(t=-16), dict(t=36), dict(k=4), dict(energy=47)):
            with self.subTest(overrides=overrides):
                args = proposal("prepRope")
                for key, value in overrides.items():
                    if key in ("hour", "tide"):
                        args[key] = value
                    elif key == "energy":
                        args["decision"][6] = value
                    else:
                        args["life"]["climate"][key] = value
                self.assertIsNone(settle(**args))
                args["read_forecast"].assert_not_called()

    def test_respect_outings_and_retain_compatible_work_costs(self):
        for action, work in (("prepRope", "moor"), ("prepNet", "net")):
            args = proposal(action)
            args["decision"][4] = 12
            args["life"]["mind"]["fisher"]["energy"] = 50
            keeper = dict(kind="keeper", action="look", at=8)
            fisher = dict(kind="fisher", action=work, at=8)
            for blocked in (dict(fisher, action="fish"), dict(fisher, lead=True), dict(fisher, lead=False)):
                args["today"] = [keeper, blocked]
                self.assertIsNone(settle(**args))
            args["today"] = [keeper, fisher]
            (other, trip), _ = settle(**args)
            self.assertEqual(other, keeper)
            self.assertEqual(trip["action"], action)
            self.assertIn(trip["cost"], range(15 + 3, 15 + 7))
            self.assertEqual(args["life"]["mind"]["fisher"]["energy"], 65 - trip["cost"])

    def test_outcomes_are_settled_once_only_after_a_complete_date(self):
        for action in JOBS:
            with self.subTest(action=action):
                args = proposal(action)
                settle(**args)
                life = args["life"]
                weather = [12, 0, 0, 0, 0, .4, 13.9, 0, 0, .4]
                life["snow"] = .6
                before = deepcopy(life)
                self.assertIsNone(finish(life, 14, weather))
                self.assertEqual(life, before)
                for tick, start in ((15, 13), (19, 16)):
                    gap = deepcopy(life)
                    self.assertIsNone(finish(gap, tick, [start, *weather[1:]]))
                    self.assertNotIn("prepared", gap["mind"])
                    self.assertEqual(gap["mind"], {k: v for k, v in life["mind"].items() if k != "prepared"})
                miss = deepcopy(life)
                miss["snow"] = .49
                result = finish(miss, 15, [12, 0, 0, 0, 0, 0, 13.8, 0, 0, .4])
                self.assertEqual(result[:2], [12, action])
                self.assertEqual(result[3], result[4])
                self.assertEqual(miss["mind"]["prepMemory"], {action: -1})
                self.assertNotIn("prepared", miss["mind"])
                mind = life["mind"]
                energy = mind["keeper"]["energy"]
                result = finish(life, 15, weather)
                self.assertEqual(result[:2], [12, action])
                self.assertEqual(result[4] - result[3],
                                 {"prepRope": -6, "prepShutter": 5, "prepNet": -3, "prepSnow": -18}[action])
                self.assertEqual(mind["prepMemory"], {action: 1})
                self.assertNotIn("prepared", mind)
                self.assertEqual(mind["rope"], 16 - 6 * (action == "prepRope"))
                self.assertEqual(mind["net"], 22 - 3 * (action == "prepNet"))
                self.assertEqual(mind["keeper"]["energy"], energy + 5 * (action == "prepShutter"))
                self.assertEqual(mind["road"], 48 if action == "prepSnow" else 30)
                self.assertEqual(mind["snow"], .6 if action == "prepSnow" else .4)
                resolved = deepcopy(life)
                self.assertIsNone(finish(life, 15, weather))
                self.assertEqual(life, resolved)

    def test_experience_changes_odds_but_never_guarantees_or_rules_out_a_job(self):
        def accepted(score):
            selected = set()
            for seed in range(1, 33):
                args = proposal("prepNet")
                args["life"]["seed"] = seed
                args["life"]["mind"]["prepMemory"] = {"prepNet": score}
                if settle(**args):
                    selected.add(seed)
            return selected

        self.assertTrue(set() < accepted(-4) < accepted(4) < set(range(1, 33)))

    def test_effect_reports_only_the_amount_actually_applied(self):
        for action, before, after in (("prepShutter", 98, 100), ("prepRope", 2, 0)):
            args = proposal(action)
            settle(**args)
            mind = args["life"]["mind"]
            mind["keeper"]["energy"], mind["rope"] = 98, 2
            mind["prepMemory"] = {action: 4}
            result = finish(args["life"], 15, [12, 0, 0, 0, 0, 0, 14, 0, 0, .4])
            self.assertEqual(result, [12, action, 14, before, after])
            self.assertEqual(mind["prepMemory"], {action: 4})

    def test_rollover_keeps_yesterdays_gear_after_settlement_and_at_window_edge(self):
        seed = island()
        args = proposal("prepNet", DAY - 4)
        settle(**args)
        seed["mind"] = args["life"]["mind"]
        new = World(START, 1, json.loads(json.dumps(seed)))
        new.advance(sample(FixtureSampler(), DAY // SPEED), DAY + 3)
        self.assertNotIn("prepared", new.life["mind"])
        packet = new.packet()
        self.assertEqual(packet["carriedPrep"], {"forTick": DAY, "action": "prepNet"})
        self.assertEqual(packet["prepResults"][0][:2], [DAY, "prepNet"])

        (trip,), _ = settle(**proposal("prepRope"))
        today = dict(start=0, day=1, minutes=[], events=[], peopleFrom=0, people=[], habitat={"builds": {}})
        prior = dict(today, day=0, frames=[[0]], people=[trip])
        for cut in (12, 15, 16):
            today["frames"] = [[(DAY + cut) / SPEED]]
            self.assertEqual(combined(today, prior, [0])["people"], [trip] if cut < 16 else [])

    def test_live_uses_published_day_and_restore_repeats_outcome_without_changing_weather(self):
        seed = island()
        live = World(START, 0, seed, catch_from=400)
        replay = World(START, 0, seed, catch_from=400)
        old = World(START, 0, seed, catch_from=404)
        sampler = FixtureSampler()
        rows = [sample(sampler, m) for m in range(68)]
        with patch("island_v3.outlook", wraps=outlook) as bulletin:
            for tick in range(408):
                live.advance(rows[tick // SPEED], tick, publish=True)
                if tick == 399:
                    memory = deepcopy(live.life["mind"]["fisher"]["memory"])
                if tick == 400:
                    packet = live.packet()
                    trip = packet["people"][-1]
                    self.assertEqual(trip["action"], "prepNet")
                    # The original decision was rest. Do not train on a rest
                    # that was actually spent bringing in the net.
                    self.assertEqual(packet["decisions"][-1][2], 0)
                    self.assertEqual(live.life["mind"]["fisher"]["memory"], memory)
                    day = packet["forecast"]["days"][0]
                    self.assertEqual((trip["prep"]["forTick"], trip["prep"]["chance"]), (day["k"], day["precip"]))
                    self.assertTrue(any(f"明日降水概率 {day['precip']}%" in text for _, text in packet["events"]))
                    bulletin.assert_called_once()
        with patch("island_v3.tomorrow", wraps=tomorrow) as first_day:
            for row in rows:
                replay.advance(json.loads(json.dumps(row)), 407)
                old.advance(row, 407)
            self.assertTrue(first_day.called)
        self.assertFalse(any("prep" in p for p in old.people))
        self.assertEqual(live.climate, old.climate)
        self.assertEqual(live.life, replay.life)
        self.assertEqual(live.packet(), replay.packet())
        self.assertEqual(live.packet()["prepResults"][0][:2], [404, "prepNet"])
        self.assertFalse(packet.get("prepResults"))

        gap = World(START, 0, seed, catch_from=400)
        for row in rows[:-1]:
            gap.advance(row, 401)
        self.assertEqual(gap.life["mind"]["prepared"], [404, "prepNet"])
        gap.advance(sample(sampler, 68), 411)
        self.assertNotIn("prepared", gap.life["mind"])
        self.assertNotIn("prepMemory", gap.life["mind"])
        self.assertFalse(gap.packet().get("prepResults"))
