"""Resource-limited island ecology. A tick spans ten simulated minutes."""

SEED_CAPACITY = 72
_LIMITS = {
    # Capacity, crowded threshold, range to clear within capacity, unit.
    "trees": (48, 46, 4, 9, "棵树"),
    "bloom": (44, 42, 6, 11, "朵花"),
    "seeds": (SEED_CAPACITY, 69, 7, 15, "粒种子"),
    "gulls": (8, 8, 2, 4, "只海鸥"),
}


def _thin(a, rng, k, tide, key, notes):
    state, c = a["ecology"], a["climate"]
    capacity, _, lo, hi, unit = _LIMITS[key]
    overflow = a[key] - capacity
    if overflow > 0:
        cause = {
            "trees": "林地超载，疏去", "bloom": "花丛太密，疏去",
            "seeds": "种子存量过多，淘汰失活的", "gulls": "栖地不足，飞离海湾的有",
        }[key]
    elif key == "trees":
        cause = "阵风折断" if c["gust"] >= 15 else "林木过密，间伐"
    elif key == "bloom":
        cause = ("霜冻损伤" if c["t"] < 1 else "雨水打落" if c["rate"] > 0
                 else "花丛过密，疏去")
    elif key == "seeds":
        cause = ("涨潮带走" if tide >= 75 else "种子受潮，清除" if a["moisture"] > 68
                 else "种子库拥挤，淘汰")
    else:
        cause = "潮水漫过礁石，飞走了" if tide >= 67 else "栖地拥挤，迁出"
    cut = max(0, overflow) + rng.randint(lo, hi)
    a[key] -= cut
    notes.append(f"{cause} {cut} {unit}")
    state["crowding"][key] = 0
    state["last"][key] = k


def _manage_capacity(a, rng, k, tide, notes):
    state = a["ecology"]
    if k - state.get("tick", -10) != 10:
        state["crowding"] = {}
    streaks = state.setdefault("crowding", {})
    for key, (capacity, near, *_rest) in _LIMITS.items():
        streaks[key] = streaks.get(key, 0)+1 if a[key] >= near else 0
        elapsed = k - state["last"].get(key, -120)
        if a[key] > capacity or (streaks[key] >= 4 and elapsed >= 120):
            _thin(a, rng, k, tide, key, notes)


def _structures(a, rng, k, tide, gale, surge):
    c, w, built = a["climate"], a["weather"], a["builds"]
    closed = a["ecology"]["closed"]
    quiet = c["wind"] < 8 and c["rate"] < 1.5 and w not in (3, 23, 24, 29)
    # Competing opportunities: at most one construction, departure or loss
    # per observation. The timestamp of an intact structure never changes.
    options = []
    if "vesselsFrom" in a and k >= a["vesselsFrom"]:
        # Retire a previously resident sailboat. Subsequent traffic is transient.
        if "boat" in built:
            del built["boat"]
            return "小帆船驶离海湾"
    elif "boat" in built:
        if gale or surge:
            options.append(("boat", .81, "帆船收帆，驶往避风港"))
        elif tide < 28 and k - built["boat"] >= 60:
            options.append(("boat", .19, "潮水退去，帆船离开浅湾"))
    elif quiet and tide >= 45:
        options.append(("boat", .105, "一艘帆船乘潮驶入海湾"))
    if "flag" in built:
        if gale:
            options.append(("flag", .46, "阵风扯落了塔顶的风旗"))
        elif c["wind"] >= 7 and k - built["flag"] > 800:
            options.append(("flag", .065, "风旗边角磨破，守塔人将它取下"))
    elif quiet and c["wind"] >= 1:
        options.append(("flag", .085, "塔顶升起一面新风旗"))
    if "buoy" in built:
        if surge:
            options.append(("buoy", .55, "大浪冲断锚绳，浮标漂离近海"))
        elif tide > 70 and k - built["buoy"] >= 860:
            options.append(("buoy", .05, "涨潮时收回了锚绳磨损的浮标"))
    elif quiet and 25 < tide < 78:
        options.append(("buoy", .077, "近海抛锚，浮标露出水面"))
    if "hut" in built:
        if c["gust"] >= 28 or w == 30:
            options.append(("hut", .45, "强风掀开屋顶，山坡上的木屋被拆除"))
        elif k - built["hut"] >= 1500 and a["moisture"] >= 75:
            options.append(("hut", .024, "木梁受潮腐朽，山坡上的木屋被拆除"))
    elif quiet and a["trees"] >= 12 and a["moisture"] < 84:
        options.append(("hut", .045, "取用 2 棵树的木材，山坡上的木屋落成"))
    rng.shuffle(options)
    for name, chance, note in options:
        if k < closed.get(name, 0) or rng.random() >= chance:
            continue
        if name in built:
            del built[name]
            closed[name] = k + (180 if name == "hut" else 60)
        else:
            built[name] = k
            if name == "hut":
                a["trees"] -= 2
        return note


