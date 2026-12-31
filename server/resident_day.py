"""Settle the two residents' final assignments once, after all reservations."""
from random import Random

import island_exchange as ferry
from island_mind import settle_rest
from islanders import _FAIR


ROLES = ("keeper", "fisher")
WORK = {1: "tower", 2: "watch", 3: "tower", 4: "road", 5: "stores", 6: "net", 7: "rope"}
PAIRED = {"pairSnow": "road", "pairNet": "net", "pairRope": "rope"}


def _indoors(rng, i, decision, hour, c, holiday, food):
    reason, energy = decision[3+i], decision[5+i]
    if hour < 5.5 or hour >= 22:
        return "sleep"
    if reason == 0 and (c["storm"] or c["hail"] or c["gust"] >= 10.8 or c["rate"] >= 2.5):
        return "shelter"
    if energy < 30 or reason == 2 and rng.random() < .75:
        return "nap"
    if food and (6 <= hour < 8 or 11.5 <= hour < 13 or 17 <= hour < 19.5) and rng.random() < .6:
        return "meal"
    if holiday and rng.random() < .33:
        return "tea"
    return rng.choice(("tea", "tea", "nap", *(("mend" if i else "read",) * 4)))


def _visit(life, person, purpose, town_row):
    """Travel and reception costs were charged when the seats were assigned."""
    mind = life["mind"]
    if purpose in ferry.CARGO:
        town, portions = life["harbor"], ferry.CARGO[purpose]
        if (town["food"] != town_row[12] or town["last"] != town_row
                or portions > ferry.transferable(town_row, mind["stores"])):
            raise ValueError("Inconsistent food reserves for a ferry transfer")
        # This is an internal transfer. External sales and coins are unchanged.
        town["food"] -= portions
        town_row[12] = town["last"][12] = town["food"]
        field, account = "stores", mind
        amount = portions * ferry.STORE_POINTS
    elif purpose == ferry.POOLS:
        field, account, amount = "watch", mind, -8
    else:
        # A clinic appointment or a visit with family eases fatigue.
        field, account = "energy", person
        amount = {ferry.CLINIC: 12, ferry.FAMILY: 4, ferry.GREET: 3}[purpose]
    before = account[field]
    account[field] = max(0, min(100, before + amount))
    return [field, before, account[field]]


def settle(life, decision, outings, visit, meal, rests, hour, holiday, *, town_row):
    """One compact row per date. Each role has [task, energy, *change].

    A change is [account, before, after]. Individual work is already paid.
    Only the lead owns a shared result. Next-day protections settle separately.
    """
    k = decision[0]
    m, c = life["mind"], life["climate"]
    rng = Random(f"resident-day:1:{life['seed']}:{k}")
    workers = {p["kind"]: p for p in outings if p["at"] == k}
    duties = [None, None]
    changes = [[], []]
    for i, role in enumerate(ROLES):
        p = workers.get(role)
        if p:
            action = duties[i] = p["action"]
            code = decision[i+1]
            if p.get("lead"):
                key = PAIRED[action]
                before = decision[i+7] if code else p["need"]
                changes[i] = [key, before, m[key]]
            elif code == 5:
                changes[i] = ["stores", p["stockBefore"], p["stockAfter"]]
            elif code:
                key = WORK[code]
                changes[i] = [key, decision[i+7], m[key]]
        elif visit and (visit[3] == i or visit[2] == ferry.LIGHT and visit[5] & 1 == i):
            duties[i] = "visit" if visit[3] == i else "host"
            changes[i] = _visit(life, m[role], visit[4], town_row)
        elif meal and meal[1] == i:
            duties[i] = "fishMeal"

    # Leisure is part of recovery. A conversation is one shared appointment,
    # and two people sharing a stove cannot cook separate dishes at once.
    if (not any(duties) and not visit and decision[3:5] == [3, 3] and 6 <= hour <= 18 - 4/60
            and life["weather"] in _FAIR and not c["storm"] and not c["hail"] and not c["rate"]
            and c["wind"] < 7 and c["gust"] < 9):
        if (-8 <= c["t"] <= 34 and m["snow"] < 3 and min(decision[5:7]) >= 55
                and rng.random() < (.72 if holiday else .42)):
            duties = ["greet", "greet"]
        elif 1 <= c["t"] < 33 and m["snow"] < 1 and rng.random() < .6:
            duties[rng.randrange(2)] = "porch"
    for i, task in enumerate(duties):
        if task is None:
            duties[i] = _indoors(rng, i, decision, hour, c, holiday, m["stores"])
    if "hut" not in life["builds"] and all(t in ("meal", "fishMeal") for t in duties):
        duties[duties.index("meal") if meal else rng.randrange(2)] = "tea"

    row = [k]
    for i, (role, task) in enumerate(zip(ROLES, duties)):
        person = m[role]
        if role in rests:
            restful = role not in workers and task not in ("visit", "host")
            if restful:
                # One daily ration has already been taken. A hot meal can
                # improve recovery, but can never consume that ration twice.
                bonus = {"fishMeal": 4, "meal": 2, "nap": 2, "sleep": 3, "tea": 1}.get(task, 0)
                person["energy"] = min(100, person["energy"] + bonus)
                if task in ("read", "mend", "greet") and not (task == "greet" and i):
                    key = "net" if task == "mend" else "watch"
                    before = m[key]
                    m[key] = max(0, before - (3 if task == "greet" else 2))
                    changes[i] = [key, before, m[key]]
            settle_rest(person, rests[role], restful)
        row.append([task, person["energy"], *changes[i]])
    return row
