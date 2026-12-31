"""Check the packaged Linux runtime without creating a world or touching its files."""
from contextlib import closing
from datetime import datetime, timedelta, timezone
import gzip
import os
from pathlib import Path
import sqlite3
import sys

import pages
import service


def check_environment():
    assert sys.version_info[:2] == (3, 13), sys.version
    assert sys.flags.utf8_mode and sys.stdout.encoding.lower() == "utf-8"
    for month in (1, 7):
        utc = datetime(2026, month, 1, 0, tzinfo=timezone.utc)
        assert utc.astimezone().utcoffset() == timedelta(hours=8)
    assert (os.getuid(), os.getgid()) == (10001, 10001)
    assert os.statvfs("/app").f_flag & os.ST_RDONLY
    assert Path(service.__file__).resolve() == Path("/app/server/service.py")
    data = Path(os.environ["WORLD_DATA"])
    assert data == Path("/data") and data.is_dir() and os.access(data, os.W_OK | os.X_OK)
    assert os.access("/tmp", os.W_OK | os.X_OK)


def check_assets():
    note = "人物 · 守塔人和渔民"
    with closing(sqlite3.connect(":memory:")) as db:
        db.execute("CREATE TABLE notes(body TEXT)")
        db.execute("INSERT INTO notes VALUES (?)", (note,))
        assert db.execute("SELECT body FROM notes").fetchone() == (note,)
    for live in (True, False):
        page = pages.html({"events": [[0, note]]}, live)
        assert note in page and 'id="isle"' in page and 'id="crewReview"' in page
        assert f"const live={str(live).lower()};" in page
        assert "/*PACKET*/" not in page and "/*CONTROLS*/" not in page
        assert gzip.decompress(gzip.compress(page.encode())).decode() == page
    assert "watchBar" in pages.LOGS and pages.VIEW_RELEASE in pages.LOGS
    assert 'id="chart"' in pages.SYSTEM and pages.VIEW_RELEASE in pages.SYSTEM


if __name__ == "__main__":
    check_environment()
    check_assets()
    print(f"Python {sys.version.split()[0]}, SQLite {sqlite3.sqlite_version}, "
          "UTF-8, UTC+8, permissions and bundled pages OK")
