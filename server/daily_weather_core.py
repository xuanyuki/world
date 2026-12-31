"""One seeded weather update per four-tick island date, including partial dates."""
import math

if __package__:
    from . import climate
else:
    import climate


def _history(a, k, hour):
    """Return the last observed air mass, its age in dates and its final temperature."""
    prev = a.get("climate")
    if not prev:
        return {}, 1, None
    start = prev["k"]
    cut = a.get("dailyWeatherFrom")
    # A cutover can interrupt a 30-minute reading. Do not age that air mass
    # by seven dates or extend its solar curve through missing observations.
    if cut is not None and start < cut:
        end = min(cut, (start // 30 + 1) * 30)
    else:
        end = (start // 4 + 1) * 4
    last = min(end, k) - 1
    gap = max(1, k // 4 - last // 4)
    if gap >= 90:
        return {}, 1, None
    clock = a.get('clockFrom')
    if clock is not None and k >= clock:
        # Compare matching solar phases. Yesterday's sunset would otherwise
        # pull every midnight upward, overwhelming the seasonal forcing.
        temp = climate.temperature_at(prev, (start % 4) * 6, hour) if start >= clock else prev['t']
    else:
        temp = climate.temperature_at(prev, hour - (k - start) / 60, hour - (k - last) / 60)
    return prev, gap, temp


def _tropical(prev, rng, k, gap, t, air, pressure):
    """Carry the mixed layer and the cyclone's growth, withdrawal and cold wake."""
    strength = prev.get("storm", 0) if gap == 1 else 0
    anomaly = .18 * air
    if "sea" in prev:
        residual = prev["sea"] - climate._sea_normal(prev["k"])
        anomaly += .94 ** gap * (residual - anomaly) - .21 * strength
    sea = round(climate._sea_normal(k) + anomaly, 2)
    if strength:
        fading = (prev.get("fading", False) or sea < 26.5 or pressure > 1007 or t < 19
                  or rng.random() < .06 + .36 * strength ** 2)
        if fading:
            strength = max(0, strength - rng.uniform(.15, .29))
        else:
            strength = min(1, strength + rng.uniform(.10, .22))
        return sea, round(strength, 3), fading
    if gap == 1 and prev.get("fading"):
        return sea, 0, pressure <= 1009

    # Rain bands and rising wind must precede the first tropical reading.
    # This also puts the minimum tropical wind within one day's reach.
    if (gap == 1 and prev and 360 <= k % 1440 < 840 and sea >= 26.5 and t >= 20
            and prev["rh"] >= 80 and prev["pressure"] <= 1009 and pressure <= 1007
            and prev["rate"] >= .35 and prev["wind"] >= 12 and prev["gust"] >= 13.9):
        heat = climate.clamp((sea - 26.5) / 3, 0, 1)
        lift = climate.clamp((1007 - pressure) / 8, 0, 1)
        if rng.random() < .16 + .24 * heat + .22 * lift:
            strength = rng.uniform(.2, .36)
    return sea, round(strength, 3), False


def advance_daily_weather(a, rng, k, hour):
    """Replace only weather and climate. The caller selects the cutover and seeds rng."""
    prev, gap, last_t = _history(a, k, hour)
    previous = a["weather"] if prev and gap == 1 else None
    hour %= 24
    calendar = a.get('clockFrom') is not None and k >= a['clockFrom']
    # Sample a representative part of this date for cloud and fog formation.
    # Keep the published thermometer at the actual start of the observation.
    sampled_hour = rng.uniform(hour, 24) if calendar else hour
    sun = math.sin((sampled_hour - 6) * math.pi / 12)
    forcing = climate.solar_delta(hour, 1)
    summer = math.cos(math.tau * (k % 1440 - 540) / 1440)

    def bounded(value, old, step):
        return climate.clamp(value, old - step * gap, old + step * gap)

    # Scale innovations with the surviving fraction of the previous air
    # mass. A gap draws one new sample without generating any missing dates.
    def anomaly(field, memory, spread):
        keep = memory ** gap
        return keep * prev.get(field, 0) + rng.gauss(0, spread * math.sqrt(1 - keep * keep))

    air = anomaly("air", .955, 2.5)
    base = 11.6 + 14.2 * summer + air

    def surface(amp):
        value = base + amp * forcing
        return round(bounded(value, last_t, 1.15) if prev else value, 5)

    normal = 1014 - 3.2 * summer
    low = anomaly("low", .89, 5.2)
    if gap == 1 and prev.get("fading"):
        low *= .84
    pressure = normal - low
    if prev:
        pressure = bounded(pressure, prev["pressure"], 3.5)
    t = surface(climate._OVERCAST_AMP)
    sea, storm, fading = _tropical(prev, rng, k, gap, t, air, pressure)
    if storm:
        pressure = min(pressure, normal - 7 - 13 * storm)
        pressure = bounded(pressure, prev["pressure"], 3.5)
    pressure = round(pressure, 1)
    low = normal - pressure
    change = abs(pressure - prev.get("pressure", pressure)) / gap
    target = (3 + .8 * change + .31 * abs(low) + .78 * max(0, abs(low) - 4.5)
              + rng.gauss(0, 2.5))
    wind = target + .57 ** gap * (prev.get("wind", target) - target)
    if storm:
        wind = max(wind, 14 + 12 * storm + rng.uniform(0, 1.5))
    elif previous == 26:
        wind = max(wind, rng.uniform(12, 14))
    if prev:
        wind = bounded(wind, prev["wind"], 3)
    wind = round(max(.1, wind), 1)

    # Cloud water determines both visibility and precipitation. Limiting
    # its daily loss leaves rain and cloud behind a retreating storm.
    warmth = climate.clamp((t + sea - 34) / 18, 0, 1)
    lift = climate.clamp(low / 7, 0, 1)
    cover = .47 + .055 * summer + .052 * low + (a["moisture"] - 55) / 700
    cover += warmth * lift * (.14 + .11 * climate.clamp((t - 18) / 6, 0, 1) + .07 * max(0, sun))
    keep = .81 ** gap
    cloud = cover + keep * (prev.get("cloud", cover) - cover)
    cloud += rng.gauss(0, .222 * math.sqrt(1 - keep * keep))
    wet = gap == 1 and prev.get("rate", 0) > 0
    cloud_step = .25
    if wet:
        cloud -= warmth * min(.15, .0035 * prev["rate"])
    if storm:
        cloud = max(cloud, 1 + .38 * storm + rng.uniform(0, .1))
    elif previous == 26:
        cloud = max(cloud, rng.uniform(.91, 1.13))
    elif previous == 10 and rng.random() < .38:
        # A passing shower can exhaust its water in one date. A sustained
        # low can instead replenish it, with no preselected spell length.
        cloud -= rng.uniform(.17, .39)
        cloud_step = .44
    elif (previous is not None and not wet and t > 3 and prev["cloud"] >= .63
          and .7 < cloud < 1 and rng.random() < .15):
        cloud += rng.uniform(.15, .38)
        cloud_step = .44
    elif (t > 19 and cloud > .87 and prev.get("rh", 0) > 83
          and rng.random() < .42 * climate.clamp((t - 19) / 9, 0, 1)):
        cloud += rng.uniform(.07, .18)
    if previous == 32:
        # Snow squalls spend their excess water, leaving lighter wind-blown snow.
        cloud = min(cloud, rng.uniform(.89, .98))
    if prev:
        cloud = bounded(cloud, prev["cloud"], cloud_step)
    cloud = round(climate.clamp(cloud, -.25, 1.65), 4)
    rate = round(68 * max(0, cloud - .76) ** 2, 2)

    mist = 0
    if wind < 5.5 and cloud > .12:
        if previous in (3, 22, 29):
            mist = 20
        elif sun < 0 and rng.random() < .22:
            mist = 16
    target = 59 + 36 * climate.clamp(cloud, 0, 1) - 4 * sun + mist + rng.gauss(0, 5)
    rh = target + .43 ** gap * (prev.get("rh", target) - target)
    if rate:
        rh = max(rh, 82 + min(15, rate * 2))
    if prev:
        rh = bounded(rh, prev["rh"], 12)
    rh = round(climate.clamp(rh, 26, 100))

    amp = climate._solar_amplitude(cloud, wind, rh)
    t = surface(amp)
    end = 24 if calendar else hour + (3 - k % 4) / 60
    peak = 12 if hour <= 12 <= end else end
    thaws = t + amp * (climate.solar_delta(peak, 1) - forcing) > 0
    code = climate._weather(rng, t, rh, wind, cloud, wet, rate, previous, bool(storm),
                            6 <= sampled_hour < 18, k // 360 % 4, thaws)
    if code in (13, 14, 30):
        wind = max(wind, rng.uniform(11, 17))
        if prev:
            wind = bounded(wind, prev["wind"], 3)
        wind = round(wind, 1)
        if wind < 11:
            code = 12 if wet else 27
        elif code == previous == 14:
            code = 13
        amp = climate._solar_amplitude(cloud, wind, rh)
        t = surface(amp)
    gust = wind * rng.uniform(1.24, 1.65) if storm else climate._gust(rng, code, wind)
    if previous == 26:
        gust = max(gust, 13.9)
    if prev:
        gust = bounded(gust, prev["gust"], 6)
    gust = round(max(wind, gust), 1)
    hail = round(min(90, 5 + rng.expovariate(1 / 12) + rate * .35)) if code == 14 else 0
    flake = climate._flake(rng, code, t, rh, wind, rate)
    a["weather"] = code
    a["climate"] = dict(k=k, t=t, rh=rh, wind=wind, pressure=pressure, rate=rate,
                        gust=gust, hail=hail, flake=flake, air=round(air, 4),
                        low=round(low, 4), cloud=cloud, sea=sea, storm=storm,
                        fading=fading, solarAmp=amp)
