"""Small online contextual bandits for two island residents. No external model."""
import math

from islanders import _FAIR, _LIGHT, _trip


NAMES = ('rest', 'inspect', 'look', 'lamp', 'sweep', 'fish', 'net', 'moor')
COST = (0, 19, 11, 16, 22, 21, 14, 12)


def _limit(x):
    return min(100, max(0, x))


def _resident():
    return dict(energy=90, last=0, repeat=0, memory={})


def _new():
    return dict(keeper=_resident(), fisher=_resident(), tower=25, watch=25,
                road=0, snow=0, net=22, rope=16, stores=55)


def _choose(person, context, choices, rng):
    """Learn utility per situation, with a neutral prior and continuing exploration."""
    # Key space is finite. Counts track actual visits, estimates favor recent outcomes.
    history = person['memory'].setdefault(str(context), {})
    options, weights = [], []
    for action, need, reason, load in choices:
        if action and person['energy'] < COST[action] + 5:
            continue
        count, estimate = history.get(str(action), (0, 500))
        value = need + 1.65 * (estimate / 1000 - .5)
        if action and person['last'] == action:
            value -= .45 * person['repeat']
        options.append((action, reason, load, count, estimate))
        weights.append(math.exp(value / .65))
    pick = rng.choices(options, weights=weights, k=1)[0]
    return history, pick


def pier_safe(weather, wind, rate):
    """Local pier work requires better conditions than a sheltered walk."""
    return wind < 8 and rate < .35 and weather != 4


def _learn(person, history, action, count, estimate, reward):
    # Two virtual prior observations. After 18 trials use a rolling update.
    estimate += round((1000 * reward - estimate) / min(20, count + 3))
    history[str(action)] = [min(2**31 - 1, count + 1), estimate]
    person['repeat'] = min(4, person['repeat'] + 1) if action == person['last'] else 1
    person['last'] = action


def settle_rest(person, pending, rested):
    """An accepted errand replaces the entire proposed rest, including its reward."""
    if not rested:
        person.update(last=-1, repeat=0)
        return
    history, count, estimate, energy = pending
    recovered = min(30, max(0, person["energy"] - energy))
    _learn(person, history, 0, count, estimate, recovered / 30)


def _resolve(m, who, context, choices, rng, catch_chance, exposed, rests):
    person = m[who]
    energy = person['energy']
    haul = None  # Zero is a recorded fishing trip that returned empty-handed.
    history, (action, reason, load, count, estimate) = _choose(person, context, choices, rng)
    if not action:
        recovered = min(100-energy, rng.randint(18, 30))
        person['energy'] += recovered
        reward = recovered / 30
    else:
        spent = COST[action] + rng.randint(-3, 3) + 2 * exposed
        person['energy'] -= spent
        if action == 5:
            # A catch replenishes private provisions, never the island's seed bank.
            haul = rng.randint(24, 53) if rng.random() < catch_chance else 0
            gain = min(100 - m['stores'], haul)
            m['stores'] += gain
            m['net'] = _limit(m['net'] + rng.randint(6, 14))
            reward = min(1, gain / 35)
        else:
            task = {1:'tower', 2:'watch', 3:'tower', 4:'road', 6:'net', 7:'rope'}[action]
            improvement = min(m[task], rng.randint(24, 55) - 6 * exposed)
            m[task] -= improvement
            reward = min(1, improvement / 40)
        reward = max(0, reward - .12 * spent / 25)
    if not action and rests is not None:
        rests[who] = history, count, estimate, energy
    else:
        _learn(person, history, action, count, estimate, reward)
    return (action, reason, energy, load, count), haul


