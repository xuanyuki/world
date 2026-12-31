"""Procedural coastal weather for the island's compressed seasons.

One update is half an island hour. The air mass, pressure anomaly and cloud
water persist across updates, including across day boundaries and restarts.
All randomness comes from the caller's seeded generator. Within a weather
segment the island clock alone determines the change in solar heating.
"""
import math


WEATHER = ["晴", "浮云", "阵雨", "海雾", "小雪", "多云", "阴", "毛毛雨", "小雨", "中雨",
           "大雨", "暴雨", "雷雨", "强雷暴", "冰雹", "太阳雨", "雨夹雪", "冻雨", "中雪",
           "大雪", "暴雪", "吹雪", "轻雾", "霾", "浮尘", "大风", "台风外围", "雷阵雨",
           "特大暴雨", "浓雾", "海上龙卷", "大暴雨", "暴风雪", "大暴雪", "特大暴雪"]
SNOW = (4, 18, 19, 20, 21, 32, 33, 34)
_OVERCAST_AMP = 0.8


def clamp(x, low, high):
    return max(low, min(high, x))


def solar_delta(hour, amplitude):
    """Solar contribution in degrees C. Amplitude is half the daily range."""
    h = hour % 24
    # Use the same sun height as the sky and the snow model. Its positive
    # half-wave squared has a 24-hour mean of 1/4 and smooth horizon crossings.
    sun = max(0, math.sin((h - 6) * math.pi / 12))
    # Heat accumulates from sunrise to noon and dissipates until next dawn.
    # Both half-cosines have zero mean and horizontal tangents at their joins.
    heat = 2 * sun * sun - 1 if 6 <= h < 12 else math.cos(math.pi * ((h + 12) % 24) / 18)
    return amplitude * (sun * sun - 0.25 + 0.5 * heat)


def temperature_at(c, start_hour, hour):
    """Sample a segment from its immutable start reading, in island hours."""
    if "solarAmp" not in c:
        return c["t"]
    amp = c["solarAmp"]
    return c["t"] + (solar_delta(hour, amp) - solar_delta(start_hour, amp))


def calendar_fluxes(state, fluxes, first_quarter=0):
    """Average four six-hour exposures into the existing per-tick stock rates.

    The daily climate row publishes a constant rate. Sample each remaining
    quarter at its midpoint so both sunshine and overnight freezing contribute
    without turning a date into four different weather observations.
    """
    c = state['climate']
    start = (c['k'] % 4) * 6
    view = dict(state, climate=c.copy())
    samples = []
    for hour in range(first_quarter * 6 + 3, 24, 6):
        view['climate']['t'] = temperature_at(c, start, hour)
        samples.append(fluxes(view, hour))
    snow, ice, water, melt = (sum(column) / len(samples) for column in zip(*samples))
    return round(snow, 5), round(ice, 5), water, melt


def _solar_amplitude(cloud, wind, rh):
    # Marine fog can shade the surface even with little water aloft. Wind
    # mixes the surface layer, weakening both heating and nocturnal cooling.
    if wind < 4.5:
        cloud = max(cloud, (rh - 85) / 15)
    clear = 1 - clamp(cloud, 0, 1)
    return round(_OVERCAST_AMP + 2.4 * clear * (1 - 0.35 * min(wind / 12, 1)), 3)


def _solar_bounds(prev, k, hour):
    """Limit changes against both the last reading and its last valid minute."""
    if not prev:
        return -math.inf, math.inf
    start = prev.get("k", k - 30)
    elapsed = k - start
    if elapsed <= 0:
        return prev["t"], prev["t"]
    h0 = hour - elapsed / 60
    # Gaps do not extend a weather segment beyond its original half hour.
    minutes = min(29 - start % 30, elapsed - 1)
    last = temperature_at(prev, h0, h0 + minutes / 60)
    limit = 4 * elapsed / 30
    # Round inward so the stored five-decimal reading stays within the limit.
    lower = math.ceil((max(prev["t"], last) - limit) * 1e5) / 1e5
    upper = math.floor((min(prev["t"], last) + limit) * 1e5) / 1e5
    return lower, upper


