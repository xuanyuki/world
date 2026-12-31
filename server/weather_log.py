"""Classify one recorded island weather sample for the keeper's log."""

from collections.abc import Mapping
from math import isfinite


def _reading(climate, key):
    """Use only positive, finite numbers from the saved sample."""
    value = climate.get(key)
    if type(value) is int or (type(value) is float and isfinite(value)):
        return value if value > 0 else 0
    return 0


def weather_highlight(code, climate) -> str:
    """Return a stable event family, or '' for an ordinary observation."""
    if type(code) is not int or not 0 <= code < 35:
        return ""
    if not isinstance(climate, Mapping):
        climate = {}

    # Specific hazards take precedence over wind, even at peak gusts.
    if code == 30:
        return "tornado"
    if code == 26:
        return "typhoon"
    if code == 14 or _reading(climate, "hail") > 0:
        return "hail"
    if code in (12, 13, 27):
        return "thunder"
    if code == 17:
        return "freezing_rain"
    if code in (11, 28, 31):
        return "rainstorm"
    if code in (19, 20, 32, 33, 34):
        return "heavy_snow"

    # Blowing snow (21) can be loose snow at 10 m/s. Code 25 starts at
    # 12 m/s. Neither alone establishes a force 8 wind or force 9 gust.
    if _reading(climate, "wind") >= 17.2 or _reading(climate, "gust") >= 20.8:
        return "wind"
    return ""


def significant_weather(code, climate) -> bool:
    """Whether the sample qualifies, independent of previous observations."""
    return bool(weather_highlight(code, climate))
