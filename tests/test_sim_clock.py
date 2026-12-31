"""Wall-time boundaries must not reinterpret a stored logical island date."""
import unittest

from archives import combined
from sim_clock import (elapsed_at, first_tick, hour_at, minute_at, rolling_cutoff,
                       tick_at, volume_at, volume_tick)


class ClockTest(unittest.TestCase):
    def test_exact_boundaries_and_seconds(self):
        # Old day 1 and the first two minutes of day 2 run at the old speed.
        change = 8652
        for tick, second in [(-1, -10), (0, 0), (8639, 86390), (8640, 86400),
                             (8651, 86510), (8652, 86520), (8653, 86535),
                             (8656, 86580), (14403, 172785), (14404, 172800)]:
            with self.subTest(tick=tick):
                self.assertEqual(elapsed_at(tick, change), second)
                self.assertEqual(tick_at(second, change), tick)
                self.assertEqual(tick_at(second - .001, change), tick - 1)
                self.assertEqual(minute_at(tick, change), second // 60)
                self.assertEqual(volume_at(tick, change), second // 86400)
        self.assertEqual(elapsed_at(8652.5, change), 86527.5)
        self.assertEqual(first_tick(1443, change), 8656)
        self.assertEqual(volume_tick(0, change), 0)
        self.assertEqual(volume_tick(1, change), 8640)
        self.assertEqual(volume_tick(2, change), 14404)
        self.assertEqual(volume_tick(3, change), 20164)

    def test_date_season_year_and_legacy_clock(self):
        epoch = 1_000_000_000.123
        for tick in (0, 1, 4, 360, 1440, 7201):
            self.assertEqual(elapsed_at(tick, None), tick * 10)
            self.assertEqual(tick_at(tick * 10, None), tick)
            old_hour = (epoch / 3600 + 8 + tick / 60) % 24
            self.assertEqual(hour_at(epoch, tick, None), old_hour)
            self.assertEqual(hour_at(epoch, tick, 8652), old_hour)
        self.assertEqual(elapsed_at(4, 0), 60)
        self.assertEqual(elapsed_at(360, 0), 90 * 60)
        self.assertEqual(elapsed_at(1440, 0), 6 * 3600)
        self.assertEqual(volume_tick(1, 0), 5760)
        self.assertEqual(volume_tick(1, None), 8640)
        self.assertEqual([hour_at(epoch, 8652 + k, 8652) for k in (0, 1, 2, 3, 3.5, 4)],
                         [0, 6, 12, 18, 21, 0])

    def test_rolling_window_keeps_exactly_one_real_day_across_change(self):
        change = 8652
        # Compare to a full historical series. The earliest valid tick can
        # fall on a different grid when 24 hours ago still used 10-second ticks.
        all_seconds = list(range(0, 86520, 10)) + list(range(86520, 172860, 15))
        for now in (8640, 8651, 8652, 8653, 8654, 8655, 14399, 14403, 14404, 14405):
            with self.subTest(now=now):
                epoch = 1_000_000_000.123
                seconds = all_seconds[now]
                first = next(k for k, t in enumerate(all_seconds) if t > seconds - 86400)
                self.assertEqual(rolling_cutoff(now, change), first - 1)
                split = 8640 if now < 14404 else 14404
                day = 1 if now < 14404 else 2

                def packet(number, a, end):
                    samples = [[epoch + all_seconds[k], 5, 1024, 1, 4096] for k in range(a, end)
                               if not all_seconds[k] % 60]
                    return dict(day=number, start=epoch, minutes=samples, habitat={"builds": {}},
                                frames=[[k / 6] for k in range(a, end)],
                                events=[[k / 6, "观测"] for k in range(a, end, 4)],
                                harborFrom=0, harbor=[[k] for k in range(a, end, 4)])

                prior = packet(day - 1, 0 if day == 1 else 8640, split)
                today = packet(day, split, now + 1)
                if now >= change:
                    today["clockFrom"] = change
                window = combined(today, prior, [day - 1])
                self.assertEqual(len(window["minutes"]), 1440)
                self.assertEqual(window["minutes"][0][0], epoch + (seconds // 60 - 1439) * 60)
                self.assertEqual([round(f[0] * 6) for f in window["frames"]], list(range(first, now + 1)))
                first_date = (first + 3) // 4 * 4
                self.assertEqual([round(e[0] * 6) for e in window["events"]],
                                 list(range(first_date, now + 1, 4)))
                self.assertEqual(window["habitat"]["history"][-1][0], split)


if __name__ == "__main__":
    unittest.main()
