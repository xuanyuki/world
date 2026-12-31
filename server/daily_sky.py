"""One sky draw per observed island date. Only observed displays are published."""

if __package__:
    from .nature import _ECLIPSES, _SYNODIC_TICKS, moon_anchor, moon_phase
else:
    from nature import _ECLIPSES, _SYNODIC_TICKS, moon_anchor, moon_phase


_DAY = 4
# Minimum spacing in island dates, measured from the previous start.
_REST = dict(solar=120, lunar=120, halo=36, rainbow=24,
             shooting=21, meteor=65, aurora=120, comet=360)
_NIGHT = {"shooting": "流星", "meteor": "流星雨", "aurora": "极光", "comet": "彗星"}
_LEGACY_SUFFIX = {"comet": "划过夜空", "meteor": "洒落海面上空", "aurora": "映亮夜空"}


def _legacy(a):
    # Both stores can outlive the switch. Their original owners keep them.
    yield from a.get("shows", ())
    optical = a.get("optics", {}).get("active")
    if optical:
        yield optical


def _alignment(a, k):
    """Identify the date containing conjunction or opposition, including midnight."""
    # As in nature.eclipse_window, double almanac.lunar's resolution so that
    # a half-lunation is integral. Floor the anchor once, in the same units.
    units = 50000
    half = round(_SYNODIC_TICKS * units / 2)
    anchor = moon_anchor(a["seed"], a["calendarFrom"])
    origin = round(anchor * units)
    origin -= origin / units > anchor
    index = ((k + _DAY) * units - 1 - origin) // half
    if origin + index * half >= k * units:
        return "lunar" if index % 2 else "solar"


def _liquid(c):
    return (c and c.get("rate", 0) > 0 and c["t"] >= 2.2
            and not c.get("flake") and not c.get("hail"))


