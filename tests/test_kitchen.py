"""Fish soup is a choice of meal, not a second catch or a second ration."""
import json
import unittest

from archives import combined
from island_kitchen import settle
from island_v3 import DAY, SPEED, World


def home():
    # This seed accepts the meal on each of the dates used to test vetoes.
    return dict(seed=72, mind=dict(stores=55), climate={})


def catch(k=0):
    return dict(kind='fisher', action='fish', at=k, haul=38, stockBefore=17, stockAfter=55)


def meal(life, k=4, hour=7, *, actions=(0, 0), reasons=(3, 3), energy=(70, 70),
         outings=(), visit=None):
    decision = [k, *actions, *reasons, *energy, 0, 0, 0, 0]
    return settle(life, k, hour, decision, outings, visit)


class KitchenTest(unittest.TestCase):
    def test_only_newly_stored_fish_can_be_used_once_on_a_later_date(self):
        for trip in (dict(kind='fisher', action='fish', at=0),
                     dict(catch(), haul=0, stockAfter=17),
                     dict(catch(), stockBefore=100, stockAfter=100), catch(-4)):
            with self.subTest(trip=trip):
                life = home()
                self.assertIsNone(meal(life, 0, outings=[trip]))
                self.assertNotIn('freshFishAt', life['mind'])
                self.assertIsNone(meal(life))

        life = home()
        self.assertIsNone(meal(life, 0, outings=[catch()]))
        self.assertIsNone(meal(life, 0))
        self.assertEqual(meal(life, outings=[catch()]), [4, 1, 0])
        self.assertIsNone(meal(life))
        self.assertIsNone(meal(life, 8))
        self.assertEqual(life['mind'], {'stores': 55})

    def test_meal_windows_and_safety(self):
        for hour in (5.99, 8, 11.49, 13, 16.99, 19.5, 23):
            life = home()
            meal(life, 0, outings=[catch()])
            self.assertIsNone(meal(life, hour=hour))
            self.assertEqual(life['mind']['freshFishAt'], 0)
        for hour in (6, 11.5, 17, 19.49):
            life = home()
            meal(life, 0, outings=[catch()])
            self.assertEqual(meal(life, hour=hour, reasons=(1, 1)), [4, 1, 0])
        life = home()
        meal(life, 0, outings=[catch()])
        self.assertIsNone(meal(life, visit=[4, 0, 1, 1, 0, 8]))
        self.assertIsNone(meal(life, energy=(47, 47)))
        self.assertIsNone(meal(life, actions=(1, 6)))
        self.assertIsNone(meal(life, reasons=(0, 2)))
        life['climate']['storm'] = .3
        self.assertIsNone(meal(life))
        life['climate']['storm'] = 0
        self.assertEqual(meal(life, energy=(48, 47)), [4, 0, 0])

    def test_preparations_and_empty_trips_leave_only_the_other_cook_available(self):
        keeper = dict(at=4, kind='keeper', action='prepSnow')
        fisher = dict(at=4, kind='fisher', action='prepNet')
        empty = dict(catch(4), haul=0, stockAfter=17)
        for trips, expected in (([keeper], [4, 1, 0]), ([fisher], [4, 0, 0]),
                                ([empty], [4, 0, 0]), ([keeper, empty], None)):
            with self.subTest(trips=trips):
                life = home()
                meal(life, 0, outings=[catch()])
                self.assertEqual(meal(life, outings=trips), expected)

    def test_age_uses_elapsed_dates_even_if_observations_are_missing(self):
        for k, stores, expected in ((16, 1, [16, 1, 0]), (20, 1, None), (4, 0, None)):
            life = home()
            meal(life, 0, outings=[catch()])
            life['mind']['stores'] = stores
            self.assertEqual(meal(life, k), expected)
            self.assertNotIn('freshFishAt', life['mind'])

    def test_rollover_retains_catch_and_only_the_visible_meals(self):
        life = home()
        meal(life, DAY - 4, outings=[catch(DAY - 4)])
        restored = World(0, 1, json.loads(json.dumps(life)))
        soup = meal(restored.life, DAY)
        self.assertEqual(soup, [DAY, 0, DAY - 4])
        self.assertEqual(soup, meal(life, DAY))
        today = dict(start=0, day=1, frames=[[(DAY + 8) / SPEED]], meals=[soup],
                     minutes=[], events=[], habitat={'builds': {}})
        prior = dict(today, day=0, frames=[[0]], meals=[[4, 1, 0], [8, 0, 4]])
        self.assertEqual(combined(today, prior, [0])['meals'], [[8, 0, 4], soup])
        del prior['meals']  # A sealed, pre-upgrade volume has no catch records.
        self.assertEqual(combined(today, prior, [0])['meals'], [soup])
