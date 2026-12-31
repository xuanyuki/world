"""One-minute dates, with historical packets kept on their original clock."""
import copy
import math
import random
import unittest
from unittest.mock import patch

from climate import calendar_fluxes, temperature_at
from daily_sky import _alignment, advance_daily_sky, daily_sky_notes, observed_sky
from forecast import outlook, tomorrow
from island_v3 import SPEED, World, initial_life, snow_fluxes
from sim_clock import first_tick, hour_at
from test_runtime import FixtureSampler, START


def seed():
    a = initial_life()
    a.update(seed=528, entropy=528, tideA=.1, tideB=.2, weather=0,
             trees=4, moisture=55, bloom=4, gulls=3)
    return a


def samples(count):
    sampler = FixtureSampler()
    for minute in range(count):
        row = sampler.sample(START + minute * 60)
        row.update(minute=minute, elapsed_s=minute * 60)
        yield row


class ClockModelTest(unittest.TestCase):
    def test_old_clock_stays_identical_until_shared_midnight(self):
        old = World(START, 0, seed())
        mixed = World(START, 0, seed(), clock_from=12)
        rows = list(samples(6))
        for row in rows[:2]:
            for world in (old, mixed):
                world.advance(row, 11)
        self.assertEqual(mixed.packet(), old.packet())
        self.assertEqual(mixed.life, old.life)
        self.assertNotIn('clockFrom', mixed.packet())
        self.assertEqual(mixed.tide_at(12), old.tide_at(12))
        mixed.advance(rows[2], 15)
        packet = mixed.packet()
        self.assertEqual(packet['clockFrom'], 12)
        self.assertEqual(packet['last'], START + 165)
        self.assertEqual([round(f[0] * SPEED) for f in packet['frames'][-4:]], [12, 13, 14, 15])
        self.assertEqual([r[0] for r in packet['routines']], [0, 4, 8, 12])
        self.assertNotIn('clockFrom', mixed.life)
        # Two missed dates neither draw weather nor settle any resident work.
        mixed.advance(rows[5], 27)
        replay = World(START, 0, seed(), clock_from=12)
        for m in (0, 1, 2, 5):
            for tick in range(first_tick(m, 12), first_tick(m + 1, 12)):
                replay.advance(rows[m], tick)
                replay.advance(rows[m], tick)
        self.assertEqual([r[0] for r in mixed.routines], [0, 4, 8, 12, 24])
        self.assertIn([24 / SPEED, '采样间隔 3 分钟'], mixed.events)
        self.assertEqual(mixed.packet(), replay.packet())
        self.assertEqual(mixed.life, replay.life)

    def test_daily_thermometer_forecast_and_thaw_share_one_solar_curve(self):
        world = World(START, 0, seed(), clock_from=0)
        world.advance(next(samples(1)), 3)
        tick, source = world.forecast_source
        self.assertEqual(source['clockFrom'], 0)
        c = source['climate']
        hours = [hour_at(START, k, 0) for k in range(4)]
        self.assertEqual(hours, [0, 6, 12, 18])
        readings = [world.temperature(k, hour) for k, hour in enumerate(hours)]
        self.assertEqual(readings[1], min(readings))
        self.assertEqual(readings[2], max(readings))
        self.assertAlmostEqual(max(readings) - min(readings), 2 * c['solarAmp'])
        self.assertEqual(len(world.climate), 1)
        self.assertEqual(len(world.climate[0]), 14)
        original = copy.deepcopy(source)
        next_day = tomorrow(source, START, tick, snow_fluxes, members=24)
        bulletin = outlook(source, START, tick, snow_fluxes, members=24)
        self.assertEqual(source, original)
        self.assertEqual(next_day, bulletin['days'][0])
        self.assertEqual([row['k'] for row in bulletin['days']], list(range(4, 29, 4)))
        self.assertTrue(all(day['high'] - day['low'] > 1.4 for day in bulletin['days']))
        # Sampling at midnight alone would leave this snow entirely unmelted.
        cold = dict(source, weather=0, snow=1, ice=.15,
                    climate=dict(c, t=-1, solarAmp=3, rate=0, flake=0, cloud=0))
        exposed = []

        def record(view, hour):
            exposed.append((hour, view['climate']['t']))
            return snow_fluxes(view, hour)

        ds, di, *_ = calendar_fluxes(cold, record)
        self.assertEqual([hour for hour, _ in exposed], [3, 9, 15, 21])
        self.assertLess(ds, snow_fluxes(cold, 0)[0])
        self.assertLess(di, snow_fluxes(cold, 0)[1])
        self.assertEqual(cold['climate']['t'], -1)

    def test_future_sky_is_not_published_or_logged_early(self):
        world = World(START, 0, seed(), clock_from=0)
        row = next(samples(1))
        event = dict(kind='halo', type='sun', title='日晕')
        with patch('daily_sky._sky_hour', return_value=12), patch('daily_sky._draw', return_value=event):
            world.advance(row, 0)
        self.assertEqual(world.packet()['shows'], [])
        self.assertFalse(any('天象' in text for _, text in world.events))
        world.advance(row, 1)
        self.assertEqual([(e['at'], e['until']) for e in world.shows], [(1, 3)])
        self.assertFalse(any('天象' in text for _, text in world.events))
        world.advance(row, 2)
        world.advance(row, 3)
        self.assertEqual([e for e in world.events if '天象' in e[1]], [[2 / SPEED, '天象 · 日晕']])
        for missed, weather in ((2, 0), (1, 26)):
            life = dict(seed(), climate=dict(k=0))
            with patch('daily_sky._sky_hour', return_value=12), patch('daily_sky._draw', return_value=event.copy()):
                self.assertEqual(advance_daily_sky(life, random.Random(0), 0, 0, None, calendar=True), ([], []))
            life['weather'] = weather
            self.assertIsNone(observed_sky(life, missed))
            self.assertEqual(daily_sky_notes(life, 2), [])
            self.assertNotIn('seen', life['daily_sky'])

    def test_complete_volume_sky_wildlife_travel_and_resident_windows(self):
        world = World(START, 0, seed(), clock_from=0)
        for row in samples(1440):
            world.advance(row, row['minute'] * 4 + 3)
        self.assertEqual(len(world.frames), 5760)
        for ledger in (world.climate, world.harbor, world.decisions, world.routines):
            self.assertEqual([row[0] for row in ledger], list(range(0, 5760, 4)))
        notes = [(round(m * SPEED), text) for m, text in world.events if text.startswith('天象 · ')]
        self.assertEqual(len(world.shows), len(notes))
        self.assertTrue({'solar', 'lunar', 'rainbow'}.issubset({e['kind'] for e in world.shows}))
        for e, (logged, text) in zip(world.shows, notes):
            start, end = e['at'], e['until']
            daylight = e['kind'] in ('solar', 'rainbow') or e.get('type') == 'sun'
            if daylight:
                self.assertEqual((start % 4, end - start, logged), (1, 2, start + 1))
            else:
                self.assertIn(start % 4, (0, 3))
                self.assertEqual((end - start, logged), (1, start))
                self.assertNotIn('食甚', text)
            if e['kind'] in ('solar', 'lunar'):
                self.assertEqual(_alignment(world.life, start - start % 4), e['kind'])
            self.assertIn(e['title'], text)
        for animal in world.animals:
            at, end = animal['at'], animal['until']
            self.assertLess(at, end)
            if animal['kind'] in ('butterfly', 'dolphin', 'egret', 'sparrow', 'dove'):
                self.assertTrue(all(k % 4 in (1, 2) for k in range(at, end)))
            if animal['kind'] == 'firefly':
                self.assertTrue(all(k % 4 in (0, 3) for k in range(at, end)))
        self.assertTrue(world.vessels)
        for vessel in world.vessels:
            self.assertEqual(vessel['until'] - vessel['at'], math.ceil(vessel['seconds'] / 15))
            if vessel['kind'] in ('sail', 'speedboat', 'yacht'):
                self.assertIn(vessel['at'] % 4, (1, 2))
        self.assertTrue(world.visits)
        self.assertTrue({'lamp', 'fish', 'inspect'}.issubset({trip['action'] for trip in world.people}))
        for trip in world.people:
            start = trip['at']
            hour, _ = world.resident_schedule(start, 0, world.tide_at(start))
            self.assertEqual((start % 4, trip['until']), (0, start + 4))
            self.assertEqual(trip['action'] == 'lamp', hour >= 18)
        for start, *_ in world.visits:
            hour, _ = world.resident_schedule(start, 0, world.tide_at(start))
            self.assertTrue(6 <= hour < 18)
        for c in world.climate:
            if world.frames[c[0]][8] == 17:
                self.assertLessEqual(temperature_at({'t': c[1], 'solarAmp': c[13]}, 0, 12), 0)


if __name__ == '__main__':
    unittest.main()
