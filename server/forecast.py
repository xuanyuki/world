"""Short-range ensemble for the island's simulated weather."""
import random
from collections import Counter

if __package__:
    from .climate import SNOW, advance_weather, calendar_fluxes, clamp, soil_delta, solar_delta, temperature_at
    from .nature import eclipse_window, moon_phase
    from .sim_clock import hour_at
else:
    from climate import SNOW, advance_weather, calendar_fluxes, clamp, soil_delta, solar_delta, temperature_at
    from nature import eclipse_window, moon_phase
    from sim_clock import hour_at


def daily_outlook(a, epoch, k, fluxes, members):
    """Forecast complete four-minute dates, including days that straddle two air masses."""
    first=(k//30+1)*30
    end=first+90
    tomorrow=(k//4+1)*4
    # A bulletin must still have seven full days just before the next issue.
    dates=range(tomorrow, ((first-1)//4+8)*4, 4)
    hours={t:(epoch/3600+8+t/60)%24 for t in range(k,end)}
    heat={t:solar_delta(h,1) for t,h in hours.items()}
    seeds=random.Random(f"island-outlook:{a['seed']}:{a['entropy']}:{k}")
    start={name:a[name] for name in ('weather','moisture','calendarFrom','stormsFrom') if name in a}
    start.update(climate=a['climate'].copy(), snow=a.get('snow',0))
    buckets={d:dict(weather=Counter(), low=[], high=[], wet=0, windy=0, snowy=0) for d in dates}
    window=dict(low=[],high=[],wet=0,windy=0,snowy=0)

    def step(state, t, stop):
        c=state['climate']
        delta=heat[t]
        amp=c.get("solarAmp",0)
        temps=[c["t"]+amp*(heat[i]-delta) for i in range(t,stop)]
        mid=(hours[t]+(stop-t-1)/120)%24
        segment=dict(state,climate=dict(c,t=temperature_at(c,hours[t],mid)))
        ds=fluxes(segment,mid)[0]
        initial=state["snow"]
        water=[round(clamp(initial+ds*i,0,30),5) for i in range(stop-t+1)]
        state["snow"]=water[-1]
        for i in range(0,stop-t,5):
            dt=min(5,stop-t-i)
            segment["climate"]["t"]=temps[i]
            segment["moisture"]=state['moisture']
            state['moisture']=clamp(state['moisture']+dt*soil_delta(segment),12,98)
        return temps, water, [state["weather"]]*(stop-t), [c["rate"]>0]*(stop-t), [c["gust"]>=13.9]*(stop-t)

    def count(bucket,left,right):
        bucket["low"].append(min(temp[left:right]))
        bucket["high"].append(max(temp[left:right]))
        bucket["wet"]+=any(wet[left:right])
        bucket["windy"]+=any(wind[left:right])
        bucket["snowy"]+=round(snow[right]-snow[left],5)>=.1

    def summary(bucket):
        tail=round((members-1)*.1)
        return dict(precip=round(100*bucket["wet"]/members),gale=round(100*bucket["windy"]/members),
                    snow=round(100*bucket["snowy"]/members),
                    low=round(float(sorted(bucket["low"])[tail]),1),
                    high=round(float(sorted(bucket["high"])[-1-tail]),1))

    prefix=step(start,k,first)
    for _ in range(members):
        state=start.copy()
        rng=random.Random(seeds.getrandbits(64))
        temp,snow,weather,wet,wind=(x.copy() for x in prefix)
        for t in range(first,end,30):
            advance_weather(state,rng,t,hours[t])
            values=step(state,t,t+30)
            temp.extend(values[0])
            snow.extend(values[1][1:])
            weather.extend(values[2])
            wet.extend(values[3])
            wind.extend(values[4])
        count(window,first-k,end-k)
        for d,b in buckets.items():
            left=d-k
            count(b,left,left+4)
            b["weather"].update(weather[left:left+4])
    days=[dict(k=d,weather=b["weather"].most_common(1)[0][0],**summary(b)) for d,b in buckets.items()]
    return dict(at=k,fromTick=first,until=end,members=members,days=days,**summary(window))


def seven_dates(a, epoch, k, fluxes, members):
    """Draw seven successive air masses per path, starting at tomorrow's opening."""
    return _daily_dates(a, epoch, k, fluxes, members, first_only=False)


def tomorrow(a, epoch, k, fluxes, *, members=512):
    """Return the bulletin's first complete island date, if available."""
    if a.get("dailyWeatherFrom") is not None and k >= a["dailyWeatherFrom"]:
        return _daily_dates(a, epoch, k, fluxes, members, first_only=True)
    if a.get("calendarFrom") is not None and k >= a["calendarFrom"]:
        return daily_outlook(a, epoch, k, fluxes, members)["days"][0]
    return None


def _daily_dates(a, epoch, k, fluxes, members, *, first_only):
    if __package__:
        from .daily_weather_core import advance_daily_weather
    else:
        from daily_weather_core import advance_daily_weather
    first=(k//4+1)*4
    end=first+(4 if first_only else 28)
    clock=a.get('clockFrom')
    hours={i:hour_at(epoch,i,clock) for i in range(k,end)}
    heat={t:solar_delta(hour,1) for t,hour in hours.items()}
    start={name:a[name] for name in ('weather','moisture','dailyWeatherFrom','calendarFrom','stormsFrom','clockFrom') if name in a}
    start.update(climate=a['climate'].copy(), snow=a.get('snow',0))
    seeds=random.Random(f"island-daily-outlook:{a['seed']}:{a['entropy']}:{k}")
    days=range(first,end,4)
    buckets={d:dict(weather=(Counter(),Counter()),low=[],high=[],wet=0,windy=0,snowy=0) for d in days}
    span=dict(low=[],high=[],wet=0,windy=0,snowy=0)

    def finish(state,t,stop):
        c=state["climate"]
        temp=c["t"]
        amp=c.get("solarAmp",0)
        initial=state["snow"]
        if clock is not None and t >= clock:
            temp=temperature_at(c,(c['k']%4)*6,hours[t])
            observation=dict(state,climate=c.copy())
            # A dry, bare date cannot add snow. Avoid evaluating all four
            # exposures for each ensemble member in that common case.
            ds=0
            if initial or state['weather'] in SNOW or state['weather']==16:
                ds=calendar_fluxes(state,fluxes,t%4)[0]
        else:
            mid=(hours[t]+(stop-t-1)/120)%24
            observation=dict(state,climate=dict(c,t=temperature_at(c,hours[t],mid)))
            ds=fluxes(observation,mid)[0]
        state["snow"]=round(clamp(initial+ds*(stop-t),0,30),5)
        low=high=temp
        for i in range(t,stop):
            current=temp+amp*(heat[i]-heat[t])
            low=min(low,current)
            high=max(high,current)
            # Only later dates consume the final soil moisture.
            if first_only and t == first:
                continue
            observation["climate"]["t"]=current
            observation["moisture"]=state["moisture"]
            if i:
                state["moisture"]=clamp(state["moisture"]+soil_delta(observation),12,98)
        return low,high,c["rate"]>0,c["gust"]>=13.9,round(state["snow"]-initial,5)>=.1

    def count(bucket,lo,hi,rain,wind,snow):
        bucket["low"].append(lo)
        bucket["high"].append(hi)
        bucket["wet"]+=rain
        bucket["windy"]+=wind
        bucket["snowy"]+=snow

    def summary(b):
        tail=round((members-1)*.1)
        return dict(precip=round(100*b["wet"]/members),gale=round(100*b["windy"]/members),
                    snow=round(100*b["snowy"]/members),
                    low=round(float(sorted(b["low"])[tail]),1),
                    high=round(float(sorted(b["high"])[-1-tail]),1))

    def draw(state, rng, d):
        advance_daily_weather(state,rng,d,hours[d])
        lo,hi,rain,wind,snow=finish(state,d,d+4)
        bucket=buckets[d]
        count(bucket,lo,hi,rain,wind,snow)
        bucket["weather"][rain][state["weather"]]+=1
        return lo,hi,rain,wind

    finish(start,k,first)
    for _ in range(members):
        state=start.copy()
        rng=random.Random(seeds.getrandbits(64))
        # Every member has its own RNG, so later dates cannot affect the next draw.
        if first_only:
            draw(state,rng,first)
            continue
        minima,maxima=[],[]
        wet=windy=False
        for d in days:
            lo,hi,rain,wind=draw(state,rng,d)
            minima.append(lo)
            maxima.append(hi)
            wet|=rain
            windy|=wind
        count(span,min(minima),max(maxima),wet,windy,round(state["snow"]-start["snow"],5)>=.1)
    # Rain splits across many labels. Choose the majority group before its
    # most frequent condition so a dry outlier cannot mask a rainy forecast.
    forecast=[dict(k=d,weather=b["weather"][2*b["wet"]>=members].most_common(1)[0][0],
                   **summary(b)) for d,b in buckets.items()]
    if first_only:
        return forecast[0]
    return dict(at=k,fromTick=first,until=end,members=members,days=forecast,**summary(span))


def outlook(a, epoch, k, fluxes, *, members=512):
    """Forecast seven island dates, or the original three half-hours in earlier records.

    Precipitation and gusts count once per path. Snow is the net change over
    the whole forecast window. Low and high are P10 of path minima and P90
    of path maxima. The endpoint is exclusive, as in the other island records.
    """
    if a.get("dailyWeatherFrom") is not None and k >= a["dailyWeatherFrom"]:
        return seven_dates(a,epoch,k,fluxes,members)
    if a.get("calendarFrom") is not None and k >= a["calendarFrom"]:
        return daily_outlook(a,epoch,k,fluxes,members)
    first = (k // 30 + 1) * 30
    end = first + 90
    offset = epoch / 3600 + 8
    times = [(tick, (offset + tick / 60) % 24) for tick in range(first, end, 30)]
    seeds = random.Random(f"island-outlook:{a['seed']}:{a['entropy']}:{k}")

    def advance_stocks(state, hour, ticks):
        ds = fluxes(state, hour)[0]
        state['snow'] = round(clamp(state['snow'] + ds * ticks, 0, 30), 5)
        # Soil uptake depends on current moisture. Five-minute substeps keep
        # the feedback without drawing or simulating individual island frames.
        for elapsed in range(0, ticks, 5):
            dt = min(5, ticks - elapsed)
            state['moisture'] = clamp(state['moisture'] + dt * soil_delta(state), 12, 98)

    start = dict(weather=a['weather'], climate=a['climate'].copy(),
                 moisture=a['moisture'], snow=a.get('snow', 0))
    if 'stormsFrom' in a:
        start['stormsFrom'] = a['stormsFrom']
    advance_stocks(start, (offset + k / 60) % 24, first - k)
    wet = windy = snowy = 0
    lows, highs = [], []
    for _ in range(members):
        rng = random.Random(seeds.getrandbits(64))
        state = start.copy()
        rain = gale = False
        temperatures = []
        for tick, hour in times:
            advance_weather(state, rng, tick, hour)
            climate = state['climate']
            rain |= climate['rate'] > 0
            gale |= climate['gust'] >= 13.9
            temperatures.append(climate['t'])
            advance_stocks(state, hour, 30)
        wet += rain
        windy += gale
        snowy += round(state['snow'] - start['snow'], 5) >= .1
        lows.append(min(temperatures))
        highs.append(max(temperatures))

    tail = round((members - 1) * .1)
    return dict(at=k, fromTick=first, until=end, members=members,
                precip=round(100 * wet / members), gale=round(100 * windy / members),
                snow=round(100 * snowy / members),
                low=float(sorted(lows)[tail]), high=float(sorted(highs)[-1 - tail]))




def extra_sky(a, rng, k, hour, old, shows):
    """Add a visible display without drawing from nature's random sequence."""
    state = a.setdefault("optics", {"last": k - 180})
    if state.get("tick") == k:
        return [], []
    state["tick"] = k
    active = state.get("active")
    if active:
        if k < active["until"]:
            if 2 * k == active["at"] + active["until"]:
                return [], ["天象 · " + active["title"]]
            return [], []
        del state["active"]

    # One draw per weather segment. The midpoint is a sampled frame, and
    # the entire display fits before the next weather reading or day file.
    if k % 30 or a.get("shows") or (shows and shows[-1]["until"] > k):
        return [], []
    weather = a["weather"]
    if weather not in (0, 1, 5, 15):
        return [], []
    day = 6.25 <= hour < 17.5
    night = hour >= 19 or hour < 4.5
    if not (day or night):
        return [], []
    # Nature already tried this tick. Reserve any later start in the segment
    # without drawing from either generator or scheduling a future event.
    calendar_from = a.get("calendarFrom")
    if calendar_from is None or k < calendar_from:
        calendar_from = None
        if weather in (0, 1) and any(moon_phase(a["seed"], k + d) == (.5 if night else 0)
                                     for d in (15, 20)):
            return [], []
    elif weather in (0, 1):
        slot = eclipse_window(a, k, hour)
        if slot and slot[1] > k:
            return [], []

    c = a["climate"]
    after_rain = (old and old["k"] == k - 30 and old["rate"] > 0 and old["t"] >= 2.2
                  and not old["flake"])
    bow = day and ((weather == 15 and c["rate"] > 0) or (weather != 15 and after_rain))
    if weather == 15 and not bow:
        return [], []
    quiet = k - max(a.get("nature_sky", -180), state["last"])
    if quiet < (60 if bow else 120):
        return [], []

    phase = moon_phase(a["seed"], k + 10, calendar_from)
    halo = day or .28 <= phase <= .72
    if bow:
        chance = .88 if hour < 9.5 or hour >= 14.5 else .46
    elif halo:
        # Thin high cloud is favoured. The island's surface air can be warm.
        if weather == 0 and c["cloud"] < .05:
            return [], []
        chance = .25 if weather == 1 else .16
    else:
        chance = .29 if weather == 5 else .37
    # Quiet spells make the next suitable window likelier, never certain.
    if rng.random() >= min(.89, chance * (1 + max(0, quiet - 180) / 210)):
        return [], []

    duration = 20
    if bow:
        double = rng.random() < .24
        event = dict(kind="rainbow", type="double" if double else "single",
                     title=("太阳雨中" if weather == 15 else "雨后") + ("双虹" if double else "彩虹"))
    elif halo:
        event = dict(kind="halo", type="sun" if day else "moon", title="日晕" if day else "月晕")
    else:
        kind, title = rng.choices((("shooting", "流星"), ("meteor", "流星雨"),
                                   ("comet", "彗星"), ("aurora", "极光")),
                                  weights=(6, 4, 3, 5 if c["t"] < 7 else 2))[0]
        event = dict(kind=kind, title=title)
        duration = 1 if kind == "shooting" else rng.choice((20, 30))
    event.update(at=k, until=k + duration, optics=True, seed=rng.getrandbits(32),
                 strength=round(rng.uniform(.72, 1), 3))
    state.update(last=k, active=event)
    return [event], ["天象 · 流星"] if duration == 1 else []