def _weather(rng, t, rh, wind, cloud, wet, rate, previous, cyclone, daylight, season,
             thaws=False):
    if cyclone:
        return 26
    if rate:
        # An elevated layer of warmer air can melt precipitation before it
        # reaches the subfreezing surface. Mixed snow is limited to near zero.
        if not thaws and -3.5 <= t <= 0 and rng.random() < (0.42 if previous == 17 else 0.08):
            return 17
        if -0.5 < t < 2.2:
            return 16
        # These bands describe an instantaneous simulated rate (mm/h of water
        # equivalent), independent of any measured or accumulated daily total.
        if t <= -0.5:
            if rate >= 24:
                return 34
            if rate >= 15:
                return 33
            if wind >= 12 and rate >= 3.5:
                return 32
            if rate >= 8:
                return 20
            if wind >= 10 and (previous in SNOW or rate >= 2):
                return 21
            return 4 if rate < 1 else 18 if rate < 3.5 else 19
        if rate >= 34:
            return 28
        if rate >= 22:
            return 31
        if t > 12 and rate > 0.6 and rng.random() < min(0.70, 0.018 * (t - 10) + rate * 0.016):
            if rate >= 10 or wind >= 11:
                if t >= 20 and rh >= 93 and previous != 30 and rng.random() < 0.012:
                    return 30
                if t < 27 and rng.random() < 0.065:
                    return 14
                return 13
            return 12 if wet else 27
        if rate >= 14:
            return 11
        if rate >= 6:
            return 10
        if rate >= 2.5:
            return 9
        if daylight and not wet and rng.random() < 0.17:
            return 15
        if not wet and rng.random() < 0.54:
            return 2
        return 7 if rate < 0.35 else 8
    if not thaws and t < 0 and wind >= 10 and previous in SNOW:
        return 21
    if wind >= 12:
        return 25
    if wind < 3.5 and rh >= 98:
        return 29
    if wind < 4.5 and rh >= 93:
        return 3
    if wind < 3.5 and rh >= 86:
        return 22
    if wind < 2.8 and rh < 80 and rng.random() < (0.55 if previous == 23 else 0.14):
        return 23
    if season == 0 and rh < 69 and wind >= 6 and rng.random() < (0.6 if previous == 24 else 0.08):
        return 24
    return 0 if cloud < 0.17 else 1 if cloud < 0.40 else 5 if cloud < 0.64 else 6


def _flake(rng, code, t, rh, wind, rate):
    if code == 16:
        return 5 if t < 1 and rng.random() < 0.4 else 2
    if code not in SNOW:
        return 0
    if code in (21, 32) or wind >= 12:
        return 6
    if t < -6 and rh <= 91:
        return 4
    if -6 < t <= -1 and rh >= 86 and rng.random() < 0.22:
        return 5
    if t > -4 and rh >= 89 and rate >= 2.5:
        return 3
    return 1 if rate < 1 or rh < 85 else 2


def _gust(rng, code, wind):
    # Short-lived peaks need not cause equally abrupt changes to sustained wind.
    gust = wind * rng.uniform(1.10, 1.48) + rng.uniform(0, 1.5)
    if code == 26:
        gust += min(54, rng.expovariate(1 / 11))
    elif code in (13, 14, 30):
        gust += 3 + min(54, rng.expovariate(1 / (15 if code == 30 else 7)))
    return round(gust, 1)


def _sea_normal(k):
    return 18 + 11.4 * math.cos(math.tau * (k % 1440 - 630) / 1440)


def _tropical_system(prev, rng, k, gap, t, air, pressure):
    # The warmest water lags the warmest air by about three weather updates.
    # Only the slowly varying air anomaly feeds into the mixed surface layer.
    year = k % 1440
    strength = prev.get("storm", 0) if gap == 1 else 0
    # Wind mixes cooler water into the surface. Carry the residual relative
    # to the seasonal mean, so a cold wake relaxes as the island warms.
    anomaly = .18 * air
    if "sea" in prev:
        residual = prev["sea"] - _sea_normal(prev["k"])
        anomaly += .72 ** gap * (residual - anomaly) - .92 * strength
    sea = round(_sea_normal(k) + anomaly, 2)
    if strength:
        # Moving away or losing ocean heat weakens the circulation. Its rain
        # bands can linger briefly over cooler water, without re-intensifying.
        fading = (prev["fading"] or sea < 26.5 or pressure > 1007 or t < 19
                  or rng.random() < .12 + .65 * strength ** 2)
        if fading:
            strength = max(0, strength - rng.uniform(.29, .53))
        else:
            strength = min(1, strength + rng.uniform(.12, .34))
        return sea, round(strength, 3), fading

    # A residual low is still the same disturbance until pressure recovers.
    if gap == 1 and prev.get("fading"):
        return sea, 0, pressure <= 1009

    # A warm sea alone is insufficient. Require a pre-existing humid low and
    # a second low reading. A stronger disturbance has a better chance.
    if (gap == 1 and prev and 360 <= year < 840 and sea >= 26.5 and t >= 20
            and prev["rh"] >= 80 and prev["pressure"] <= 1009 and pressure <= 1007):
        heat = clamp((sea - 26.5) / 3, 0, 1)
        lift = clamp((1007 - pressure) / 8, 0, 1)
        if rng.random() < .12 + .14 * heat + .16 * lift:
            strength = rng.uniform(.26, .45)
    return sea, round(strength, 3), False


