"""Short, seed-limited visits to the island's grass banks."""

_RESERVE = 10
_FAIR = {0: 1, 1: 1, 5: .95, 6: .82, 7: .45, 15: .58, 22: .65}


def advance_feeders(a, rng, k, hour, *, calendar=False):
    """Sample once per five ticks with a dedicated RNG. Return arrivals and notes."""
    if k % 5 or k <= a.get("feeder_tick", -1):
        return [], []
    a["feeder_tick"] = k
    # Never put these into nature's list, which also limits its future arrivals.
    active = [e for e in a.get("feeders", ()) if e["at"] <= k < e["until"]]
    a["feeders"] = active
    if active or k < a.get("feeder_next", 0):
        return [], []

    spare = a["seeds"] - _RESERVE
    c = a.get("climate")
    fair = _FAIR.get(a["weather"], 0)
    light = int((18 - hour) / 6) if calendar else int((18 - hour) * 60 + 1e-7)
    if spare <= 0 or not c or not fair or hour < 6 or light < (1 if calendar else 2):
        return [], []
    t, wind, rain = c["t"], c["wind"], c["rate"]
    if (not -6 <= t <= 34 or wind >= 8 or c.get("gust", wind) >= 12 or rain >= 1
            or c.get("hail") or a.get("snow", 0) >= 2):
        return [], []

    # Most activity just after dawn, before dusk and during autumn seed fall.
    season = (k // 360) % 4
    food = min(1, spare / 22)
    chance = (.04 + .12 * food) * fair * (.91, .84, 1.12, .72)[season]
    if 10 <= hour < 15:
        chance *= .68
    if wind >= 6 or rain or t < 0 or t > 30:
        chance *= .57
    if rng.random() >= chance:
        return [], []

    sparrow = rng.random() < (.76 if t < 4 else .60)
    kind = "sparrow" if sparrow else "dove"
    count = 1 + int(spare >= 12 and rng.random() < (.34 if sparrow else .19))
    ticks = min(light, rng.randint(2 if sparrow else 3, 6))
    event = dict(kind=kind, at=k, until=k + ticks, seed=rng.getrandbits(32),
                 count=count, brief=True)
    # Commit one grain per bird at observation time. Replaying or carrying
    # the sighting across the daily cut must never debit the stock again.
    a["seeds"] -= count
    active.append(event)
    a["feeder_next"] = event["until"] + rng.randint(22, 38)
    visit = "小麻雀蹦到草坡上" if sparrow else "斑鸠落在草坡上"
    return [event], [f"{count} 只{visit}，啄食了 {count} 粒种子"]
