"""One set of assets for the live view, archived days and portable HTML."""
from hashlib import sha256
import json
from pathlib import Path
import threading

from climate import WEATHER

WEB = Path(__file__).resolve().parents[1] / "web"
ART_FILES = ("visitors.js","shore.js","biodiversity.js","beacon.js","sky_art.js","weather_art.js","vessels.js",
             "archipelago-model.js","nautical.js","festival-mini.js","east-light.js","clinic-art.js",
             "east-town-art.js","west-reef-art.js","exchange-art.js","scene.js")
UI_FILES = ("realtime/stats.js","journal.js","zoom.js","realtime/controls.js","crew-history.js",
            "world-controls.js","realtime/stream.js")
PAGE_FILES = ("realtime/index.html","journal.css","journal.html",*ART_FILES,*UI_FILES)


def serialized(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).replace("<", "\\u003c")


def archive_delta(old, new):
    """Retain verified runs of rows, even when the rolling window loses its first row."""
    if (not old or old.keys() != new.keys() or old.get("status") != "running"
            or new.get("status") != "running" or old["last"] >= new["last"]
            or old.get("day") != new.get("day") or old.get("start") != new.get("start")
            or old.get("speed") != new.get("speed")):
        return None
    fields, lists = {}, {}
    for name, after in new.items():
        before = old[name]
        if before == after:
            continue
        if (not isinstance(before, list) or not isinstance(after, list)
                or not before or not after or name == "days"):
            fields[name] = after
            continue
        try:
            drop = before.index(after[0])
        except ValueError:
            fields[name] = after
            continue
        keep = min(len(after), len(before)-drop)
        # The old live tip often disappears when the next measurement arrives.
        if before[drop+keep-1] != after[keep-1]:
            keep -= 1
        if before[drop:drop+keep] != after[:keep]:
            # A correction or duplicate at the boundary is safe to resend.
            keep = next(i for i in range(keep) if before[drop+i] != after[i])
        lists[name] = [drop, keep, after[keep:]]
    return {"base":old["last"], "set":fields, "lists":lists}


class StreamFrame:
    """One immutable encoded message per channel, shared across visible tabs."""
    def __init__(self):
        self.lock = threading.Lock()
        self.current = self.prior = self.encoded = None

    def encode(self, name, current, prior=None):
        with self.lock:
            if self.current is current and self.prior is prior:
                return self.encoded
            value = current
            if prior is not None:
                delta = archive_delta(prior, current)
                if delta is not None:
                    name, value = "delta", delta
            self.encoded = ("event: "+name+"\ndata: "+serialized(value)+"\n\n").encode("utf-8")
            self.current, self.prior = current, prior
            return self.encoded


def source(name):
    return (WEB / name).read_text(encoding="utf-8")


def prepare():
    page = source("realtime/index.html")
    replacements = {
        "/*JOURNAL_CSS*/": source("journal.css"),
        "<!--JOURNAL-->": source("journal.html"),
        "/*SCENE*/": "\n".join(map(source, ART_FILES)),
        "/*CONTROLS*/": "\n".join(map(source, UI_FILES)) + "\ninitZoom(scene);",
        "/*WEATHER_NAMES*/": serialized(WEATHER),
    }
    for key, text in replacements.items():
        if page.count(key) != 1:
            raise ValueError(f"模板标记异常 {key}")
        page = page.replace(key, text)
    if page.count("/*PACKET*/") != 1 or page.count("/*LIVE*/") != 1:
        raise ValueError("页面缺少实况数据标记")
    logs = source("standalone-logs.html")
    release = sha256((page + logs).encode()).hexdigest()[:16]
    return release, page.replace("__TIDE_VIEW__", release), logs.replace("__TIDE_VIEW__", release)


VIEW_RELEASE, PAGE, LOGS = prepare()


def html(data, live):
    return PAGE.replace("/*LIVE*/", "true" if live else "false").replace("/*PACKET*/", serialized(data))
