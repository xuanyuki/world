"""Daily satellite islands. Only the supplied state is mutated."""
from random import Random


# East: 128 habitat plots against the main island's 32. West: 12.
CAP = (40, 42, 26, 20, 7, 5)
FIELDS = ('k pine broadleaf marsh dune reef flat exposed fish households homes '
          'damaged food crop catch eaten trade waste coins wood logged repaired '
          'built boats stalls hazard').split()


def initial(seed):
    rng = Random(f'harbor:1:{seed}:start')
    homes = rng.randint(10, 13)
    return dict(cover=[rng.randint(n * 6 // 10, n * 9 // 10) for n in CAP],
                fish=72, households=homes - 1, homes=homes, damaged=0,
                food=45 * (homes - 1), coins=70, wood=18, stress=0, last=None)


def _habitats(s, rng, season, moisture, temp, tide, hazard):
    cover = s['cover']
    wet = moisture / 100
    warm = min(1, max(0, (temp + 5) / 20))
    spring = (1, .9, .65, .2)[season]
    # Local seed banks recolonise even completely denuded plots.
    suitability = (.55 + .35 * wet - .25 * (temp > 28),
                   .26 + .45 * wet + .26 * warm, .25 + .6 * wet + .13 * (tide > 50),
                   .64 + .18 * warm - .24 * (tide > 85),
                   .42 + .38 * wet - .28 * (tide > 75), .52 + .38 * (20 < tide < 85))
    for i, cap in enumerate(CAP):
        n = cover[i]
        target = cap * suitability[i]
        if hazard and rng.random() < (.22 if i < 2 else .4) * hazard:
            n -= rng.randint(1, max(1, cap * hazard // 18))
        rate = .045 if i < 2 else .12
        if n < target and rng.random() < rate * (target - n) * spring + .015:
            n += 1
        elif n > target and rng.random() < rate * (n - target) + .012:
            n -= 1
        cover[i] = min(cap, max(0, n))
    nursery = 32 + 2 * cover[2] + 3 * cover[5]
    s['fish'] = min(100, max(0, s['fish'] + round((nursery - s['fish']) * .12)
                              + rng.randint(-1, 2) - 2 * hazard))


def advance(state, k, frame, climate, seed, *, winter_reserve=False):
    """Settle one observed opening. A retry returns a copy, gaps stay empty."""
    s = state
    if type(k) is not int or k < 0 or k % 4:
        raise ValueError('expected an island date opening')
    if s['last'] is not None:
        if k == s['last'][0]:
            return s['last'].copy()
        if k < s['last'][0]:
            raise ValueError('cannot settle an older date')
    rng = Random(f'harbor:1:{seed}:{k}')
    season = k // 360 % 4
    weather, tide, soil = frame[8], frame[9], frame[11]
    temp, wind, rain, gust, hail, snow = (14, 25, 16, 3)[season], 4, 0, 6, 0, 0
    if climate is not None:
        _, temp, _, wind, _, rain, gust, hail, _, snow = climate[:10]
    severe = weather in (26, 28, 30, 31, 32, 33, 34) or gust >= 25 or rain >= 40
    hazard = 2 if severe else int(weather in (11, 13, 14, 20, 25) or gust >= 17 or rain >= 15 or hail > 0)
    closed = hazard or wind >= 10 or gust >= 13 or rain >= 5 or weather in (10, 12, 19, 21, 27, 29)
    moisture = min(100, 25 + soil * .65 + min(20, rain * 4))
    _habitats(s, rng, season, moisture, temp, tide, hazard)
    cover = s['cover']
    if hazard and rng.random() < .16 * hazard + .14 * (tide > 80) - .005 * cover[3]:
        s['damaged'] = min(s['homes'], s['damaged'] + rng.randint(1, hazard))

    # Each working household supplies one daily ration of demand.
    h = s['households']
    labor = max(min(4, h), h - s['stress'] // 5)
    fertility = .7 + .3 * cover[1] / CAP[1]
    yield_rate = (1.18, 1.28, 1.65, .35 if winter_reserve else .25)[season] * fertility * rng.uniform(.8, 1.2)
    if temp < 0 or temp > 34 or moisture < 40 or snow >= 2:
        yield_rate *= .55
    crop = round(min(labor, 20) * yield_rate * (1 - .45 * hazard))
    boats = 0 if closed else min(6, max(1, labor // 3), s['fish'] // 10, 2 + tide // 18)
    catch = min(max(0, s['fish'] - 15), round(boats * rng.uniform(.7, 1.6)))
    s['fish'] -= catch
    food = s['food'] + crop + catch
    stalls = 0 if closed else min(8, labor // 2, rng.randint(2, 8))
    # Retain winter provisions. Imports cost twice the export price.
    trade = min(stalls, max(0, food - 62 * h), 400 - s['coins'])
    if food < 12 * h:
        trade = -min(2 * stalls, s['coins'] // 2, 12 * h - food)
    s['coins'] += trade if trade >= 0 else 2 * trade
    food -= trade
    eaten = min(food, h)
    food -= eaten
    # Selective cutting above a reserve. Emergency repairs can use driftwood.
    logged = repaired = built = 0
    if not hazard:
        if s['wood'] < 30 and rng.random() < .13:
            i = max((0, 1), key=lambda j: cover[j] / CAP[j])
            if cover[i] > CAP[i] // 2:
                cover[i] -= 1
                logged = 1
                s['wood'] += 3
        if s['damaged']:
            if s['wood'] < 4 and tide < 50:
                s['wood'] += 1
            if s['wood'] >= 4 and rng.random() < .45:
                repaired = 1
                s['wood'] -= 4
                s['damaged'] -= 1
        elif (h == s['homes'] < 24 and food >= 45 * h and s['coins'] >= 65
              and s['wood'] >= 16 and sum(cover[:2]) >= 48 and rng.random() < .035):
            built = 1
            s['homes'] += 1
            s['coins'] -= 45
            s['wood'] -= 12

    # Vacant damaged buildings can be dismantled for salvage.
    if not hazard and not repaired and s['damaged'] and s['homes'] > h + 1 and rng.random() < .2:
        s['damaged'] -= 1
        s['homes'] -= 1
        s['wood'] = min(32, s['wood'] + 2)
        built = -1

    capacity = 75 * s['homes'] - 30 * s['damaged']
    waste = max(food - capacity, int(food > 0 and rng.random() < food / 2300))
    s['food'] = food - waste

    usable = s['homes'] - s['damaged']
    s['stress'] = min(12, s['stress'] + 2) if eaten < h or h > usable else max(0, s['stress'] - 1)
    if h > 2 and (s['stress'] >= 8 or rng.random() < (.018 if s['food'] < 10 * h else .003)):
        s['households'] -= 1
        s['stress'] //= 2
    elif stalls and h < usable and s['food'] >= 30 * (h + 1) and not s['stress'] and rng.random() < .028:
        s['households'] += 1
    exposed = round((100 - tide) * CAP[5] / 100)
    row = [k, *cover, exposed, s['fish'], s['households'], s['homes'], s['damaged'],
           s['food'], crop, catch, eaten, trade, waste, s['coins'], s['wood'], logged,
           repaired, built, boats, stalls, hazard]
    s['last'] = row.copy()
    return row
