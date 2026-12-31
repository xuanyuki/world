from collections import defaultdict
import json
import unittest

from island_v3 import DAY, SPEED, STEP, World, initial_life
from test_runtime import FixtureSampler, START


class CrewDayTest(unittest.TestCase):
    def test_daily_assignments_match_bulletins_journal_and_replay(self):
        seed = initial_life()
        seed.update(seed=528, entropy=528, tideA=.1, tideB=.2, weather=0,
                    trees=4, moisture=55, bloom=4, gulls=3)
        live = World(START, 0, seed)
        sampler = FixtureSampler()
        rows, forecasts = [], {}
        for minute in range(DAY // SPEED):
            elapsed = minute * STEP * SPEED
            row = sampler.sample(START + elapsed)
            row.update(minute=minute, elapsed_s=elapsed)
            rows.append(json.dumps(row))
            for tick in range(minute * SPEED, (minute + 1) * SPEED):
                previous = len(live.people)
                live.advance(row, tick)
                # Compare every precaution with its own public bulletin while
                # the original observation is still current.
                if any("prep" in p for p in live.people[previous:]):
                    bulletin = live.packet()["forecast"]
                    self.assertEqual(bulletin["at"], tick)
                    forecasts[tick] = bulletin["days"][0]

        def journal(world):
            return [(m, text) for m, text in world.events if text.startswith("人物 · ") and "合力" in text]

        jobs = {"pairNet": "合力补网", "pairRope": "合力稳住小船", "pairSnow": "合力清雪"}
        trips = defaultdict(list)
        for trip in live.people:
            trips[trip["at"]].append(trip)
        ferry = {visit[0] for visit in live.visits}
        self.assertTrue(ferry)
        outings = []
        for k, today in trips.items():
            if not any(p["action"].startswith("pair") for p in today):
                continue
            with self.subTest(tick=k):
                self.assertNotIn(k, ferry)
                self.assertCountEqual([p["kind"] for p in today], ["keeper", "fisher"])
                self.assertCountEqual([p["lead"] for p in today], [True, False])
                action = today[0]["action"]
                for key in ("action", "seed", "need", "gain"):
                    self.assertEqual(today[0][key], today[1][key])
                self.assertEqual({p["until"] for p in today}, {k + 4})
                outings.append((k / SPEED, action))

        self.assertEqual({action for _, action in outings}, set(jobs))
        for (minute, action), (logged, text) in zip(outings, journal(live), strict=True):
            self.assertEqual(logged, minute)
            self.assertIn(jobs[action], text)

        packet = live.packet("completed")
        routines = packet["routines"]
        self.assertEqual([r[0] for r in routines], list(range(0, DAY, 4)))
        stocked = {p["at"] for p in live.people
                   if p["action"] == "fish" and p["stockBefore"] < p["stockAfter"]}
        self.assertTrue(packet["meals"])
        for k, cook, source in packet["meals"]:
            self.assertEqual(routines[k // 4][1 + cook][0], "fishMeal")
            self.assertIn(k - source, (4, 8, 12, 16))
            self.assertIn(source, stocked)
            stocked.remove(source)

        risks = {"prepRope": "gale", "prepShutter": "gale", "prepNet": "precip", "prepSnow": "snow"}
        labels = {"gale": "强阵风", "precip": "降水", "snow": "积雪增加"}
        effects = {"prepRope": -6, "prepShutter": 5, "prepNet": -3, "prepSnow": -18}
        prepared = [p for p in live.people if "prep" in p]
        self.assertEqual({p["action"] for p in prepared}, set(risks))
        notes = [(m, s) for m, s in packet["events"] if s.startswith("人物 · 明日")]
        for p, (minute, note), result in zip(prepared, notes, packet["prepResults"], strict=True):
            k, action = p["at"], p["action"]
            with self.subTest(tick=k, action=action):
                self.assertNotIn(k, ferry)
                self.assertEqual(routines[k // 4][1 + int(p["kind"] == "fisher")][0], action)
                risk, day = risks[action], forecasts[k]
                self.assertEqual(day["k"], k + 4)
                self.assertEqual(p["prep"], dict(at=k, forTick=k + 4, risk=risk, chance=day[risk]))
                self.assertEqual(minute, k / SPEED)
                self.assertIn(f"明日{labels[risk]}概率 {day[risk]}%", note)
                target, job, actual, before, after = result
                self.assertEqual((target, job), (k + 4, action))
                weather = packet["climate"][target // 4]
                self.assertEqual(weather[0], target)
                if risk == "snow":
                    measured = round(min(30, max(0, weather[9] + 4 * weather[10])) - weather[9], 5)
                    hit = measured >= .1
                else:
                    measured = weather[5 if risk == "precip" else 6]
                    hit = measured > 0 if risk == "precip" else measured >= 13.9
                self.assertEqual(actual, measured)
                self.assertEqual(after, min(100, max(0, before + effects[job])) if hit else before)

        replay = World(START, 0, seed)
        for payload in rows:
            replay.advance(json.loads(payload), DAY - 1)
        self.assertEqual(replay.packet("completed"), packet)
        self.assertEqual(replay.life, live.life)
