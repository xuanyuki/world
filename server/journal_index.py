"""Rebuildable journal index. The per-day replay packages remain authoritative."""
import hashlib
import json
import re
import sqlite3
from collections import Counter, defaultdict, deque
from contextlib import closing, contextmanager
from itertools import product
from threading import Lock


PAGE_SIZE = 20
# Ordered, single-label rules mirrored in journal.js. Reclassify cached rows
# with a new migration whenever the rules change.
CATEGORIES = ('天象', '气象灾害', '动物', '植物', '航行', '人物', '节庆节气', '建设', '小镇', '生态', '其他')
_CATEGORY_RULES = (
    ('节庆节气', re.compile(r'^(节日|节气|节庆|第 *[0-9]+ *轮 *· *入)')),
    ('天象', re.compile(r'^(天象|流星|彗星|极光|日晕|月晕|[日月](偏|全|环)?食|半影月食|雨后彩虹|雨后双虹|太阳雨中[彩双]虹)')),
    ('小镇', re.compile(r'^(东侧岛|东岛)?[ ·：]*(小镇|镇务|镇上|集市|市集|镇民)')),
    ('生态', re.compile(r'^(东侧岛|东岛)?[ ·：]*(生态|生境|湿地|红树林)|^岛上有 .*棵树，.*只海鸥|蓝眼泪')),
    ('气象灾害', re.compile(r'^(气象|灾害|天气|岛上天气|海面阵风|岛上覆雪|积雪融尽|枝头结出冰柱|冰柱消融|台风|龙卷风|暴雨|暴雪|雷暴|海啸|地震|风暴潮|强风掀开|阵风扯落|大浪冲断|海水倒灌|冰雹打坏|强风吹倒|霜冻损伤|干旱枯死|积水淹死|阵风折断)')),
    ('人物', re.compile(r'^(往来|人物|居民|访客|岛民|守塔人|渔民|游客)|守塔人将')),
    ('建设', re.compile(r'^建设|木屋|风旗|码头落成|竣工|新建|修建|修缮')),
    ('动物', re.compile(r'^动物|海鸥|海豹|海豚|海龟|水獭|螃蟹|白鹭|蝴蝶|萤火虫|头鲸|鲸鱼|麻雀|斑鸠|蛎鹬|候鸟')),
    ('植物', re.compile(r'^植物|棵树|棵幼树|林木|林间|林地|种子|朵花|花期|花丛|枫叶|树苗')),
    ('航行', re.compile(r'^航行|帆船|渔船|轮船|游艇|快艇|浮标|航船|船只|驶入海湾')),
    ('小镇', re.compile(r'^(东侧岛|东岛).*小镇')),
    ('生态', re.compile(r'^(东侧岛|东岛).*生态')),
)


def category_of(body):
    prefix = body.partition(" · ")[0]
    if prefix in CATEGORIES:
        return prefix
    return next((label for label, pattern in _CATEGORY_RULES if pattern.search(body)), '其他')


PLACES = ('all', 'main', 'east', 'west', 'sea', 'sky')
_EAST = re.compile(r'东湾|东侧岛|东岛|诊所|鱼市棚|粮仓附楼')
_SHIP = re.compile(r'游艇|渔船|轮船|快艇|帆船|航船|船只|浮标')


def place_of(body, category=None):
    # Use the existing category column when scanning historical packets.
    if body.startswith('往来 · '):
        return 'west' if '到西礁' in body else 'east' if '到东湾镇' in body else 'main'
    category = category or category_of(body)
    if category in ('天象', '节庆节气'):
        return 'sky'
    if category == '小镇' or _EAST.search(body):
        return 'east'
    if '西礁' in body:
        return 'west'
    if category == '航行' or (category != '人物' and _SHIP.search(body)):
        return 'sea'
    return 'main'


