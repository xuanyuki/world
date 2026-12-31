"""One island date of round trips, driven only by the caller's people RNG."""

# climate.WEATHER codes. Unknown weather also keeps everyone indoors.
_FAIR = (0, 1, 5, 6)                  # clear through overcast
_LIGHT = (2, 4, 7, 8, 15, 22, 23)     # showers, light snow/rain, mist or haze


def _trip(kind, action, k, rng):
    return dict(kind=kind, at=k, until=k + 4, action=action, seed=rng.randrange(1, 2**32))


def plan_people(a, rng, k, hour, tide) -> list[dict]:
    """Plan at most one outing per resident for [k, k+4), including the return."""
    weather, c = a.get("weather"), a.get("climate")
    if k % 4 or not c or weather not in _FAIR + _LIGHT:
        return []

    # Require a safe reading even when the sky code is fair. A force-six
    # gust, moderate precipitation or active storm cancels both routes.
    wind, gust, rate = c.get("wind", -1), c.get("gust", -1), c.get("rate", -1)
    if (c.get("hail") or c.get("storm") or not 0 <= wind < 10
            or not 0 <= gust < 10.8 or not 0 <= rate < 2.5):
        return []

    calm = weather in _FAIR and wind < 8 and rate == 0
    if not 6 <= hour < 18:
        patrol = .10 if hour >= 22 or hour < 5 else .36
        if calm and weather in (0, 1) and rng.random() < patrol:
            return [_trip("keeper", "lamp", k, rng)]
        return []

    people = []
    season = k // 360 % 4
    if rng.random() < (.71 if calm else .30):
        # In winter, more visits are for tower maintenance. The forest
        # edge is the short, sheltered route in marginal weather.
        inspect = calm and rng.random() < (.72 if season == 3 else .55)
        people.append(_trip("keeper", "inspect" if inspect else "look", k, rng))

    # The moored skiff is permanent, independent of passing vessels or sails.
    # A higher tide makes boarding easier. Favor fishing near dawn and dusk.
    if calm:
        peak = hour < 10 or hour >= 15
        chance = .34 + .07 * min(tide / 50, 1) + (.04 if peak else 0)
        if rng.random() < chance:
            fish = rng.random() < .30 + .004 * tide + (.10 if peak else 0)
            people.append(_trip("fisher", "fish" if fish else "net", k, rng))
    elif wind < 8 and rate < .35 and weather != 4 and rng.random() < .20:
        people.append(_trip("fisher", "net", k, rng))
    return people