def advance_ecology(a, rng, k, tide):
    """Mutate living stocks and structures, returning notes for this tick only."""
    notes = []
    state = a.setdefault("ecology", {"closed": {}, "last": {}})
    if state.get("tick") == k:
        return notes
    _manage_capacity(a, rng, k, tide, notes)
    state["tick"] = k
    c, w = a["climate"], a["weather"]
    t, wind, rain = c["t"], c["wind"], c["rate"]
    wet, trees, bloom, birds, seeds = (a[key] for key in ("moisture", "trees", "bloom", "gulls", "seeds"))
    season = (k // 360) % 4
    gale = c["gust"] >= 20.8 or w in (26, 30, 32, 34)
    surge = tide >= 78 and (wind >= 9 or gale)
    hail = w == 14
    frost = t < 1
    dry = wet < 26 and t >= 12
    flooded = wet > 88 or rain >= 14
    gentle = not (gale or hail or flooded or dry or frost)

    # Collect possible observations, then publish only the highest priority
    # eligible one. Independent stock changes continue during journal cooldown.
    sightings = []

    def observe(key, message, pause=95):
        if k - state["last"].get(key, -pause) >= pause:
            sightings.append((key, message))

    # Storms and winter thinning leave a living core of three trees.
    damage = 0
    if trees > 3:
        if gale and rng.random() < .59:
            damage = rng.randint(2, 5)
            reason = "强风吹倒"
        elif (hail or surge) and rng.random() < .41:
            damage = rng.randint(1, 3)
            reason = "冰雹打坏" if hail else "海水倒灌，浸坏"
        elif (dry or flooded) and rng.random() < .26:
            damage = rng.randint(1, 2)
            reason = "干旱枯死" if dry else "积水淹死"
        elif rng.random() < (.045 + .17 * (trees/48)**2 + (.19 if frost else 0))*min(1,(trees-3)/7):
            damage = 1
            reason = "霜冻损伤" if frost else "林间自然枯死"
    if damage:
        damage = min(trees-3, damage)
        trees -= damage
        if damage >= 2 or frost and trees % 6 == 0:
            observe("loss", f"{reason} {damage} 棵树，林中还剩 {trees} 棵", 65)
    elif gentle and 4 <= t <= 32 and trees < 48 and seeds >= 2:
        growth = (.83, .66, .33, .11)[season] * min(1, wet/47) * (1 - (trees/48)**2)
        if rng.random() < growth:
            new = min(48-trees, seeds//2, 1 + int(rain > 0 and rng.random() < .52))
            trees += new
            seeds -= 2*new
            if new > 1 or trees % 6 == 0:
                observe("growth", f"{new} 棵幼树扎根，林木增至 {trees} 棵", 90)

    # The meadow competes for light under a dense canopy. Ripening flowers
    # replenish the seed bank, but wind, salt water and humidity take a toll.
    light = 1 - max(0, trees-25)/75
    target = round((37, 44, 15, 2)[season] * light * min(1, wet/43))
    if frost or dry or flooded:
        target //= 4
    if (gale or hail or surge) and bloom:
        lost = min(bloom, rng.randint(3, 11))
        bloom -= lost
        if lost >= 3:
            cause = "冰雹" if hail else "海浪" if surge else "强风"
            observe("petals", f"{cause}打落了 {lost} 朵花", 70)
    elif bloom > target and rng.random() < .73:
        lost = min(bloom-target, rng.randint(1, 4))
        bloom -= lost
        if t > 2 and not flooded and season in (1, 2):
            seeds += lost
        if not bloom or bloom < 6 <= bloom+lost:
            observe("fade", f"花期渐过，草坡上还开着 {bloom} 朵花", 180)
    elif gentle and bloom < target and seeds and rng.random() < .68:
        flowers = min(target-bloom, rng.randint(1, 4))
        bloom += flowers
        seeds -= 1
        if bloom == flowers or bloom % 10 < flowers:
            observe("bloom", f"草坡又开了 {flowers} 朵花，现有 {bloom} 朵", 100)

    if surge or gale or rain >= 14:
        lost = min(seeds, rng.randint(2, 8))
        seeds -= lost
        if lost >= 4:
            observe("seedloss", f"风浪卷走 {lost} 粒种子，余下 {seeds} 粒", 90)
    elif seeds and rng.random() < seeds/95 + (.23 if wet > 80 else 0):
        seeds = max(0, seeds-rng.randint(1, 3))
    if not gale and rain < 6:
        fruit = (.27, .46, .72, .09)[season] * min(1, trees/16)
        if rng.random() < fruit:
            seeds += rng.randint(1, 3)
        if rng.random() < (.12 + birds*.027 + .12*(tide >= 72)):
            drift = rng.randint(1, 3)
            seeds += drift
            if seeds <= 5:
                source = "涨潮带来" if tide >= 72 else "海鸥衔来" if birds else "海风吹来"
                observe("drift", f"{source} {drift} 粒种子", 145)

    # Sea birds forage on exposed rocks and shelter in bad weather. A calm
    # shoreline can attract a new flock even after every bird has departed.
    flock = 0 if gale or hail or rain >= 10 else 2 + int(trees >= 12) + 3*(tide < 42) + (season == 1)
    if not gale and wind >= 9:
        flock = max(0, flock-2)
    if birds > flock and rng.random() < (.91 if not flock else .49):
        birds -= min(birds-flock, rng.randint(2, 4) if not flock else rng.randint(1, 2))
        if not birds:
            observe("shelter", "海鸥全部飞离海湾避风", 90)
    elif birds < flock and rng.random() < .52:
        birds += min(flock-birds, rng.randint(1, 2))
        if not a["gulls"] or birds >= 6 > a["gulls"]:
            observe("return", f"{birds} 只海鸥回到海湾觅食", 125)
    elif 0 < birds < 8 and flock and rng.random() < .09:
        birds += rng.choice((-1, 1))

    a.update(trees=trees, bloom=bloom, gulls=birds, seeds=seeds)
    if seeds > SEED_CAPACITY:
        _thin(a, rng, k, tide, "seeds", notes)
    change = _structures(a, rng, k, tide, gale, surge)
    if change:
        notes.append(change)
    elif sightings and not notes:
        key, message = sightings[0]
        state["last"][key] = k
        notes.append(message)
    return notes