def decide_people(a, rng, k, hour, tide, *, record_catch=False, rests=None):
    """Choose one action per person at an observed date opening and settle it once."""
    if k % 4:
        raise ValueError('Island decisions require an opening sample')
    if 'mind' not in a:
        a['mind'] = _new()
    m = a['mind']
    weather, c = a.get('weather'), a.get('climate') or {}
    wind, gust, rate = (c.get(name) for name in ('wind', 'gust', 'rate'))
    safe = (weather in _FAIR + _LIGHT and not c.get('hail') and not c.get('storm')
            and all(type(x) in (float, int) and 0 <= x < limit
                    for x, limit in ((wind, 10), (gust, 10.8), (rate, 2.5))))
    calm = safe and weather in _FAIR and wind < 8 and rate == 0
    day = 6 <= hour < 18
    clear_night = not day and calm and weather in (0, 1)
    peak = day and (hour < 10 or hour >= 15)
    snow = a.get('snow', 0)
    stress = 2 if c.get('storm') or (gust or 0) >= 15 else int((gust or 0) >= 8)
    m['tower'] = _limit(m['tower'] + rng.randint(2, 6) + 5 * stress)
    m['watch'] = _limit(m['watch'] + rng.randint(4, 10) + 3 * stress)
    m['rope'] = _limit(m['rope'] + rng.randint(0, 3) + 6 * stress + 2 * (tide >= 75))
    m['net'] = _limit(m['net'] + rng.randint(0, 2) + stress)
    m['stores'] = _limit(m['stores'] - rng.randint(2, 6))
    # Sweeping clears only the footpath. Snowfall can cover it again.
    m['road'] = min(100, round(snow * 180),
                    _limit(m['road'] + round((snow - m['snow']) * 180)))
    m['snow'] = snow

    def rest(who, load):
        stamina = m[who]['energy']
        reason = 0 if not safe else 1 if not day else 2 if stamina < 48 else 3
        return (0, 1.75 - .028 * stamina + (1.25 if not day else 0) + .55 * (not calm),
                reason, load)

    keeper = [rest('keeper', m['tower'])]
    fisher = [rest('fisher', m['net'])]
    if day and safe:
        keeper.append((2, -.55 + .017*m['watch'] - .7*(not calm), 4 if calm else 5, m['watch']))
        if calm:
            keeper.append((1, -.25 + .021*m['tower'], 6 if m['tower'] >= 50 else 7, m['tower']))
        if snow >= .12 and m['road'] >= 12 and wind < 8 and rate < 1:
            keeper.append((4, -.1 + .023*m['road'], 8, m['road']))
        if calm:
            hunger = 100 - m['stores']
            fisher.append((5, -.8 + .016*hunger + .35*peak + tide*.005 - .006*m['net'],
                           9 if peak else 10 if tide >= 60 else 11, hunger))
        if calm or pier_safe(weather, wind, rate):
            if m['net'] >= 10:
                fisher.append((6, -.95 + .025*m['net'] - .55*(not calm), 12, m['net']))
            if m['rope'] >= 16:
                fisher.append((7, -1.25 + .026*m['rope'] - .5*(not calm),
                               13 if tide >= 75 else 14, m['rope']))
    elif clear_night:
        keeper.append((3, -1.3 + .017*m['tower'] - .85*(hour >= 22 or hour < 5), 15, m['tower']))

    # Separate blocked, dark, clear-night, exposed and calm decisions.
    sky = 0 if not safe else 1 if clear_night else 2 if not day else 3 if not calm else 4
    catch = min(.94, .26 + .0045*tide + .21*peak + .13*(1 - m['net']/100))
    left, _ = _resolve(m, 'keeper', sky*2 + (snow >= .12), keeper, rng, catch, not calm, rests)
    stock_before = m['stores']
    right, haul = _resolve(m, 'fisher', sky*4 + 2*peak + (tide >= 60), fisher, rng, catch, not calm, rests)
    trips = [_trip(who, NAMES[choice[0]], k, rng)
             for who, choice in (('keeper', left), ('fisher', right)) if choice[0]]
    if record_catch and haul is not None:
        # The fisher's outing is last. The raw catch can exceed the space left.
        trips[-1].update(haul=haul, stockBefore=stock_before, stockAfter=m['stores'])
    # Interleaved role columns: action, reason, starting energy, relevant need, prior trials.
    return trips, [k, *(n for pair in zip(left, right) for n in pair)]
