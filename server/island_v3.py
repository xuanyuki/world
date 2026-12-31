"""Island simulation in four ticks per calendar date. Persistence and sampling live in runtime.py."""
import copy
import math
import random

from climate import WEATHER, SNOW, calendar_fluxes, clamp, soil_delta, temperature_at
from nature import _SYNODIC_TICKS, advance_nature, moon_anchor
from sim_clock import elapsed_at, first_tick, hour_at, volume_tick
from daily_weather_core import advance_daily_weather
from weather_log import weather_highlight
from island_mind import decide_people
from daily_sky import advance_daily_sky, daily_sky_notes, observed_sky
from almanac import marks as calendar_marks, festival as calendar_festival
from granivores import advance_feeders
from forecast import outlook, tomorrow
from ecology import advance_ecology
from passage import advance_passage
import harbor_world
import town_services
import island_exchange
import crew_team
import island_kitchen
import preparations
import resident_day

SEASONS = ("春", "夏", "秋", "冬")
# Historical packet coordinates stay at k / 6 on both clocks.
SPEED = 6
STEP = 60 // SPEED
DAY = 1440 * SPEED
SEASON = 360
INITIAL_WEATHER_WEIGHTS = (42, 25, 23, 10, 0)
FLAKES = ('','小雪粒','飘雪','鹅毛大雪','冰针','雪霰','风卷雪')
WINDS = (.3,1.6,3.4,5.5,8,10.8,13.9,17.2,20.8,24.5,28.5,32.7,37,41.5,46.2,51,56.1)
VISIT_TICKS = {
    'dolphin': (1, 3), 'whale': (2, 4), 'turtle': (3, 6), 'otter': (3, 6),
    'butterfly': (3, 7), 'egret': (4, 8), 'firefly': (5, 10),
    'crab': (5, 10), 'seal': (6, 12),
}


def visible_visit(item, cutover, clock_from=None):
    """Keep nature's original population cooldown separate from time in view."""
    if item['at'] < cutover:
        return item.copy()
    low, high = VISIT_TICKS[item['kind']]
    ticks = low + item['seed'] % (high - low + 1)
    if clock_from is not None and item['at'] >= clock_from:
        quarter = item['at'] % 4
        if item['kind'] in ('dolphin', 'butterfly', 'egret'):
            ticks = min(ticks, 3 - quarter)
        elif item['kind'] == 'firefly':
            ticks = min(ticks, (1 - quarter) % 4)
        else:
            ticks = min(ticks, 4 - quarter)
    return dict(item, brief=True, until=min(item['until'], item['at'] + ticks))


def wind_grade(wind):
    return sum(wind >= start for start in WINDS)


def weather_note(a):
    c = a['climate']
    parts = [WEATHER[a['weather']]]
    if c['flake']:
        parts.append(FLAKES[c['flake']])
    if c['hail']:
        parts.append(f"雹径 {c['hail']} mm")
    if c['gust'] >= 10.8:
        parts.append(f"阵风 {wind_grade(c['gust'])} 级")
    return ' · '.join(parts)


def snow_fluxes(a, hour):
    """Constant rates for one weather segment, in island minutes."""
    c, code = a['climate'], a['weather']
    t, rate = c['t'], c['rate']
    sun = max(0, math.sin((hour - 6) * math.pi / 12)) * (1 - .8 * clamp(c.get('cloud', 0), 0, 1))
    solid = 1 if code in SNOW else clamp((2.2 - t) / 3.6, 0, .75) if code == 16 else 0
    rain = rate * (1 - solid)
    # Convert mm of water equivalent to cm of snow. Loose flakes pack less
    # densely than ice grains or wind-blown snow.
    fluff = (1, .87, 1, 1.22, .81, .66, .73)[c['flake']]
    snowfall = rate * solid * fluff * clamp(.88 - .06 * t, .35, 1.45) / 60
    warm = max(0, t + 1.6 * sun)
    settling = min(a.get('snow', 0) * .0007, .003)
    melt = .009 * warm + .002 * rain * clamp(warm, 0, 1)
    ds = snowfall - settling - melt
    if not a.get('snow'):
        ds = max(0, ds)

    # Freeze only water retained by branches or new freezing rain. Reserve
    # at most the water on hand, even if all 30 minutes are observed.
    freeze = a.get('branchWater', 0) * clamp(-t / 2, 0, 1) / 30
    glaze = rain * .006 if code == 17 else 0
    di = freeze + glaze - .004 * warm - .0002
    if not a.get('ice'):
        di = max(0, di)
    water = (rain * .003 if code != 17 else 0) - freeze
    return round(ds, 5), round(di, 5), water, melt


