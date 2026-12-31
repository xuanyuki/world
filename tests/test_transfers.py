"""The island's gain must come from the same day's East Bay surplus."""
from copy import deepcopy
import unittest

import island_exchange as ferry
import resident_day
from test_routines import world, sample, FixtureSampler


def crossing(seed, food, stores):
    row = [0] * 26
    row[9], row[12], row[14], row[23], row[24] = 10, food, 3, 2, 2
    return ferry.advance(None, row, [0] * 9 + [61], [0] * 10, seed,
                         hour=8, stores=stores)[1]


class TransferTest(unittest.TestCase):
    def test_only_whole_portions_fit_and_the_town_keeps_twelve_days(self):
        for seed, purpose, portions in ((25, ferry.MARKET, 1), (115, ferry.SUPPLY, 2),
                                        (264, ferry.SUPPLY, 2)):
            with self.subTest(seed=seed):
                food, stores = 120 + portions, 100 - 6 * portions
                trip = crossing(seed, food, stores)
                self.assertEqual(trip[4], purpose)
                self.assertEqual(trip[1], ferry.EAST if seed == 264 else ferry.LIGHT)
                for remaining, level in ((food - 1, stores), (food, stores + 1)):
                    self.assertNotEqual(crossing(seed, remaining, level)[4], purpose)
                for remaining, level in ((120, 0), (130, 95), (130, 100)):
                    self.assertNotIn(crossing(seed, remaining, level)[4], ferry.CARGO)
                # Legacy jobs use the original weights, even at zero surplus.
                self.assertEqual(crossing(seed, 0, None), trip)

    def test_market_purchase_and_delivery_conserve_both_stock_ledgers(self):
        for seed, k, portions in ((528, 376, 1), (126, 68, 2), (528, 1580, 2)):
            with self.subTest(seed=seed, tick=k):
                w, sampler = world(seed), FixtureSampler()
                for minute in range(k // 6 + 1):
                    w.advance(sample(sampler, minute), k)
                previous, row = w.harbor[-2:]
                self.assertEqual(w.visits[-1][0], k)
                entry, = [r for r in w.routines[-1][1:] if r[0] in ("visit", "host")]
                _, _, key, before, after = entry
                self.assertEqual(key, "stores")
                self.assertEqual(after - before, 6 * portions)
                self.assertEqual(after, w.life["mind"]["stores"])
                stock, crop, fish, eaten, trade, waste, coins = row[12:19]
                self.assertEqual(stock, previous[12] + crop + fish - eaten - trade - waste - portions)
                self.assertEqual(coins, previous[18] + min(trade, 2 * trade) - 45 * (row[22] > 0))
                self.assertGreaterEqual(stock, 12 * row[9])
                self.assertEqual(stock, w.life["harbor"]["food"])
                self.assertEqual(row, w.life["harbor"]["last"])
                if k == 1580:
                    # The independent fishing trip filled part of the same store first.
                    self.assertEqual(entry[0], "host")
                    self.assertEqual(w.routines[-1][2][0], "fish")
                    self.assertEqual(w.routines[-1][2][4], before)
                old = deepcopy((w.life, row, w.routines))
                w.settle_harbor(k)
                self.assertEqual(old, (w.life, row, w.routines))

    def test_stale_transfer_cannot_partially_charge_either_side(self):
        for food, stores, recorded in ((122, 89, 122), (121, 88, 121), (124, 88, 122)):
            row = [0] * 26
            row[9], row[12] = 10, recorded
            life = dict(mind=dict(stores=stores), harbor=dict(food=food, last=row.copy()))
            before = deepcopy((life, row))
            with self.assertRaises(ValueError):
                resident_day._visit(life, {}, ferry.SUPPLY, row)
            self.assertEqual((life, row), before)