_initialize = Lock()
# These were the only three duplicate holiday labels in the original calendar.
# The partial index stays small, as new volumes no longer emit the duplicates.
_OLD_LABELS = "body IN ('节日 · 大雪','节日 · 清明','节日 · 冬至')"
_HIDDEN = (
    "SELECT h.seq FROM entries h WHERE h." + _OLD_LABELS +
    " AND EXISTS (SELECT 1 FROM entries t WHERE t.yr=h.yr AND t.minute=h.minute "
    "AND t.packet=h.packet AND t.body='节气 · '||substr(h.body,6) AND t.seq<=?)"
)
_SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS packets (
    packet INTEGER PRIMARY KEY, size INTEGER NOT NULL, digest BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS entries (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, packet INTEGER NOT NULL, pos INTEGER NOT NULL,
    minute REAL NOT NULL, body TEXT NOT NULL, yr INTEGER NOT NULL, mo INTEGER NOT NULL,
    dy INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS packet_position ON entries(packet, pos);
CREATE INDEX IF NOT EXISTS chronological ON entries(yr, minute, packet, pos);
CREATE INDEX IF NOT EXISTS by_month ON entries(mo, yr, minute, packet, pos);
CREATE INDEX IF NOT EXISTS by_day ON entries(dy, yr, minute, packet, pos);
CREATE INDEX IF NOT EXISTS by_month_day ON entries(mo, dy, yr, minute, packet, pos);
CREATE TABLE IF NOT EXISTS counts (
    yr INTEGER NOT NULL, mo INTEGER NOT NULL, dy INTEGER NOT NULL, n INTEGER NOT NULL,
    PRIMARY KEY (yr, mo, dy)
) WITHOUT ROWID;
PRAGMA user_version = 1;
COMMIT;
"""


@contextmanager
def _connect(path):
    with closing(sqlite3.connect(path, isolation_level=None, timeout=10)) as db:
        # Changing a new file to WAL needs an exclusive lock. Serialize
        # initialization in the HTTP server without serializing page reads.
        with _initialize:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if not version:
                db.execute("PRAGMA journal_mode=WAL")
                db.executescript(_SCHEMA)
            if version < 2:
                db.execute("CREATE INDEX IF NOT EXISTS calendar_pairs ON entries(yr,minute,packet,body) WHERE " + _OLD_LABELS)
                db.execute("PRAGMA user_version = 2")
            if version < 3:
                db.execute("BEGIN IMMEDIATE")
                if db.execute("PRAGMA user_version").fetchone()[0] < 3:
                    db.execute("ALTER TABLE entries ADD COLUMN category TEXT NOT NULL DEFAULT ''")
                    db.create_function("classify_note", 1, category_of)
                    db.execute("UPDATE entries SET category=classify_note(body)")
                    db.execute("CREATE INDEX by_category ON entries(category,yr,minute,packet,pos,mo,dy)")
                    db.execute("PRAGMA user_version = 3")
                db.commit()
        yield db


def _digest(events):
    data = json.dumps(events, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.blake2b(data, digest_size=16).digest()


def indexed_days(path):
    with _connect(path) as db:
        return {day for day, in db.execute("SELECT packet FROM packets")}


def _date(minute):
    year, rest = divmod(round(minute * 6), 1440)
    month, rest = divmod(rest, 120)
    return year + 1, month + 1, rest // 4 + 1


def _update_counts(db, changes):
    # Precompute the eight filter combinations, using zero for unconstrained fields.
    totals = Counter()
    for (year, month, day), delta in changes.items():
        for key in product((0, year), (0, month), (0, day)):
            totals[key] += delta
    db.executemany(
        "INSERT INTO counts VALUES (?,?,?,?) ON CONFLICT (yr,mo,dy) "
        "DO UPDATE SET n=n+excluded.n",
        ((*date, delta) for date, delta in totals.items() if delta),
    )


def sync(path, obj):
    """Apply one complete replay day. Common appends only write the new rows."""
    packet, events = obj["day"], obj["events"]
    digest = _digest(events)
    with _connect(path) as db:
        db.execute("BEGIN IMMEDIATE")
        old = db.execute("SELECT size,digest FROM packets WHERE packet=?", (packet,)).fetchone()
        if old == (len(events), digest):
            return
        start = 0
        pending = defaultdict(deque)
        if old and old[0] <= len(events) and old[1] == _digest(events[:old[0]]):
            start = old[0]
        elif old:
            # Preserve existing sequence IDs across late arrivals, including
            # identical messages at the same instant. Only this packet is read.
            for seq, pos, minute, body in db.execute(
                "SELECT seq,pos,minute,body FROM entries WHERE packet=? ORDER BY pos", (packet,)
            ):
                pending[minute, body].append((seq, pos))
        changes = Counter()
        insert, move, remove = [], [], []
        for pos in range(start, len(events)):
            minute, body = events[pos]
            queue = pending.get((minute, body))
            if queue:
                seq, prev = queue.popleft()
                if pos != prev:
                    move.append((pos, seq))
            else:
                date = _date(minute)
                changes[date] += 1
                insert.append((packet, pos, minute, body, *date, category_of(body)))
        for (minute, _), queue in pending.items():
            if queue:
                changes[_date(minute)] -= len(queue)
                remove.extend((seq,) for seq, _ in queue)
        db.executemany("DELETE FROM entries WHERE seq=?", remove)
        db.executemany("UPDATE entries SET pos=? WHERE seq=?", move)
        db.executemany(
            "INSERT INTO entries(packet,pos,minute,body,yr,mo,dy,category) VALUES(?,?,?,?,?,?,?,?)", insert
        )
        _update_counts(db, changes)
        db.execute("INSERT OR REPLACE INTO packets VALUES(?,?,?)", (packet,len(events),digest))
        db.commit()


_WATCH_LIMIT = 128  # Decoded characters, including commas and duplicates.


def _parse_watch(raw):
    if not isinstance(raw, str) or not 0 < len(raw) <= _WATCH_LIMIT:
        raise ValueError("invalid journal watch")
    labels = tuple(dict.fromkeys(raw.split(",")))
    if any(label not in CATEGORIES for label in labels):
        raise ValueError("invalid journal watch category")
    return labels


_LATEST = "SELECT yr,minute,packet,pos,body FROM entries WHERE category=?"
_LATEST_ORDER = " ORDER BY yr DESC,minute DESC,packet DESC,pos DESC LIMIT 1"
_WATCH_SQL = _LATEST + _LATEST_ORDER
_WATCH_HOLIDAY_SQL = _LATEST + " AND seq NOT IN (" + _HIDDEN + ")" + _LATEST_ORDER


def _highlight(db, labels, current):
    # Seek once per distinct category via by_category. Compare only the
    # winners, using the same chronology as the first calendar page.
    latest = None
    for label in labels:
        if label == "节庆节气":
            row = db.execute(_WATCH_HOLIDAY_SQL, (label, current)).fetchone()
        else:
            row = db.execute(_WATCH_SQL, (label,)).fetchone()
        if row and (latest is None or row[:4] > latest[:4]):
            latest = row
    if latest is None:
        return None
    _, minute, packet, _, body = latest
    return [minute, body, packet]


def _parse(params):
    navigation = params.keys() & {"before", "after", "page"}
    if (set(params) - {"year","month","day","q","before","after","page","snapshot","view","category","watch","place"}
            or ("watch" in params and "view" not in params)
            or ("view" in params and params["view"] != "calendar")
            or len(navigation) > 1 or ("snapshot" in params and "page" not in params)):
        raise ValueError("invalid journal parameters")
    if "page" in params and (not isinstance(params["page"], str)
                             or not re.fullmatch(r"[1-9][0-9]{0,8}", params["page"])):
        raise ValueError("invalid journal page")
    term = params.get("q", "")
    if not isinstance(term, str) or len(term) > 200 or "\0" in term:
        raise ValueError("invalid journal search")
    term = term.strip()
    dates = []
    for name, limit in (("year", 999999999), ("month", 12), ("day", 30)):
        if name not in params:
            dates.append(0)
            continue
        raw = params[name]
        if not isinstance(raw,str) or not re.fullmatch(r"[0-9]{1,9}",raw) or not 1 <= int(raw) <= limit:
            raise ValueError("invalid island date")
        dates.append(int(raw))
    signature = ".".join(map(str, dates))
    category = params.get("category", "")
    if category != "" and category not in CATEGORIES:
        raise ValueError("invalid journal category")
    if category:
        signature += ".c" + str(CATEGORIES.index(category))
    place = params.get("place", "all")
    if place not in PLACES:
        raise ValueError("invalid journal place")
    if place != "all":
        signature += ".p" + place
    if "view" in params:
        signature += ".calendar"
    if term:
        signature += "." + _digest(term).hex()
    if not ({"before", "after", "snapshot"} & params.keys()):
        return tuple(dates), term, signature, None
    raw = params.get("before", params.get("after", params.get("snapshot")))
    if not isinstance(raw,str) or not re.fullmatch(r"[1-9][0-9]{0,17}\.[1-9][0-9]{0,17}\." + re.escape(signature), raw):
        raise ValueError("invalid journal cursor")
    cap, anchor, _ = raw.split(".",2)
    if int(anchor) > int(cap):
        raise ValueError("journal filter changed")
    return tuple(dates), term, signature, (int(cap), int(anchor))


def query(path, params):
    """Seek adjacent rows by cursor, or jump within the same insertion watermark."""
    dates, term, signature, cursor = _parse(params)
    watch = _parse_watch(params["watch"]) if "watch" in params else ()
    jump = "page" in params
    forward = "after" in params
    where, values = [], []
    for column, value in zip(("yr","mo","dy"), dates):
        if value:
            where.append(column+"=?")
            values.append(value)
    category = params.get("category")
    if category:
        where.append("category=?")
        values.append(category)
    if term:
        # instr treats %, _, backslashes and quotes as literal characters.
        where.append("instr(lower(body),lower(?))>0")
        values.append(term)
    place = params.get("place", "all")
    with _connect(path) as db:
        if place != "all":
            db.create_function("journal_place", 2, place_of, deterministic=True)
            where.append("journal_place(body,category)=?")
            values.append(place)
        db.execute("BEGIN")
        first = db.execute("SELECT yr FROM entries ORDER BY yr LIMIT 1").fetchone()
        last = db.execute("SELECT yr FROM entries ORDER BY yr DESC LIMIT 1").fetchone()
        current = db.execute("SELECT COALESCE(MAX(seq),0) FROM entries").fetchone()[0]
        # Fold only a matched pair and only for the display client. Keep raw
        # history, cursor snapshots, page sizes and search counts consistent.
        view = params.get("view") == "calendar"
        watermark = cursor[0] if cursor else current
        if view and (not category or category == "节庆节气"):
            where.append("seq NOT IN (" + _HIDDEN + ")")
            values.append(watermark)
        if term or category or place != "all":
            total = db.execute("SELECT count(*) FROM entries WHERE " + " AND ".join(where), values).fetchone()[0]
        else:
            total = db.execute("SELECT n FROM counts WHERE yr=? AND mo=? AND dy=?", dates).fetchone()
            total = total[0] if total else 0
            if view:
                hidden = " AND ".join([*where[:-1], "seq IN (" + _HIDDEN + ")"])
                total -= db.execute("SELECT count(*) FROM entries WHERE " + hidden, values).fetchone()[0]
        cap = current
        if cursor:
            cap, anchor = cursor
            filters = "".join(" AND "+part for part in where)
            key = db.execute(
                "SELECT yr,minute,packet,pos FROM entries WHERE seq=?"+filters, (anchor,*values)
            ).fetchone()
            if not key or cap > current:
                raise ValueError("expired journal cursor")
            if cap < current:
                # Exclude arrivals since the first page of this filtered view.
                total -= db.execute(
                    "SELECT count(*) FROM entries NOT INDEXED WHERE seq>?"+filters, (cap,*values)
                ).fetchone()[0]
                where.append("seq<=?")
                values.append(cap)
        if cursor and not jump:
            op = ">" if forward else "<"
            if dates[0]:
                where.append(f"(minute,packet,pos){op}(?,?,?)")
                values.extend(key[1:])
            else:
                where.append(f"(yr,minute,packet,pos){op}(?,?,?,?)")
                values.extend(key)
        direction = " ASC" if forward else " DESC"
        order = ",".join(col+direction for col in ("yr","minute","packet","pos"))
        clause = " WHERE "+" AND ".join(where) if where else ""
        page = min(int(params.get("page", "1")), max(1, (total + PAGE_SIZE - 1) // PAGE_SIZE))
        offset = (page - 1) * PAGE_SIZE
        rows = db.execute(
            "SELECT seq,minute,body,packet FROM entries"+clause+" ORDER BY "+order+" LIMIT ? OFFSET ?",
            (*values,PAGE_SIZE+1,offset),
        ).fetchall()
        if watch:
            highlight = _highlight(db, watch, current)
    more = len(rows) > PAGE_SIZE
    rows = rows[:PAGE_SIZE]
    if forward:
        rows.reverse()

    def token(row):
        return f"{cap}.{row[0]}.{signature}"

    has_newer = more if forward else page > 1 or "before" in params
    return {
        "events": [list(row[1:]) for row in rows],
        "older": token(rows[-1]) if rows and (forward or more) else None,
        "newer": token(rows[0]) if rows and has_newer else None,
        "total": total,
        "years": [first[0],last[0]] if first else [1,1],
        **({"highlight": highlight} if watch else {}),
        **({"page": page} if jump else {}),
    }
