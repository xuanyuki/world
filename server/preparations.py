"""Weather precautions using the same next-date probabilities as the dashboard."""
from random import Random

from islanders import _FAIR, _LIGHT, _trip
from island_mind import pier_safe


_JOBS = {
    # Role, forecast statistic, minimum probability, log entry.
    "prepRope": ("fisher", "gale", 10, "渔民给小船加了一道缆绳"),
    "prepShutter": ("keeper", "gale", 10, "守塔人关好木屋的防风板"),
    "prepNet": ("fisher", "precip", 38, "渔民提前收起晾晒的渔网"),
    "prepSnow": ("keeper", "snow", 10, "守塔人在屋前备好雪铲和防滑砂"),
}
_RISKS = {"gale": "强阵风", "precip": "降水", "snow": "积雪增加"}


def settle(life, k, hour, tide, decision, today, read_forecast):
    """Offer one precaution after ferry and joint duties have been assigned.

    Local cues decide when to consult the bulletin, never the future weather.
    A fisher already checking a line or mending a net can finish by securing
    that same piece of gear. All other paid outings take precedence.
    """
    mind, c = life["mind"], life["climate"]
    if (k % 4 or k < mind.get("prepNext", 0) or decision[0] != k or c["k"] != k
            or not 6 <= hour <= 18 - 4/60 or life["weather"] not in _FAIR + _LIGHT
            or c["storm"] or c["hail"] or not -15 <= c["t"] < 36
            or not 0 <= c["gust"] < 10.8 or not 0 <= c["wind"] < 9
            or not 0 <= c["rate"] < 1 or any(t.get("lead") is not None for t in today)):
        return

    busy = {t["kind"]: t["action"] for t in today}
    keeper = decision[3] == 3 and decision[5] >= 48 and "keeper" not in busy
    pier = (8 <= tide <= 90 and pier_safe(life["weather"], c["wind"], c["rate"])
            and decision[6] >= 48)
    fisher = pier and decision[4] == 3 and "fisher" not in busy
    options = []
    # Gusts are bounded to a 6 m/s increase per date. A pressure anomaly
    # and a rising breeze are a reason to check even before the sea is rough.
    if c["gust"] >= 7.9 and c["wind"] >= 5.5 and abs(c["low"]) >= 5:
        if keeper:
            options.append("prepShutter")
        if fisher or (pier and busy.get("fisher") == "moor"):
            options.append("prepRope")
    if c["cloud"] >= .65:
        if keeper and c["t"] < 1.5:
            options.append("prepSnow")
        if c["t"] >= 2.2 and (fisher or (pier and busy.get("fisher") == "net")):
            options.append("prepNet")
    if not options:
        return

    day = read_forecast()
    if not day or day["k"] != k + 4:
        return
    choices, weights = [], []
    for action in options:
        role, risk, threshold, _ = _JOBS[action]
        if day[risk] < threshold:
            continue
        urgency = day[risk] / threshold
        if action == "prepRope":
            urgency *= 1 + (tide + mind["rope"]) / 180
        elif action == "prepNet":
            urgency *= 1 + mind["net"] / 100
        choices.append(action)
        weights.append(urgency)
    if not choices:
        return

    rng = Random(f"precaution:1:{life['seed']}:{k}")
    action = rng.choices(choices, weights)[0]
    role, risk, threshold, note = _JOBS[action]
    energy = decision[5 + int(role == "fisher")]
    # Small precautions are worthwhile even for low-probability wind and
    # snow. Different workers can take different chances in the same weather.
    # Remember at most one small score per job. No number of false alarms
    # should make a resident ignore a dangerous forecast.
    experience = mind.get("prepMemory", {}).get(action, 0)
    if rng.random() >= min(.94, .46 + .19 * day[risk] / threshold + .003 * (energy - 48)
                           + .01 * experience):
        return
    # Replace rest recovery, or retain the cost of compatible pier work.
    cost = (energy - mind[role]["energy"] + rng.randint(3, 6)
            if role in busy else rng.randint(8, 14))
    trip = _trip(role, action, k, rng)
    trip.update(cost=cost, prep=dict(at=k, forTick=k + 4, risk=risk, chance=day[risk]))
    mind[role]["energy"] = energy - cost
    mind["prepared"] = [k + 4, action]
    mind["prepNext"] = k + 4 * rng.randint(3, 6)
    roster = [t for t in today if t["kind"] != role] + [trip]
    roster.sort(key=lambda t: t["kind"] == "fisher")
    return roster, f"人物 · 明日{_RISKS[risk]}概率 {day[risk]}%，{note}"


def finish(life, k, reading):
    """Resolve once at the end of the forecast date. Never change the weather."""
    mind = life.get("mind")
    if not mind or "prepared" not in mind:
        return
    target, action = mind["prepared"]
    if k < target + 3:
        return
    del mind["prepared"]
    # A gap or a partial date cannot supply a verified outcome.
    if k != target + 3 or reading[0] != target:
        return
    if action == "prepNet":
        actual, hit = reading[5], reading[5] > 0
        account, key, effect = mind, "net", -3
    elif action == "prepSnow":
        actual = round(life["snow"] - reading[9], 5)
        hit = actual >= .1
        account, key, effect = mind, "road", -18
        if hit:
            # Charge the new snow only once, before clearing the path.
            mind["road"] = min(100, mind["road"] + round(actual * 180))
            mind["snow"] = life["snow"]
    else:
        actual, hit = reading[6], reading[6] >= 13.9
        account, key, effect = ((mind, "rope", -6) if action == "prepRope"
                                else (mind["keeper"], "energy", 5))
    before = account[key]
    if hit:
        account[key] = max(0, min(100, before + effect))
    memory = mind.setdefault("prepMemory", {})
    memory[action] = max(-4, min(4, memory.get(action, 0) + (1 if hit else -1)))
    return [target, action, actual, before, account[key]]
