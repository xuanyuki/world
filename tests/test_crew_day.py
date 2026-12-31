from collections import defaultdict
import json
import unittest

from island_v3 import DAY, SPEED, STEP, World, initial_life
from test_runtime import FixtureSampler, START


class CrewDayTest(unittest.TestCase):
    def test_joint_outings_match_journal_and_replay(self):
        seed = initial_life()
        seed.update(seed=528, entropy=528, tideA=.1, tideB=.2, weather=0,
                    trees=4, moisture=55, bloom=4, gulls=3)
        live = World(START, 0, seed)
        sampler = FixtureSampler()
        rows = []
        for minute in range(DAY // SPEED):
            elapsed = minute * STEP * SPEED
            row = sampler.sample(START + elapsed)
            row.update(minute=minute, elapsed_s=elapsed)
            rows.append(json.dumps(row))
            for tick in range(minute * SPEED, (minute + 1) * SPEED):
                live.advance(row, tick)

        def journal(world):
            return [(m, text) for m, text in world.events if text.startswith("人物 · ")]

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

        replay = World(START, 0, seed)
        for payload in rows:
            replay.advance(json.loads(payload), DAY - 1)
        self.assertEqual(replay.people, live.people)
        self.assertEqual(replay.visits, live.visits)
        self.assertEqual(journal(replay), journal(live))