def _draw(a, rng, k, hour, old, state):
    w, c = a["weather"], a["climate"]
    if w not in (0, 1, 5, 15) or (w != 15 and (c["rate"] or c.get("flake"))):
        return
    day = 6.25 <= hour < 17.5
    night = hour >= 19 or hour < 4.5
    if not (day or night):
        return

    seen = state.get("seen", {})
    last = max(a.get("nature_sky", -1440), a.get("optics", {}).get("last", -1440),
               max(seen.values(), default=-1440))
    quiet = (k - last) // _DAY

    def ready(kind):
        return kind not in seen or k - seen[kind] >= _DAY * _REST[kind]

    # Give the single aligned date first refusal, even when a halo is possible.
    if w in (0, 1) and quiet >= 4:
        kind = _alignment(a, k)
        if (kind == "solar" and 7 <= hour < 16.75) or (kind == "lunar" and night):
            if ready(kind) and rng.random() < .14:
                subtype, title = rng.choices(_ECLIPSES[kind], weights=(5, 3, 2))[0]
                strength = {"total": 1, "annular": .9, "penumbral": .32}.get(subtype)
                if subtype == "partial":
                    strength = round(rng.uniform(.46, .84), 3)
                return dict(kind=kind, type=subtype, title=title, strength=strength)

    after_rain = old and old.get("k") == k - _DAY and _liquid(old)
    if day and (_liquid(c) if w == 15 else after_rain):
        if quiet >= 9 and ready("rainbow") and rng.random() < (
                .38 if hour < 9.5 or hour >= 14.5 else .12):
            double = rng.random() < .21
            return dict(kind="rainbow", type="double" if double else "single",
                        title=("太阳雨中" if w == 15 else "雨后") + ("双虹" if double else "彩虹"))
        return
    if w == 15 or quiet < 18:
        return

    phase = moon_phase(a["seed"], k + _DAY // 2, a["calendarFrom"])
    season = k // 360 % 4
    if day or .28 <= phase <= .72:
        # Thin cloud and cool seasons favour halos. A dark moon cannot light one.
        if not ready("halo") or c["cloud"] < .05:
            return
        chance = .055 if w == 1 else .032
        if rng.random() < chance * (1.2 if season in (0, 3) else .9):
            return dict(kind="halo", type="sun" if day else "moon", title="日晕" if day else "月晕")
        return

    # Mutually exclusive chances per dark night. A cooled-down rare display
    # cannot transfer its probability to a different kind.
    roll = rng.random()
    visibility = {0: 1, 1: .88, 5: .62}[w]
    for kind, chance in (("shooting", .055), ("meteor", .032 if season in (1, 2) else .018),
                         ("aurora", .031 if season == 3 or c["t"] < 7 else .006),
                         ("comet", .006)):
        roll -= chance * visibility
        if roll < 0:
            if ready(kind):
                return dict(kind=kind, title=_NIGHT[kind])
            return


def _sky_hour(a, rng, k, old):
    """Choose one eligible viewing window for this date, including daytime."""
    alignment = _alignment(a, k) if a['weather'] in (0, 1) else None
    if alignment == 'solar':
        return 12
    if alignment == 'lunar':
        return rng.choice((3, 21))
    if a['weather'] == 15 or (old and old.get('k') == k - _DAY and _liquid(old)):
        return rng.choice((8, 16))
    return rng.choice((3, 9, 15, 21))


def advance_daily_sky(a, rng, k, hour, old, *, calendar=False):
    """Call just after the day's weather draw. Return new records and no early notes."""
    cut = a.get("calendarFrom")
    if k % _DAY or cut is None or k < cut or a.get("climate", {}).get("k") != k:
        return [], []
    state = a.setdefault("daily_sky", {})
    if k <= state.get("tick", -1):
        return [], []
    state["tick"] = k
    state.pop("active", None)
    state.pop("pending", None)
    if any(e["at"] <= k < e["until"] for e in _legacy(a)):
        return [], []
    if calendar:
        hour = _sky_hour(a, rng, k, old)
    event = _draw(a, rng, k, hour % 24, old, state)
    if not event:
        return [], []
    at, until = k, k + _DAY
    if calendar:
        if 6 <= hour < 18:
            at, until = k + 1, k + 3
        else:
            at = k if hour < 6 else k + 3
            until = at + 1
    event.update(at=at, until=until, seed=rng.getrandbits(32))
    if event["kind"] not in _ECLIPSES:
        event.update(optics=True, strength=round(rng.uniform(.72, 1), 3))
    if at > k:
        state.update(pending=event, weather=a["weather"])
        return [], []
    state.setdefault("seen", {})[event["kind"]] = k
    state.update(active=event, weather=a["weather"])
    return [event], []


def observed_sky(a, k):
    """Publish a later start only when its tick and its weather were observed."""
    state = a.get("daily_sky", {})
    event = state.get("pending")
    if not event or k < event["at"]:
        return
    del state["pending"]
    if (k == event["at"] and a["weather"] == state["weather"]
            and state["tick"] == a["climate"]["k"] == k - k % _DAY):
        state.setdefault("seen", {})[event["kind"]] = state["tick"]
        state["active"] = event
        return event


def daily_sky_notes(a, k):
    """Log an observed maximum or a single-tick sighting. Never fill a gap."""
    state = a.setdefault("daily_sky", {})
    if k <= state.get("noted", -1):
        return []
    active = state.get("active")
    if active and (k >= active["until"] or a["weather"] != state["weather"]
                   or a["climate"]["k"] != active["at"] - active["at"] % _DAY):
        del state["active"]
        active = None
    for e in ([active] if active else _legacy(a)):
        short = e["until"] == e["at"] + 1
        observed = 2 * e["at"] if short else e["at"] + e["until"]
        if 2 * k != observed:
            continue
        suffix = ""
        if not short and not e.get("optics"):
            if a["weather"] not in (0, 1):
                continue
            suffix = _LEGACY_SUFFIX.get(e["kind"], " · 食甚")
        state["noted"] = k
        return ["天象 · " + e["title"] + suffix]
    return []
