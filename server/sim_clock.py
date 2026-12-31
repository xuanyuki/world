"""Convert logical ticks to elapsed wall time without changing recorded tick IDs.

``clock_from`` is the first 15-second tick. A multiple of 12 puts it on
both an island midnight (4 ticks) and an old sample boundary (6 ticks).
Missing clock metadata always means an unmodified 10-second timeline.
"""


MINUTES_PER_VOLUME = 1440


def elapsed_at(k, clock_from):
    """Seconds since the world epoch, including fractional ticks for animation."""
    if clock_from is None or k < clock_from:
        return k * 10
    return clock_from * 10 + (k - clock_from) * 15


def tick_at(seconds, clock_from):
    """Inclusive logical tick at a real time offset, rounded down."""
    if clock_from is None or seconds < clock_from * 10:
        return int(seconds // 10)
    return clock_from + int((seconds - clock_from * 10) // 15)


def minute_at(k, clock_from):
    """Real input minute owning this tick."""
    return int(elapsed_at(k, clock_from) // 60)


def first_tick(minute, clock_from):
    return tick_at(minute * 60, clock_from)


def volume_at(k, clock_from):
    return minute_at(k, clock_from) // MINUTES_PER_VOLUME


def volume_tick(day, clock_from):
    return first_tick(day * MINUTES_PER_VOLUME, clock_from)


def rolling_cutoff(k, clock_from):
    """Last tick to exclude from a rolling 24-hour view, including mixed volumes."""
    return tick_at(elapsed_at(k, clock_from) - 86400, clock_from)


def hour_at(epoch, k, clock_from):
    """Legacy phase follows Beijing time at startup. New dates begin at midnight."""
    if clock_from is None or k < clock_from:
        return (epoch / 3600 + 8 + k / 60) % 24
    return (k % 4) * 6
