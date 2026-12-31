"""Choose a dish for a regular meal, without spending the daily ration twice."""
from random import Random


def settle(life, k, hour, decision, outings, visit):
    """Keep one recent catch and use it once, at a later observed mealtime."""
    mind = life['mind']
    today = [p for p in outings if p['at'] == k]
    for trip in today:
        if (trip['kind'] == 'fisher' and trip['action'] == 'fish'
                and trip.get('haul', 0) > 0 and trip['stockAfter'] > trip['stockBefore']):
            mind['freshFishAt'] = k
            return
    caught = mind.get('freshFishAt')
    if caught is None:
        return
    if k - caught > 16 or mind['stores'] <= 0:
        del mind['freshFishAt']
        return
    if (k <= caught or visit or not (6 <= hour < 8 or 11.5 <= hour < 13 or 17 <= hour < 19.5)
            or decision[0] != k or life.get('climate', {}).get('storm')):
        return
    # Waiting out a storm, sleeping and paid work all take precedence.
    busy = {p['kind'] for p in today}
    free = [i for i, role in enumerate(('keeper', 'fisher'))
            if role not in busy and not decision[1+i]
            and decision[3+i] in (1, 3) and decision[5+i] >= 48]
    if not free:
        return
    rng = Random(f"fish-soup:1:{life['seed']}:{caught}:{k}")
    if rng.random() >= .48:
        return
    del mind['freshFishAt']
    return [k, rng.choice(free), caught]
