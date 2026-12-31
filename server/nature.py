"""Seeded wildlife and sky events for the fictional island calendar."""
import math


_SYNODIC_TICKS = 118.12236


def moon_anchor(seed, calendar_from):
    """Continue the old phase at the cutover, using the new period thereafter."""
    return calendar_from - moon_phase(seed, calendar_from) * _SYNODIC_TICKS


def moon_phase(seed, k, calendar_from=None):
    """Zero is new, half is full. Match islandMoonPhase after the cutover."""
    if calendar_from is not None and k >= calendar_from:
        turns = (k - moon_anchor(seed, calendar_from)) / _SYNODIC_TICKS
        phase = turns - math.floor(turns)
        return 0.0 if phase == 1 else phase

    # Keep new and full moons at least ten minutes from a weather change.
    offset = seed % 4 * 30 + 10 + 5 * (seed // 4 % 3)
    return ((k - offset) % 120) / 120


_ANIMALS = {
    # Arrival probability per sample, maximum group, cooldown, journal text.
    "crab": (.065, 3, 85, "只螃蟹爬过潮间带"),
    "otter": (.044, 2, 145, "只水獭在礁石间探头"),
    "dolphin": (.046, 3, 120, "只海豚跃出海面"),
    "turtle": (.039, 2, 155, "只海龟浮出水面"),
    "whale": (.023, 1, 330, "头鲸在远海换气"),
    "butterfly": (.085, 3, 85, "只蝴蝶飞过花丛"),
    "firefly": (.074, 3, 85, "只萤火虫在树下闪烁"),
    "egret": (.052, 2, 105, "只白鹭在浅滩觅食"),
    "seal": (.047, 3, 125, "只海豹在礁石上歇脚"),
}


def _visitors(a, hour, tide):
    c = a.get("climate")
    w = a["weather"]
    if not c or w not in (0, 1, 2, 3, 5, 6, 7, 8, 15, 22, 23):
        return
    t, wind = c["t"], c["wind"]
    if wind >= 10 or c["rate"] >= 2.5:
        return
    day = 6 <= hour < 18
    calm = wind < 7 and not c["rate"] and w not in (3, 23)
    if tide <= 43 and 7 <= t <= 32 and (not day or t < 26):
        yield "crab"
    if 16 <= tide <= 82 and 1 <= t <= 25 and (5 <= hour < 11 or 15 <= hour < 21):
        yield "otter"
    if calm and tide >= 45 and 9 <= t <= 31 and day:
        yield "dolphin"
    if wind < 8 and tide >= 48 and t >= 18 and (hour < 10 or hour >= 15):
        yield "turtle"
    if calm and tide >= 64 and -9 <= t <= 19 and 5 <= hour < 20:
        yield "whale"
    if (w in (0, 1, 5) and 7.5 <= hour < 17.5 and 14 <= t <= 32 and
            wind <= 6 and a["bloom"] >= 4 and a["trees"] >= 2):
        yield "butterfly"
    if (not day and 15 <= t <= 30 and wind < 5 and not c["rate"] and
            c["rh"] >= 60 and a["moisture"] >= 35 and a["trees"] >= 5):
        yield "firefly"
    if day and tide <= 48 and 4 <= t <= 33:
        yield "egret"
    if tide <= 42 and -11 <= t <= 17 and 5 <= hour < 20:
        yield "seal"


def _animal(a, rng, k, hour, tide, window):
    if len(a["animals"]) >= 2 or window < 10:
        return
    seen = a.setdefault("nature_seen", {})
    roll = rng.random()
    for kind in _visitors(a, hour, tide):
        probability, group, pause, _ = _ANIMALS[kind]
        if kind in seen and k - seen[kind] < pause:
            continue
        roll -= probability
        if roll < 0:
            seen[kind] = k
            duration = rng.choice((20, 25, 30, 35, 40))
            if kind in ("butterfly", "firefly"):
                duration = min(duration, window)
            return dict(kind=kind, at=k, until=k + duration,
                        seed=rng.getrandbits(32), count=rng.randint(1, group))


_ECLIPSES = {
    "solar": (("partial", "日偏食"), ("annular", "日环食"), ("total", "日全食")),
    "lunar": (("partial", "月偏食"), ("penumbral", "半影月食"), ("total", "月全食")),
}


def eclipse_window(a, k, hour):
    """Return the sole possible (kind, start, end) in this new-calendar segment."""
    start = k - k % 30
    anchor = moon_anchor(a["seed"], a["calendarFrom"])
    # Twice the resolution of islandLunar keeps half-lunations integral too.
    # Floor the anchor once, comparing back in ticks at exact boundaries.
    units = 50000
    half_month = round(_SYNODIC_TICKS * units / 2)
    origin = round(anchor * units)
    if origin / units > anchor:
        origin -= 1
    index = round(((start + 15) * units - origin) / half_month)
    alignment = origin + index * half_month
    peak = 5 * ((alignment + 5 * units // 2) // (5 * units))

    # The nearest five-tick frame must have room for both contacts. A day
    # file is exactly 288 weather segments, so this also contains the event.
    radius = min(10, peak - start, start + 30 - peak)
    if radius < 5 or peak - radius < a["calendarFrom"]:
        return
    at = peak - radius
    first_hour = (hour + (at - k) / 60) % 24
    if index % 2:
        if first_hour >= 19 or first_hour < 4.5:
            return "lunar", at, peak + radius
    elif 7 <= first_hour < 16.75 and peak // 4 == alignment // (4 * units):
        # Lunar day one is the entire four-tick day containing conjunction.
        return "solar", at, peak + radius


def _show(a, rng, k, hour, window):
    calendar_from = a.get("calendarFrom")
    modern = calendar_from is not None and k >= calendar_from
    if a["shows"] or window < (10 if modern else 20) or a["weather"] not in (0, 1):
        return
    night = hour >= 19 or hour < 4.5
    kind = None
    if not modern:
        # Gate on the observation, even if its lookahead crosses the cutover.
        phase = moon_phase(a["seed"], k + 10)
        until = k + 20
        if 7 <= hour < 16.75 and phase == 0:
            kind = "solar"
        elif night and phase == .5:
            kind = "lunar"
    else:
        # An optical display begun before a mid-segment cutover may still run.
        active = a.get("optics", {}).get("active")
        if active and k < active["until"]:
            return
        slot = eclipse_window(a, k, hour)
        if slot and slot[1] == k:
            kind, _, until = slot
        phase = moon_phase(a["seed"], k + 10, calendar_from)
    if kind:
        if rng.random() >= .14:
            return
        subtype, title = rng.choices(_ECLIPSES[kind], weights=(5, 3, 2))[0]
        strength = {"total": 1, "annular": .9, "penumbral": .32}.get(subtype)
        if subtype == "partial":
            strength = round(rng.uniform(.46, .84), 3)
        return dict(kind=kind, type=subtype, title=title, at=k, until=until,
                    seed=rng.getrandbits(32), strength=strength)
    # Darker nights favour fainter displays. Check once per weather interval
    # and leave full-moon windows free for an eclipse.
    if not night or k % 30 or .3 < phase < .7:
        return
    if k - a.get("nature_sky", -110) < 110 or rng.random() >= .24:
        return
    cold = a.get("climate") and a["climate"]["t"] < 7
    kind, title = rng.choices((("meteor", "流星雨"), ("comet", "彗星"), ("aurora", "极光")),
                              weights=(6, 2, 5 if cold else 1))[0]
    # A longer display can continue across midnight. Its midpoint still
    # falls before the next weather observation.
    return dict(kind=kind, title=title, at=k, until=k+rng.choice((30, 40, 50)),
                seed=rng.getrandbits(32), strength=round(rng.uniform(.55, 1), 3))


def advance_nature(a, rng, k, hour, tide):
    """Advance one five-minute sample. Never fill missing ticks or log ahead."""
    new_animals, new_shows, notes = [], [], []
    if a.get("nature_tick") == k:
        return new_animals, new_shows, notes
    a["nature_tick"] = k
    for key in ("animals", "shows"):
        a[key] = [e for e in a.get(key, ()) if e["at"] <= k < e["until"]]
    daily = a.get("dailyWeatherFrom") is not None and k >= a["dailyWeatherFrom"]
    window = 30 if daily else 30 - k % 30
    visitor = _animal(a, rng, k, hour, tide, window)
    if visitor:
        a["animals"].append(visitor)
        new_animals.append(visitor)
        notes.append(f'{visitor["count"]} {_ANIMALS[visitor["kind"]][3]}')
    if daily:
        # Daily skies have their own sampler, independent of the wildlife stream.
        return new_animals, new_shows, notes
    show = _show(a, rng, k, hour, window)
    if show:
        a["shows"].append(show)
        a["nature_sky"] = k
        new_shows.append(show)
    for event in a["shows"]:
        if 2*k == event["at"] + event["until"] and a["weather"] in (0, 1):
            suffix = {"comet": "划过夜空", "meteor": "洒落海面上空", "aurora": "映亮夜空"}
            notes.append(event["title"] + suffix.get(event["kind"], " · 食甚"))
    return new_animals, new_shows, notes
