"""Daily, replayable inter-island visits. No shared RNG or population writes."""
from random import Random

LIGHT, EAST, REEF = range(3)
KEEPER, FISHER, LOCAL = range(3)
MARKET, FAMILY, CLINIC, SUPPLY, POOLS, GREET = range(6)
PLACES = ('灯塔岛', '东湾镇', '西礁')
PEOPLE = ('守塔人', '渔民', '东湾镇民')
PURPOSES = ('赶集', '探亲', '就诊', '采购补给', '观察潮池', '走访故友')
STORE_POINTS = 6
CARGO = {MARKET: 1, SUPPLY: 2}


def transferable(row, stores):
    """Whole rations the island can receive after reserving 12 days for the town."""
    return max(0, min(row[12] - 12 * row[9], (100 - stores) // STORE_POINTS))


def _safe(row, frame, climate):
    # harbor_world may use fallback weather. Never sail on fallback readings.
    if (row[25] or row[23] <= 0 or not frame or len(frame) < 10
            or not climate or len(climate) < 10 or climate[0] != row[0]):
        return False
    wind, rain, gust, hail = (climate[3], climate[5], climate[6], climate[7])
    return (frame[8] in (0, 1, 5, 6, 7, 8) and 16 <= frame[9] <= 85
            and hail == 0 and all(type(x) in (int, float) and 0 <= x < limit
                                  for x, limit in ((wind, 8), (gust, 10.8), (rain, 1.5))))


def _available(k, people, decision):
    free = []
    for i, role in enumerate(('keeper', 'fisher')):
        if any(p['kind'] == role and p['at'] < k + 4 and p['until'] > k for p in people):
            continue
        # Action, reason and starting energy are interleaved in island_mind.
        if decision is not None and (decision[0] != k or decision[1+i]
                                     or decision[3+i] in (0, 1, 2) or decision[5+i] < 48):
            continue
        free.append(i)
    return free


def _note(visit, care=1):
    _, _, dst, person, purpose, token = visit
    host = (PEOPLE[token & 1] + '到码头相迎', '镇民到码头相迎', '随船船工接应上岸')[dst]
    reason = '送补给' if dst == LIGHT and purpose == SUPPLY else PURPOSES[purpose]
    destination = PLACES[dst] + (('医院' if care == 2 else '诊所') if purpose == CLINIC else '')
    return f'往来 · {PEOPLE[person]}乘船到{destination}{reason}，{host}，当日返航'


def advance(previous, row, frame, climate, seed, *, people=(), decision=None,
            festival=None, storm=False, closed=False, hour=None, clinic_open=False,
            stores=None):
    """Return (new life substate, six-integer visit or None, note or None)."""
    if len(row) != 26 or type(row[0]) is not int or row[0] < 0 or row[0] % 4:
        raise ValueError('expected a 26-column harbor opening')
    k = row[0]
    state = dict(previous or {})
    if k < state.get('last', -1):
        raise ValueError('cannot settle an older date')
    if k == state.get('last'):
        cached = state.get('visit')
        if cached:
            state['visit'] = cached.copy()
            return state, cached.copy(), _note(cached, state.get('care', 1))
        return state, None, None
    state = {'last': k, 'next': state.get('next', 0)}
    quiet = state, None, None
    if (k < state['next'] or storm or closed or not _safe(row, frame, climate)
            or hour is not None and not 6 <= hour <= 18 - 4/60):
        return quiet

    season, tide, haul = k // 360 % 4, frame[9], row[14]
    calm = frame[8] in (0, 1, 5, 6) and climate[5] == 0
    probability = (.085, .105, .095, .05)[season]
    probability *= (1 if calm else .45) * (.7 + .3 * min(tide / 45, 1))
    probability *= 1 + .06 * min(haul, 6)
    rng = Random(f'island-exchange:1:{seed}:{k}')
    if rng.random() >= probability * (2.5 if festival else 1):
        return quiet

    free = _available(k, tuple(people), decision)
    reef = calm and tide <= 50 and row[7] >= 2 and climate[6] < 8
    routes = []
    if row[9] > 0:
        # Older volumes allowed either errand regardless of the two accounts.
        capacity = CARGO[SUPPLY] if stores is None else transferable(row, stores)
        social = [(FAMILY, 4)] + ([(GREET, 12)] if festival else [])
        if free:
            deliver = haul >= 3 and capacity >= CARGO[SUPPLY]
            routes.append((LOCAL, LIGHT, social + ([(SUPPLY, 3)] if deliver else [])))
        for who in free:
            errands = social.copy()
            if row[24] > 0 and capacity >= CARGO[MARKET]:
                errands.append((MARKET, 2 + min(haul, 6)))
                if capacity >= CARGO[SUPPLY]:
                    errands.append((SUPPLY, 6 if season == 3 else 3))
            if clinic_open:
                errands.append((CLINIC, 1))
            routes.append((who, EAST, errands))
    if reef:
        for who in free + ([LOCAL] if row[9] > 0 else []):
            routes.append((who, REEF, [(POOLS, 1)]))
    if not routes:
        return quiet
    person, dst, choices = rng.choice(routes)
    purposes, weights = zip(*choices)
    purpose = rng.choices(purposes, weights)[0]
    token = rng.randrange(1, 32768) * 2 + (rng.choice(free) if dst == LIGHT else rng.randrange(2))
    visit = [k, EAST if person == LOCAL else LIGHT, dst, person, purpose, token]
    state.update(visit=visit.copy(), next=k + 4 * rng.randint(4, 8))
    if purpose == CLINIC and clinic_open == 2:
        state['care'] = 2
    return state, visit, _note(visit, clinic_open)


def phase(visit, tick):
    """Half-open timeline shared by live playback and seek, with no carry-over."""
    if not visit or not visit[0] <= tick < visit[0] + 4:
        return None
    return ('outbound', 'welcome', 'visit', 'return')[int(tick - visit[0])]