def initial_life():
    rng = random.SystemRandom()
    return dict(seed=rng.randrange(1, 2**32), entropy=rng.getrandbits(64), builds={},
                trees=rng.randint(3,8), moisture=rng.uniform(42,80), bloom=rng.randint(2,15),
                gulls=rng.randint(1,5), weather=rng.choices(range(5),weights=INITIAL_WEATHER_WEIGHTS)[0],
                seeds=0, previous=None, link=None,
                tideA=rng.uniform(-math.pi,math.pi), tideB=rng.uniform(-math.pi,math.pi),
                vesselsFrom=0, stormsFrom=0, calendarFrom=0, dailyWeatherFrom=0,
                peopleFrom=0, mindFrom=0, harborFrom=0, servicesFrom=0)


def moment(k):
    return k // SPEED if k % SPEED == 0 else k / SPEED


class World:
    def __init__(self, epoch, day, seed=None, *, crew_from=0, catch_from=0, clock_from=None):
        self.epoch, self.day = epoch, day
        self.clock_from = clock_from
        self.volume_start = volume_tick(day, clock_from)
        self.life = copy.deepcopy(seed) if seed is not None else initial_life()
        if clock_from is not None:
            self.tide_phase = [clock_from * math.tau / 745 + self.life['tideA'],
                               clock_from * math.tau / 360 + self.life['tideB']]
        self.calendar_from = self.life.get("calendarFrom", math.inf)
        self.daily_from = self.life.get("dailyWeatherFrom", math.inf)
        self.people_from = self.life.get("peopleFrom", math.inf)
        self.people = []
        self.mind_from = self.life.get("mindFrom", math.inf)
        self.crew_from = crew_from
        # One v3 boundary for catches, home routines and forecast precautions.
        self.catch_from = catch_from
        self.meals, self.routines, self.prep_results = [], [], []
        pending = (self.life.get("mind") or {}).get("prepared")
        self.carried_prep = (dict(forTick=pending[0], action=pending[1])
                             if pending and pending[0] == self.volume_start else None)
        self.rests = None
        self.decisions = []
        self.harbor_from = self.life.get('harborFrom', math.inf)
        self.harbor = []
        self.services_from = self.life.get('servicesFrom', math.inf)
        self.services, self.visits = [], []
        self.anchor = moon_anchor(self.life["seed"], self.calendar_from) if math.isfinite(self.calendar_from) else None
        self.events, self.frames, self.last = [], [], None
        self.rows, self.cpu_total, self.cpu_count = 0, 0., 0
        self.max_mem, self.min_disk, self.peak = None, math.inf, 0.
        self.last_sec = None
        self.tick = self.volume_start - 1
        self.current = None
        self.original_builds = None
        self.build_history = []
        self.climate = []
        self.forecast_source = self.forecast = None
        carried = (visible_visit(item, self.life.get('snowFrom', 0), clock_from) for item in self.life.get('animals', ()))
        self.animals = [item for item in carried if item['until'] > self.volume_start]
        self.animals.extend(item.copy() for item in self.life.get("feeders", ()) if item["until"] > self.volume_start)
        prior_ship = self.life.get('passage')
        self.vessels = [prior_ship.copy()] if prior_ship and prior_ship['until'] > self.volume_start else []
        self.shows = [item.copy() for item in self.life.get('shows',[]) if item['until']>self.volume_start]

    def calendar_clock(self, k):
        return self.clock_from is not None and k >= self.clock_from

    def tide_at(self, k):
        if not self.calendar_clock(k):
            return round(50 + 39 * math.sin(k * math.tau / 745 + self.life['tideA']) +
                         7 * math.sin(k * math.tau / 360 + self.life['tideB']))
        # Anchor both semidiurnal constituents on the last historical phases.
        # The lunar tide slips by two cycles per synodic month relative to the sun.
        a, b = self.tide_phase
        d = k - self.clock_from
        return round(50 + 39 * math.sin(a + d * math.pi * (1 - 4 / _SYNODIC_TICKS)) +
                     7 * math.sin(b + d * math.pi))

    def temperature(self, k, hour):
        c = self.life['climate']
        start = (c['k'] % 4) * 6 if self.calendar_clock(k) else hour - (k-c['k'])/60
        return temperature_at(c, start, hour)

    def resident_schedule(self, k, hour, tide):
        # Preserve one dated decision and one settlement. The work period
        # is independent of the weather and wildlife random streams.
        if self.calendar_clock(k):
            rng = random.Random(f"resident-hours:1:{self.life['seed']}:{k}")
            hour = rng.choices((7, 9, 12, 15, 17, 20, 22), (16, 20, 18, 19, 14, 10, 3))[0]
            tide = self.tide_at(k + hour / 6)
        return hour, tide

    def snow_step(self, k, hour, start):
        a, c = self.life, self.life['climate']
        snow, ice = a.get('snow', 0), a.get('ice', 0)
        if start:
            instant = self.temperature(k, hour)
            if self.calendar_clock(k):
                self.fluxes = calendar_fluxes(a, snow_fluxes, k % 4)
            elif 'solarAmp' in c:
                span = 4 if k >= self.daily_from else 30
                mid = hour + (span-1-k%span)/120
                temp = temperature_at(c, hour - (k-c["k"])/60, mid)
                self.fluxes = snow_fluxes(dict(a,climate=dict(c,t=temp)), mid%24)
            else:
                self.fluxes = snow_fluxes(a, hour)
            ds, di, _, _ = self.fluxes
            row = [k, instant, c['rh'], c['wind'], c['pressure'], c['rate'],
                   c['gust'], c['hail'], c['flake'], snow]
            if snow or ice or ds or di or 'solarAmp' in c:
                row.extend([ds, ice, di])
            if 'solarAmp' in c:
                row.append(c['solarAmp'])
            self.climate.append(row)
        for key, amount, threshold, onset, end in (
                ('snowCovered', snow, .5, '岛上覆雪', '积雪融尽'),
                ('icicles', ice, .3, '枝头结出冰柱', '冰柱消融')):
            if key not in a:
                a[key] = amount >= threshold
            elif not a[key] and amount >= threshold:
                a[key] = True
                self.events.append([moment(k), onset])
            elif a[key] and amount == 0:
                a[key] = False
                self.events.append([moment(k), end])

        # life carries the next observed minute's starting stocks. Derive
        # them from the immutable published segment to avoid rounding drift.
        row = self.climate[-1]
        count = k + 1 - row[0]
        ds, di, water, melt = self.fluxes
        a['snow'] = round(clamp(row[9] + count * ds, 0, 30), 5)
        a['ice'] = round(clamp(row[11] + count * di, 0, 1), 5) if len(row) > 10 else 0
        retained = a.get('branchWater', 0)
        if self.temperature(k, hour) >= 0:
            retained *= .975
        a['branchWater'] = round(clamp(retained + water + min(snow, melt) * .55, 0, 1), 6)

    def environment(self, k, key, tide):
        a = self.life
        calendar = self.calendar_clock(k)
        hour = hour_at(self.epoch, k, self.clock_from)
        old = a.get('climate')
        changed = not old or k // 4 != old['k'] // 4
        if changed:
            prev = a['weather']
            draw = dict(a, clockFrom=self.clock_from) if calendar else a
            advance_daily_weather(draw, random.Random(key ^ k ^ 0x434C494D415445), k, hour)
            a['weather'], a['climate'] = draw['weather'], draw['climate']
            c = a['climate']
            # Use the carried observation across midnight and restarts. Changing
            # flakes, gusts or intensity alone should not repeat a warning.
            category = weather_highlight(a['weather'], c)
            if k and category and (not old or category != weather_highlight(prev, old)):
                if category == 'wind':
                    note = f"海面阵风升至 {wind_grade(c['gust'])} 级"
                    if wind_grade(c['wind']) >= 8:
                        note += f" · 持续风力 {wind_grade(c['wind'])} 级"
                else:
                    note = '岛上天气转为' + weather_note(a)
                self.events.append([moment(k), note])
        cutover = a.get('snowFrom', 0)
        if changed or k == cutover or not self.forecast_source:
            # The dashboard and the residents must use the same opening
            # observation, even after soil and snow advance later this tick.
            source = {field:a[field] for field in
                ('seed','entropy','climate','weather','moisture','snow') if field in a}
            if k >= a.get('stormsFrom', math.inf):
                source['stormsFrom'] = a['stormsFrom']
            source['calendarFrom'] = self.calendar_from
            source['dailyWeatherFrom'] = self.daily_from
            if calendar:
                source['clockFrom'] = self.clock_from
            self.forecast_source = k, source
            self.forecast = None
        self.snow_step(k, hour, changed or k == cutover or k != self.tick + 1 or not self.climate)
        if not k % 4:
            # An outing fits one island date. Missing opening samples stay empty.
            rng = random.Random(key ^ k ^ 0x50454F504C45)
            # snow_step has already prepared next minute's stocks.
            # Feed only this date's observed snow to the residents.
            view = dict(a, snow=self.climate[-1][9])
            work_hour, work_tide = self.resident_schedule(k, hour, tide)
            if calendar:
                view['climate'] = dict(a['climate'], t=self.temperature(k, work_hour))
            self.rests = {} if k >= max(self.catch_from, self.harbor_from, self.services_from) else None
            trips, decision = decide_people(view, rng, k, work_hour, work_tide,
                                            record_catch=k >= self.catch_from, rests=self.rests)
            a['mind'] = view['mind']
            self.people.extend(trips)
            self.decisions.append(decision)
            sky, notes = advance_daily_sky(a, random.Random(key ^ k ^ 0x534B59444159), k, hour, old,
                                            calendar=calendar)
            self.shows.extend(sky)
            self.events.extend([moment(k), note] for note in notes)
        elif calendar:
            event = observed_sky(a, k)
            if event:
                self.shows.append(event)
        peak = daily_sky_notes(a, k)
        self.events.extend([moment(k), note] for note in peak)
        active = a.get('optics',{}).get('active')
        if active and active['until'] <= k:
            del a['optics']['active']
        if k % 5 == 0:
            # Wildlife samples the current thermometer. Keep the immutable
            # daily opening for future solar interpolation and restoration.
            opening = a['climate']
            if calendar:
                a['climate'] = dict(opening, t=self.temperature(k, hour))
            try:
                animals, shows, notes = advance_nature(a, random.Random(key ^ k ^ 0x4E4154555245), k, hour, tide)
                self.animals.extend(visible_visit(item, cutover, self.clock_from) for item in animals)
                if k >= self.calendar_from:
                    feeders, feeding = advance_feeders(a, random.Random(key ^ k ^ 0x464545444552), k, hour,
                                                        calendar=calendar)
                    self.animals.extend(feeders)
                    notes.extend(feeding)
            finally:
                a['climate'] = opening
            self.shows.extend(shows)
            ferry = (a.get('exchange') or {}).get('visit')
            if ('vesselsFrom' in a and k >= a['vesselsFrom'] and 'boat' not in a['builds']
                    and not (ferry and ferry[0] <= k < ferry[0]+4)):
                vessel = advance_passage(a, random.Random(key ^ k ^ 0x50415353414745), k, hour, tide,
                                         calendar=calendar)
                if vessel:
                    self.vessels.append(vessel)
                    notes.append(vessel['title'])
            self.events.extend([moment(k), note] for note in notes)
        return bool(peak)

    def bulletin(self):
        if self.forecast_source and self.forecast is None:
            k, source = self.forecast_source
            self.forecast = outlook(source, self.epoch, k, snow_fluxes)
        return self.forecast

    def next_date(self, publish):
        # Reuse the live seven-date bulletin. On restoration draw only the
        # matching first date, only when someone can take a precaution.
        if publish or self.forecast is not None:
            return (self.bulletin().get("days") or [None])[0]
        k, source = self.forecast_source
        return tomorrow(source, self.epoch, k, snow_fluxes)

    def settle_harbor(self, k, publish=False):
        if self.harbor and k == self.harbor[-1][0]:
            return
        a = self.life
        if 'harbor' not in a:
            a['harbor'] = harbor_world.initial(a['seed'])
        town = a['harbor']
        prev = town['last']
        weather = self.climate[-1] if self.climate and self.climate[-1][0] == k else None
        hour, tide = self.resident_schedule(k, hour_at(self.epoch, k, self.clock_from), self.last[9])
        frame = self.last
        if weather and self.calendar_clock(k):
            frame, weather = frame.copy(), weather.copy()
            frame[9], weather[1] = tide, self.temperature(k, hour)
        row = harbor_world.advance(town, k, frame, weather, a['seed'],
                                   winter_reserve=k >= self.services_from)
        self.harbor.append(row)
        # Record changes in the settlement, not every harvest or market day.
        notes = []
        if prev is None:
            notes.append(f'东湾镇开始观测，{row[9]} 户人家、{row[10]} 间住房')
        else:
            if row[11] > prev[11]:
                notes.append(f'恶劣天气损坏了 {row[11]-prev[11]} 间住房')
            elif row[21]:
                notes.append(f'修复 {row[21]} 间住房')
            if row[22] > 0:
                notes.append(f'新屋落成，现有 {row[10]} 间住房')
            elif row[22] < 0:
                notes.append('拆除空置危房，回收木料')
            if row[9] != prev[9]:
                notes.append(f'有住户{"迁入" if row[9]>prev[9] else "迁出"}，现有 {row[9]} 户')
            if row[12] < 10*row[9] and prev[12] >= 10*prev[9]:
                notes.append('粮仓存粮已不足十日')
            if row[25] == 2 and prev[25] < 2:
                notes.append('受恶劣天气影响，渔船停航、集市休市')
            if row[3]+row[4] <= 15 < prev[3]+prev[4] and k-town.get('shoreNotice', -400) >= 300:
                self.events.append([moment(k), '生态 · 东湾湿地与沙丘的植被覆盖降至三分之一以下'])
                town['shoreNotice'] = k
        if k >= self.services_from:
            old = a.get('services')
            public, changes = town_services.advance(old, row, a['seed'])
            a['services'] = public
            if old is None:
                changes.insert(0, '东湾镇诊所开诊')
            if changes:
                self.events.append([moment(k), '小镇 · ' + '，'.join(changes)])
            decision = self.decisions[-1] if self.decisions and self.decisions[-1][0] == k else None
            holiday = calendar_festival(k // 4, self.anchor) if k >= self.calendar_from else None
            # Leave same-day places for local patients first. Yesterday's
            # waiting list is seen by the relief shift and uses no free seat.
            care = public['care']
            available = care if (not public['waiting'] and public['new'] < 2 * care) else 0
            exchange, visit, note = island_exchange.advance(
                a.get('exchange'), row, frame, weather, a['seed'], people=self.people[-2:],
                decision=decision, festival=holiday, storm=(a.get('climate') or {}).get('storm', 0),
                hour=hour, clinic_open=available,
                stores=a['mind']['stores'] if k >= self.catch_from and decision else None,
                closed=bool(self.vessels and self.vessels[-1]['until'] > k))
            a['exchange'] = exchange
            view = (dict(a, climate=dict(a['climate'], t=weather[1]))
                    if weather and self.calendar_clock(k) else a)
            if visit is not None:
                if visit[4] == island_exchange.CLINIC:
                    public['new'] += 1
                    public['seen'] += 1
                # The local schedule selected a free day for this resident.
                # Charge the outing to starting stamina instead of giving rest.
                if decision and 'mind' in a:
                    who = visit[3] if visit[1] == 0 else visit[5] & 1 if visit[2] == 0 else None
                    if who is not None:
                        resident = a['mind'][('keeper','fisher')[who]]
                        resident['energy'] = max(0, decision[5+who] - (9 if visit[1]==0 else 3))
                    if visit[4] == island_exchange.SUPPLY and k < self.catch_from:
                        a['mind']['stores'] = min(100, a['mind']['stores'] + 12)
                self.visits.append(visit)
                self.events.append([moment(k), note])
            elif decision and weather:
                # Preserve the opening decisions. Only today's final routes can
                # change, after both ferry passengers and greeters are known.
                today = [trip for trip in self.people[-2:] if trip['at'] == k]
                change = None
                if k >= self.crew_from:
                    change = crew_team.settle(view, decision, today, k, hour, tide, weather[9])
                if not change and k >= self.catch_from and k >= self.daily_from:
                    change = preparations.settle(view, k, hour, tide, decision, today,
                                                 lambda: self.next_date(publish))
                if change:
                    roster, note = change
                    self.people[len(self.people) - len(today):] = roster
                    self.events.append([moment(k), note])
            if k >= self.catch_from and decision:
                meal = island_kitchen.settle(view, k, hour, decision, self.people[-2:], visit)
                if meal:
                    self.meals.append(meal)
                self.routines.append(resident_day.settle(
                    view, decision, self.people[-2:], visit, meal, self.rests, hour, holiday,
                    town_row=row))
                self.rests = None
            # One compact row per observed date, including any visiting patient.
            self.services.append([k, public['care'], public['market'], public['store'],
                                  public['seen'], public['waiting'], public['balance'], public['new']])
        if notes:
            self.events.append([moment(k), '小镇 · ' + '，'.join(notes)])

    def advance(self, row, target, *, publish=False):
        m = int(row['minute'])
        if self.day != m // 1440:
            raise ValueError('Observation and replay volume do not match')
        opened = first_tick(m, self.clock_from)
        first = max(opened, self.tick + 1)
        end = min(target, first_tick(m + 1, self.clock_from) - 1)
        if end < first:
            return
        self.current = row
        cpu, mem, load = row['cpu_pct'], row['memory_mib'], row['load_1m']
        disk, link = row['free_disk_mib'], row['network_up']
        a = self.life
        resumed = a['previous'] is not None and m > a['previous'] + 1
        if a['previous'] != m:
            if resumed:
                self.events.append([moment(opened), f"采样间隔 {m - a['previous']} 分钟"])
            if link is not None and a['link'] is not None and link != a['link']:
                self.events.append([moment(opened), '网络已连接' if link else '网络断开'])
            if cpu is not None:
                self.cpu_total += cpu
                self.cpu_count += 1
                self.peak = max(cpu, self.peak)
            if mem is not None:
                self.max_mem = mem if self.max_mem is None else max(mem, self.max_mem)
            self.min_disk = min(disk, self.min_disk)
            self.last_sec = row['elapsed_s']
            self.rows += 1
            a.update(previous=m, link=link)
        key = (int(row['cpu_total']) << 32) ^ (int(row['cpu_idle']) << 5) ^ a['entropy']
        for k in range(first, end + 1):
            if k >= self.calendar_from and k%4 == 0:
                notes = calendar_marks(k, self.anchor)
                self.events.extend([moment(k),note] for note in notes)
            season = k // SEASON % 4
            tide = self.tide_at(k)
            if k % SEASON == 0:
                self.events.append([moment(k), f'第 {k // 1440 + 1} 轮 · 入{SEASONS[season]}'])
            peak = self.environment(k, key, tide)
            if not k:
                self.events.append([0, f"岛上有 {a['trees']} 棵树，{a['gulls']} 只海鸥，天气{WEATHER[a['weather']]}"])
            if k:
                soil_state = a
                if 'solarAmp' in a.get('climate',{}):
                    c = a['climate']
                    hour = hour_at(self.epoch, k, self.clock_from)
                    soil_state = dict(a,climate=dict(c,t=self.temperature(k, hour)))
                a['moisture'] = max(12, min(98, a['moisture'] + soil_delta(soil_state)))
                if k % 10 == 0:
                    before = a['builds'].copy()
                    notes = advance_ecology(a, random.Random(key ^ k ^ 0x45434F4C4F4759), k, tide)
                    self.events.extend([moment(k), note] for note in notes)
                    if before != a['builds']:
                        if self.original_builds is None:
                            self.original_builds = before
                        self.build_history.append([k, a['builds'].copy()])
            # Report a rare windfall on the way home, not when casting off.
            if k >= self.catch_from and k % 4 == 3:
                result = preparations.finish(a, k, self.climate[-1])
                if result:
                    self.prep_results.append(result)
                p = self.people[-1] if self.people else None
                if (p and p['at'] == k-3 and p.get('haul', 0) >= 50 and p['stockBefore'] <= 10):
                    self.events.append([moment(k), '人物 · 渔民满载而归，食物储备从'
                                        f" {p['stockBefore']}% 回升到 {p['stockAfter']}%"])
            # A calendar date is four ticks. Keep its opening sample even on a
            # quiet day, independently of the five-tick wildlife/event cadence.
            keep = self.calendar_clock(k) or k % 4 == 0 or k % 5 == 0 or peak or (resumed and k == first)
            if keep or k == end:
                self.last = [moment(k),cpu,mem,load,disk,link,a['trees'],a['gulls'],a['weather'],tide,
                             a['bloom'],round(a['moisture']),a['seeds']]
                if keep:
                    self.frames.append(self.last)
                if k % 4 == 0 and k >= self.harbor_from:
                    self.settle_harbor(k, publish and k // 4 == target // 4)
            self.tick = k

    def packet(self, status='running', episodes=()):
        frames = self.frames.copy()
        if not frames or self.last is not frames[-1]:
            frames.append(self.last)
        events = self.events.copy()
        stories = [e for e in episodes if e['at'] <= self.tick and e['until'] > self.volume_start]
        for e in stories:
            if e['at'] >= self.volume_start:
                events.append([moment(e['at']), e['title']])
        events.sort(key=lambda pair: pair[0])
        habitat = dict(seed=self.life['seed'],builds=self.life['builds'].copy())
        if self.build_history:
            habitat.update(builds=self.original_builds, history=self.build_history.copy())
        self.bulletin()
        return dict(start=round(self.epoch,3), last=round(self.epoch + max(self.last_sec, elapsed_at(self.tick, self.clock_from)),3),
                    **(dict(clockFrom=self.clock_from, tidePhase=self.tide_phase.copy())
                       if self.calendar_clock(self.tick) else {}),
                    day=self.day, speed=SPEED, dailyFrames=True, frames=frames, events=events, episodes=stories,
                    climate=self.climate.copy(), animals=self.animals.copy(), shows=self.shows.copy(),
                    **({'vessels': self.vessels.copy()} if self.tick >= self.life.get('vesselsFrom', math.inf) else {}),
                    **({'calendar': {'from': self.calendar_from, 'anchor': self.anchor}} if self.tick >= self.calendar_from else {}),
                    **({'dailyWeatherFrom': self.daily_from} if self.tick >= self.daily_from else {}),
                    **({'peopleFrom': self.people_from, 'people': self.people.copy()}
                       if self.tick >= self.people_from else {}),
                    **({'mindFrom': self.mind_from, 'decisions': self.decisions.copy()}
                       if self.tick >= self.mind_from else {}),
                    **({'crewFrom': self.crew_from} if self.tick >= self.crew_from else {}),
                    **({'catchFrom': self.catch_from, 'meals': self.meals.copy(),
                        'routines': self.routines.copy(), 'prepResults': self.prep_results.copy()}
                       if self.tick >= self.catch_from else {}),
                    **({'carriedPrep': self.carried_prep} if self.carried_prep else {}),
                    **({'harborFrom': self.harbor_from, 'harbor': self.harbor.copy()}
                       if self.tick >= self.harbor_from else {}),
                    **({'servicesFrom': self.services_from, 'services': self.services.copy(),
                        'visits': self.visits.copy()} if self.tick >= self.services_from else {}),
                    habitat=habitat, **({'forecast':self.forecast} if self.forecast else {}),
                    samples=self.rows, avg=round(self.cpu_total/self.cpu_count,3) if self.cpu_count else None,
                    peak=self.peak if self.cpu_count else None, minDisk=self.min_disk, maxMem=self.max_mem,
                    status=status)
