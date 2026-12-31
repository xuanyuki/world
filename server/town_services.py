"""East Bay services v1. Pure daily transitions, no harbor balance transfers."""
from random import Random

FIELDS = ('k care market store new seen waiting earned spent balance action sorted stored').split()
# signed facility levels: negative means damaged. action = 10 * site + operation
_NAMES = ('诊所', '鱼市棚', '粮仓附楼')
_COST = (48, 22, 32)
_REPAIR = (6, 5, 7)


def encode(state):
    return [state[key] for key in FIELDS]


def decode(record):
    """Expand a display row. Save the full state separately for continuation."""
    if len(record) != len(FIELDS):
        raise ValueError('invalid services row')
    return dict(zip(FIELDS, record))


def advance(previous, row, seed):
    """Settle a sampled opening once. None means no observation."""
    if row is None:
        return previous, []
    if len(row) != 26 or type(row[0]) is not int or row[0] < 0 or row[0] % 4:
        raise ValueError('expected 26 harbor fields at an island opening')
    k = row[0]
    if previous is not None:
        if k < previous['k']:
            raise ValueError('out-of-order harbor day')
        if k == previous['k']:
            return previous, []
        sites = [previous['care'], previous['market'], previous['store']]
        pressure = previous['pressure'][:]
        cooldown = [max(0, d - 1) for d in previous['cooldown']]
        waiting, balance = previous['waiting'], previous['balance']
    else:
        sites, pressure, cooldown = [1, 0, 0], [0]*3, [0]*3
        waiting = balance = 0
    rng = Random(f'town-services:1:{seed}:{k}')
    h, homes, damaged, food, crop, catch, eaten, trade, waste, coins, wood = row[9:20]
    boats, stalls, hazard = row[23:26]
    season = k // 360 % 4
    winter = season == 3
    poor = food < 12*h or eaten < h-1
    displaced = max(0, h - homes + damaged)
    # Four independent groups of households can request care. Queue is visits,
    # not unique patients. A relief shift handles yesterday's excess demand.
    rate = min(.92, .013*h + .08*winter + .11*hazard + .1*poor + .06*displaced)
    new = sum(rng.random() < rate for _ in range(4))
    action = spent = 0
    notes = []
    if hazard and previous is not None:
        # One recorded damage incident per opening. Dunes shelter the waterfront.
        risk = (.004, .016 if row[4] >= 10 else .026, .008)
        for i in (1, 2, 0):
            if sites[i] > 0 and rng.random() < risk[i]*hazard**3:
                name = '医院' if sites[i] == 2 else _NAMES[i]
                sites[i] *= -1
                action = 10*(i+1)+3
                notes.append(name + '受灾，' + ('转入临时诊室' if i == 0 else '暂停使用'))
                break
    capacity = 1 if sites[0] < 0 else 2*sites[0]
    seen = min(waiting + new, capacity + waiting)
    waiting += new - seen
    # Work credits are additional voluntary off-shift hours. Emergency labor
    # is available for repairs and dismantling when normal public works cannot be supported.
    healthy = not poor and coins >= 20 and wood >= 6 and not displaced
    if hazard:
        earned = 0
    elif healthy:
        earned = 1 + int(h >= 12 and not winter) + int(trade > 0 and coins >= 80)
    else:
        earned = int(min(sites) < 0 or (balance < 2 and (sites[0] == 2 or any(sites[1:]))))
    earned = min(96 - balance, earned)
    balance += earned
    # Signed accumulated evidence with slow decay in the neutral band.
    high = (h >= 16 and (new >= 2 or waiting or (h >= 19 and new)),
            catch >= 3 and boats >= 2 and stalls >= 3,
            food >= 55*homes and (crop >= h or waste > 0))
    low = (h <= 12 or (not new and not seen),
           not catch or not stalls,
           food < 30*homes)
    for i, value in enumerate(pressure):
        if high[i]:
            value += 3
        elif low[i]:
            value -= 2
        else:
            value += (value < 0) - (value > 0)
        pressure[i] = max(-50, min(50, value))
    if not hazard:
        for i, level in enumerate(sites):
            if level < 0:
                if balance >= _REPAIR[i] and rng.random() < (.45 if winter else .72):
                    spent = _REPAIR[i]
                    sites[i] = -level
                    action = 10*(i+1)+4
                    notes.append(('医院' if level == -2 else _NAMES[i]) + '修缮完毕')
                break
        else:
            for i, level in enumerate(sites):
                if cooldown[i]:
                    continue
                expanded = level > int(i == 0)
                if expanded and pressure[i] <= -36 and balance >= 2 and rng.random() < .17:
                    spent = 2
                    sites[i] -= 1
                    action = 10*(i+1)+2
                    notes.append(('就诊负担减轻，医院恢复为诊所', '鱼市清淡，撤去鱼市棚',
                                  '存粮回落，撤去粮仓附楼')[i])
                elif (not expanded and pressure[i] >= 30 and balance >= _COST[i]
                      and healthy and not damaged and not row[21] and not row[22]
                      and food >= 25*h and coins >= 40 and wood >= 10
                      and (i != 0 or h >= 16) and high[i]
                      and rng.random() < (.05 if winter else .2)):
                    spent = _COST[i]
                    sites[i] += 1
                    action = 10*(i+1)+1
                    notes.append(('接诊需求持续增加，诊所扩为医院', '渔获交易活跃，搭起鱼市棚',
                                  '存粮接近仓容，增设粮仓附楼')[i])
                else:
                    continue
                pressure[i], cooldown[i] = 0, (120, 75, 90)[i]
                break
    # Non-medical work starts on completion day. These are subsets, not yields.
    sorted_fish = min(catch, stalls, 5) if sites[1] > 0 else 0
    stored = min(75, max(0, food - 45*homes)) if sites[2] > 0 else 0
    return dict(k=k, care=sites[0], market=sites[1], store=sites[2], new=new,
                seen=seen, waiting=waiting, earned=earned, spent=spent,
                balance=balance-spent, action=action, sorted=sorted_fish, stored=stored,
                pressure=pressure, cooldown=cooldown), notes
