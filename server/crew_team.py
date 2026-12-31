"""Optional joint jobs after the day's individual choices and ferry reservations."""
from random import Random

from island_mind import COST, NAMES
from islanders import _FAIR


_ROLES = ("keeper", "fisher")
# Individual action, lead, work backlog, paired action, journal entry.
_JOBS = (
    (6, 1, "net", "pairNet", "守塔人撑开渔网，和渔民在栈桥合力补网"),
    (7, 1, "rope", "pairRope", "渔民系缆，守塔人搭手拉紧绳索，两人合力稳住小船"),
    (4, 0, "road", "pairSnow", "守塔人和渔民合力清雪，扫开木屋前的小路"),
)


def _safe(life, k, hour, tide, snow):
    c = life.get("climate") or {}
    # Require an observed opening. A weather code alone cannot establish
    # visibility, storm risk or that the two can get home before nightfall.
    return (c.get("k") == k and life.get("weather") in _FAIR + (4,)
            and c.get("storm") == c.get("hail") == 0
            and all(type(v) in (float, int) and low <= v < high for v, low, high in (
                (hour, 6, 18 - 4/60), (tide, 0, 101), (snow, 0, 31),
                (c.get("t"), -14, 35), (c.get("wind"), 0, 8),
                (c.get("gust"), 0, 10.8), (c.get("rate"), 0, 1))))


def settle(life, decision, trips, k, hour, tide, snow):
    """Return two replacement outings and a note, or None without new work.

    The original decision describes intentions and opening energy. Backlogs
    already include solo work, so need and gain cover just the joint effort.
    Each cost covers the full day, including a lead's existing expenditure.
    """
    mind = life.get("mind")
    if (not mind or not decision or len(decision) != 11 or decision[0] != k or k % 4
            or k < mind.get("teamNext", 0) or not _safe(life, k, hour, tide, snow)):
        return
    visit = (life.get("exchange") or {}).get("visit")
    if visit and visit[0] == k:
        return

    actions, reasons, energy = decision[1:3], decision[3:5], decision[5:7]
    if any(a == 0 and why != 3 for a, why in zip(actions, reasons)):
        return
    if not all(type(e) is int and 48 <= e <= 100 for e in energy):
        return
    candidates, weights = [], []
    for job in _JOBS:
        action, lead, task, _, _ = job
        if actions[1-lead] or actions[lead] not in (0, action):
            continue
        if actions[lead]:
            if (len(trips) != 1 or trips[0]["kind"] != _ROLES[lead]
                    or trips[0]["action"] != NAMES[action] or trips[0]["at"] != k
                    or trips[0]["until"] != k + 4):
                continue
        elif trips:
            continue
        need = mind[task]
        if need < (12 if actions[lead] else 18):
            continue
        if task == "road":
            if snow < .12:
                continue
            urgency = 1 + min(snow, 1)
        else:
            if life["climate"]["rate"] or life["weather"] == 4 or not 10 <= tide <= 88:
                continue
            # Low provisions favour restoring the net, high tide strains lines.
            urgency = 1 + ((100 - mind["stores"]) / 100 if task == "net" else tide / 100)
        candidates.append(job)
        weights.append(urgency * need)
    if not candidates:
        return

    rng = Random(f"crew-team:1:{life['seed']}:{k}")
    action, lead, task, name, message = rng.choices(candidates, weights)[0]
    need = mind[task]
    chance = .25 + .004 * need + .003 * (min(energy) - 48) + .1 * bool(actions[lead])
    if rng.random() >= chance:
        return

    # Retain any already-paid lead cost. Replace the idle resident's recovery
    # with actual work measured from opening energy, as for ferry outings.
    costs = [rng.randint(7, 12), rng.randint(7, 12)]
    costs[lead] = (energy[lead] - mind[_ROLES[lead]]["energy"] if actions[lead]
                   else COST[action] + rng.randint(-3, 1))
    if any(cost <= 0 or e - cost < 15 for e, cost in zip(energy, costs)):
        return
    gain = min(need, rng.randint(13, 29) if actions[lead] else rng.randint(34, 60))
    seed = rng.randrange(1, 2**32)
    pair = [dict(kind=role, action=name, at=k, until=k + 4, seed=seed, lead=i == lead,
                 cost=costs[i], need=need, gain=gain) for i, role in enumerate(_ROLES)]
    for i, role in enumerate(_ROLES):
        mind[role]["energy"] = energy[i] - costs[i]
    mind[task] -= gain
    # A single scalar survives volume rollover and blocks duplicate settlements.
    mind["teamNext"] = k + 4 * rng.randint(4, 8)
    return pair, "人物 · " + message
