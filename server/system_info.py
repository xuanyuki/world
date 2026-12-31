"""Read-only projections for the separate system view (container and VM)."""
import re
import time
from urllib.parse import parse_qsl


_HEALTH_FIELDS = (
    "ok", "checked", "last", "tick", "day", "minutes", "missingMinutes",
    "islandDays", "missingDays", "townDays", "crossings", "journal", "indexed",
    "freeMiB", "issues",
)


def system_snapshot(data, report, source, query=""):
    """Send the rolling series only if the client's last sample changed.

    A world tick and a pulse are both more frequent than a minute sample.
    Neither invalidates a client's copy of the series. Never trigger sampling,
    a disk scan, or a journal read on behalf of this page.
    """
    since = None
    if query:
        (name, value), = parse_qsl(query, keep_blank_values=True, strict_parsing=True,
                                   max_num_fields=1)
        if name != "since" or not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,12})?", value):
            raise ValueError("invalid sample timestamp")
        since = float(value)

    now = time.time()
    if not report or now - report["checked"] > 55:
        health = {"ok": False, "issues": ["等待新一轮观测检查"]}
    else:
        health = {key: report[key] for key in _HEALTH_FIELDS if key in report}
        if source == "vm" and "guestFreeMiB" in report:
            health["freeMiB"] = report["guestFreeMiB"]

    result = dict(source=source, status=data["status"], start=data["start"],
                  last=data["last"], day=data["day"], checked=round(now, 3), health=health)
    rows = data["minutes"]
    if not rows or since != rows[-1][0]:
        # The 21 public numeric columns have the same order as /live.json.
        result["minutes"] = [row[:21] for row in rows[-1440:]]
    return result