def advance_weather(a, rng, k, hour):
    """Update the serializable life dictionary in place every 30 simulated minutes."""
    prev = a.get("climate", {})
    previous = a["weather"]
    # Let the previous air mass fade over a gap without simulating or recording
    # any missing weather. A winter reading must not freeze a summer restart.
    gap = (k - prev.get("k", k - 30)) // 30
    if gap > 1:
        previous = None
        if gap >= 12:
            prev = {}
    # Smooth seasonal forcing, with an independent solar cycle. Summer and
    # winter peaks fall near the middle of the corresponding six-hour seasons.
    summer = math.cos(math.tau * ((k % 1440) - 540) / 1440)
    solar = a.get("calendarFrom") is not None and k >= a["calendarFrom"]
    if solar:
        hour %= 24
        sun = math.sin((hour - 6) * math.pi / 12)
    else:
        sun = math.cos(math.tau * (hour - 14.5) / 24)
    air = 0.84 ** gap * prev.get("air", 0) + rng.gauss(0, 1.35)
    if solar:
        base = 11.6 + 14.2 * summer + air
        forcing = solar_delta(hour, 1)
        lower, upper = _solar_bounds(prev, k, hour)
        # Estimate conditions under a saturated column for storm formation.
        # A cyclone always produces full cover, so its final t agrees with
        # the temperature used here to test its onset and weakening.
        t = round(clamp(base + _OVERCAST_AMP * forcing, lower, upper), 5)
    else:
        # Keep the exact historical operation order, rounding and RNG stream.
        t = 11.6 + 14.2 * summer + 1.7 * sun + air
        if prev:
            t = clamp(t, prev["t"] - 4 * gap, prev["t"] + 4 * gap)
        t = round(t, 1)
    normal = 1014 - 3.2 * summer
    low = 0.79 ** gap * prev.get("low", 0) + rng.gauss(0, 3.0)
    seasonal = a.get("stormsFrom") is not None and k >= a["stormsFrom"]
    if seasonal:
        if prev.get("fading"):
            low *= .82
        sea, storm, fading = _tropical_system(prev, rng, k, gap, t, air, normal - low)
        cyclone = storm > 0
        if cyclone:
            low = max(low, 7 + 13 * storm)
    else:
        # Preserve the old draws and fields for replay before the change.
        cyclone = (t >= 20 and normal - low < 1006 and
                   rng.random() < (0.64 if previous == 26 else 0.012))
        if cyclone:
            low = max(low, 10 + rng.uniform(0, 4))
    pressure = normal - low
    if prev:
        pressure = clamp(pressure, prev["pressure"] - 7, prev["pressure"] + 7)
    pressure = round(pressure, 1)
    low = normal - pressure
    change = abs(pressure - prev.get("pressure", pressure))
    wind = 3.0 + change * 0.59 + abs(low) * 0.31 + rng.gauss(0, 1.9)
    wind += 0.78 * max(0, abs(low) - 4.5)
    wind = 0.43 * prev.get("wind", wind) + 0.57 * wind
    if cyclone:
        wind = max(wind, 14 + 12 * storm + rng.uniform(0, 2) if seasonal else rng.uniform(14, 23))
    if prev and wind < prev["wind"] - 6:
        wind = prev["wind"] - 6
    # Cloud water can exceed one in saturated air. The excess drives the
    # precipitation rate in water-equivalent units, including for snow.
    normal_cloud = 0.47 + 0.055 * summer + low * 0.052 + (a["moisture"] - 55) / 700
    if seasonal:
        # Warm, moist onshore air releases more water under lift. A stable
        # high suppresses this contribution even in the middle of summer.
        warmth = clamp((t + sea - 34) / 18, 0, 1)
        lift = clamp(low / 7, 0, 1)
        normal_cloud += warmth * lift * (.14 + .11 * clamp((t - 18) / 6, 0, 1) + .07 * max(0, sun))
    cloud = 0.70 * prev.get("cloud", normal_cloud) + 0.30 * normal_cloud + rng.gauss(0, 0.155)
    if seasonal:
        # A heavy convective burst depletes the available cloud water.
        cloud -= warmth * min(.18, prev.get("rate", 0) * .005)
        # Warm, saturated layers can also produce an intense shower without
        # a tropical circulation. Convection remains a random outcome.
        if (not cyclone and t > 19 and cloud > .87 and prev.get("rh", 0) > 83
                and rng.random() < .60 * clamp((t - 19) / 9, 0, 1)):
            cloud += rng.uniform(.08, .22)
    if prev:
        cloud = clamp(cloud, prev["cloud"] - 0.48, prev["cloud"] + 0.48)
    cloud = clamp(cloud, -0.25, 1.65)
    if cyclone:
        band = 1 + .38 * storm + rng.uniform(0, .14) if seasonal else rng.uniform(1.0, 1.35)
        cloud = max(cloud, band)
    excess = max(0, cloud - 0.76)
    rate = round(68 * excess ** 2, 2)
    # A cool, calm marine layer can linger even after high cloud disperses.
    mist = 0
    if wind < 5.5 and cloud > 0.12:
        if previous in (3, 22, 29):
            mist = 20
        elif sun < 0 and rng.random() < 0.22:
            mist = 16
    rh_target = 59 + 36 * clamp(cloud, 0, 1) - 4 * sun + mist + rng.gauss(0, 5)
    rh = 0.35 * prev.get("rh", rh_target) + 0.65 * rh_target
    if rate:
        rh = max(rh, 82 + min(15, rate * 2))
    if prev:
        rh = clamp(rh, prev["rh"] - 20, prev["rh"] + 20)
    rh = round(clamp(rh, 26, 100))
    wind = round(max(0.1, wind), 1)
    thaws = False
    if solar:
        # Resolve the actual surface temperature before classifying rain,
        # ice and snow. Keep precision for minute sampling and round on display.
        amp = _solar_amplitude(cloud, wind, rh)
        t = round(clamp(base + amp * forcing, lower, upper), 5)
        # One code covers the whole segment. Avoid freezing rain or blowing
        # loose snow if solar warming will already take the surface above zero.
        if t <= 0:
            end = hour + (29 - k % 30) / 60
            peak = 12 if hour <= 12 <= end else end
            thaws = t + amp * (solar_delta(peak, 1) - forcing) > 0
    code = _weather(rng, t, rh, wind, cloud, gap == 1 and prev.get("rate", 0) > 0,
                    rate, previous, cyclone, 6 <= hour < 18, (k // 360) % 4, thaws)
    if code in (13, 14, 30):
        wind = max(wind, round(rng.uniform(11, 19), 1))
    gust = (round(wind * rng.uniform(1.24, 1.65), 1)
            if seasonal and cyclone else _gust(rng, code, wind))
    hail = round(min(90, 5 + rng.expovariate(1 / 12) + rate * 0.35)) if code == 14 else 0
    flake = _flake(rng, code, t, rh, wind, rate)
    a["weather"] = code
    a["climate"] = dict(k=k, t=t, rh=rh, wind=wind, pressure=pressure, rate=rate,
                        gust=gust, hail=hail, flake=flake,
                        air=round(air, 4), low=round(low, 4), cloud=round(cloud, 4))
    if seasonal:
        a["climate"].update(sea=sea, storm=storm, fading=fading)
    if solar:
        a["climate"]["solarAmp"] = amp


def soil_delta(a):
    """Percentage-point change per island minute, before the world's bounds."""
    c = a.get("climate")
    if not c:
        return {2: 0.74, 3: 0.06, 4: 0.74}.get(a["weather"], -0.105)
    wet = a["moisture"] / 100
    uptake = min(1.3, 0.48 * math.sqrt(c["rate"])) * (1 - 0.65 * wet)
    if c["t"] < 0:
        uptake *= 0.35
    if a["weather"] in (3, 22, 29):
        uptake += 0.06
    drying = (0.055 + 0.003 * max(0, c["t"]) + 0.005 * c["wind"]) * (100 - c["rh"]) / 28
    return uptake - drying * max(0, wet - 0.12) - max(0, wet - 0.8) * 0.4
