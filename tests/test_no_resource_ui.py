"""Legacy numeric samples must never bring back the resource dashboard."""
from copy import deepcopy
from html.parser import HTMLParser
import re
import unittest

from island_v3 import DAY, World
from metrics import minute
from pages import LOGS, html
from test_runtime import FixtureSampler, START


class Controls(HTMLParser):
    def __init__(self, page):
        super().__init__()
        self.ids, self.classes = set(), set()
        self.feed(page)
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            self.ids.add(attrs["id"])
        self.classes.update(attrs.get("class", "").split())


class ResourceVisibilityTest(unittest.TestCase):
    def check_page(self, page, required):
        # Check both the markup and the script that used to rebuild the
        # chart, per-core table and range export on every live update.
        controls = Controls(page)
        self.assertTrue(required <= controls.ids, required - controls.ids)
        self.assertFalse(controls.classes & {"stats", "stat", "telemetry", "metricLine", "chartBox"})
        self.assertFalse(controls.ids & {"cpu", "mem", "disk", "load", "metricName", "detailCsv",
                                        "shortWindow", "currentLabel", "plot", "curve"})
        match = re.search(r"CPU\s*总?使用率|已用内存|可用磁盘|一分钟负载|系统负载|处理器|"
                          r"核心\s*[01]|I/O\s*等待|导出当前区间|当前统计范围的指标|"
                          r"\b(?:renderStats|initStats|statsCSV|showGraph)\s*\(", page)
        if match:
            self.fail(f"Resource monitor still present: {match[0]}")

    def test_live_download_and_legacy_volume(self):
        row = FixtureSampler().sample(START)
        row.update(minute=0, elapsed_s=0, cpu_pct=1.01, memory_mib=636.2, load_1m=0.0,
                   free_disk_mib=10691, core0_pct=.5, core1_pct=1.51, iowait_pct=0)
        for name in ("live", "download", "archive"):
            with self.subTest(view=name):
                old = name == "archive"
                world = World(START, 0, crew_from=DAY if old else 0, catch_from=DAY if old else 0)
                world.advance(row, 5)
                packet = world.packet("completed" if old else "running")
                packet["minutes"] = [minute(row)]
                if name != "download":
                    packet["days"] = [0] if old else []
                if old:
                    self.assertNotIn("routines", packet)
                original = deepcopy(packet)
                page = html(packet, name == "live")
                self.assertEqual(packet, original)
                self.assertEqual(packet["minutes"][0][1:5], [1.01, 636.2, 0.0, 10691])
                self.check_page(page, {"isle", "weatherGrid", "crewReview", "csv", "presence"})

    def test_standalone_journal(self):
        self.check_page(LOGS, {"watchBar", "list", "filters"})
