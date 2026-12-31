"""Seeded, short-lived vessel crossings for the island's five-tick samples."""

# Real seconds from entry to exit, inclusive, and the journal entry.
_VESSELS = {
    "yacht": (8, 13, "一艘游艇驶过海湾"),
    "fishing": (10, 16, "一艘渔船从礁石外驶过"),
    "liner": (14, 22, "远海驶过一艘轮船"),
    "speedboat": (4, 7, "一艘快艇划出一道白浪"),
    "sail": (12, 19, "一艘小帆船乘风驶过"),
}

# Only fair skies, light rain, light mist and haze permit a crossing.
# Sea fog, dense fog and severe weather have no entry.
_VISIBILITY = {
    0: 1, 1: 1, 5: .97, 6: .89,
    2: .72, 7: .80, 8: .67, 15: .86,
    22: .45, 23: .55,
}


def advance_passage(a, rng, k, hour, tide, *, calendar=False):
    """Return only a new crossing. Retain the last one in life across saves."""
    last = a.get("passage")
    # Leave ten ticks clear after the exclusive end, even across days.
    if last and k < last["until"] + 10:
        return None

    visibility = _VISIBILITY.get(a["weather"], 0)
    c = a.get("climate")
    if not visibility or not c:
        return None
    wind, gust, rate = c["wind"], c["gust"], c["rate"]
    if wind >= 10 or gust >= 13.9 or rate >= 2.5 or c.get("hail"):
        return None

    # Same wind-driven swell as scene.js for the permitted weather codes.
    swell = max(0, (max(wind / 19, gust / 32) - .34) / .66)
    day = 6 <= hour < 18
    chance = (.30 if day else .21) * (.78 + .22 * min(tide / 65, 1))
    chance *= visibility * (1 - .12 * rate) * (1 - 1.5 * swell)
    if rng.random() >= chance:
        return None

    calm = wind < 8 and gust < 10.8 and rate < 1.5 and visibility >= .8
    weights = {
        "yacht": (28 if day else 9) if calm else 0,
        "fishing": 32 if 5 <= hour < 9 or 16 <= hour < 20 else 23,
        "liner": 21 if day and tide >= 30 else 30,
        "speedboat": (30 if day else 6) if calm else 0,
        "sail": 5 if calm and day and wind >= 1.6 and tide >= 35 else 0,
    }
    if calendar and not day:
        weights['sail'] = weights['speedboat'] = weights['yacht'] = 0
        if hour < 5 or hour >= 20:
            weights['fishing'] = 0
    if last and k - last["at"] < 60:
        weights[last["kind"]] *= .25
    kind = rng.choices(tuple(weights), weights=weights.values())[0]
    low, high, title = _VESSELS[kind]
    seconds = rng.randint(low, high)
    ticks = (seconds + 9) // 10
    if calendar:
        seconds *= 1.5
    record = dict(kind=kind, at=k, until=k + ticks,
                  seed=rng.randrange(1, 2**32), title=title, seconds=seconds)
    a["passage"] = record
    return record
