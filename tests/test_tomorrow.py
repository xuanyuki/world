"""Run directly with --bench for the default 512-member timing comparison."""
import copy
import random
import sys
import unittest
from statistics import median
from timeit import repeat
from unittest.mock import patch

import daily_weather_core
from forecast import outlook, tomorrow
from island_v3 import snow_fluxes


def world(k, epoch=0, wet=False):
    a = dict(seed=528, entropy=73, weather=0, moisture=55, snow=2,
             calendarFrom=0, dailyWeatherFrom=0, stormsFrom=0)
    t = k // 4 * 4
    daily_weather_core.advance_daily_weather(a, random.Random(528), t, (epoch / 3600 + 8 + t / 60) % 24)
    if wet:
        a.update(moisture=94, weather=2, entropy=9876)
        a['climate'].update(rate=4, cloud=1.1, rh=96, pressure=1002, wind=14, gust=20, low=12)
    return a


class TomorrowTest(unittest.TestCase):
    def check_day(self, a, epoch, k, **options):
        original = copy.deepcopy(a)
        day = tomorrow(a, epoch, k, snow_fluxes, **options)
        self.assertEqual(a, original)
        bulletin = outlook(a, epoch, k, snow_fluxes, **options)
        self.assertEqual(a, original)
        self.assertEqual(day, bulletin.get('days', [None])[0])
        return day

    def test_daily(self):
        for k, epoch, wet, members in [(0, 0, False, 1), (541, 0, True, 32),
                                       (1438, 3600, False, 17), (1263, 1700000000, True, 64)]:
            with self.subTest(k=k):
                a = world(k, epoch, wet)
                a['dailyWeatherFrom'] = k
                day = self.check_day(a, epoch, k, members=members)
                self.assertEqual(day['k'], (k // 4 + 1) * 4)
        self.check_day(world(540, wet=True), 0, 540)

    def test_old_bulletins(self):
        a = world(29)
        a['dailyWeatherFrom'] = 30
        self.assertEqual(self.check_day(a, 0, 29, members=16)['k'], 32)
        del a['dailyWeatherFrom']
        a['calendarFrom'] = 30
        self.assertIsNone(self.check_day(a, 0, 29, members=16))
        del a['calendarFrom']
        self.assertIsNone(self.check_day(a, 0, 29, members=16))

    def test_only_first_date_in_member_order(self):
        a = world(541)
        draws = []
        advance = daily_weather_core.advance_daily_weather

        def record(state, rng, tick, hour):
            draws.append((tick, rng.getstate()))
            advance(state, rng, tick, hour)

        with patch.object(daily_weather_core, 'advance_daily_weather', record):
            outlook(a, 0, 541, snow_fluxes, members=8)
            expected = draws[::7]
            draws.clear()
            tomorrow(a, 0, 541, snow_fluxes, members=8)
        self.assertEqual([tick for tick, _ in draws], [544] * 8)
        self.assertEqual(draws, expected)


def benchmark():
    a = world(541, wet=True)
    def timing(fn):
        return median(repeat(lambda: fn(a, 0, 541, snow_fluxes), number=3, repeat=5)) * 1000 / 3

    one, seven = timing(tomorrow), timing(outlook)
    print(f'tomorrow {one:.2f} ms, outlook {seven:.2f} ms, speedup {seven / one:.2f}x')


if __name__ == '__main__':
    if '--bench' in sys.argv:
        benchmark()
    else:
        unittest.main()
