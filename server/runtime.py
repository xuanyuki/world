"""Persist world inputs and seal a compressed replay for each observed 24 h."""
import gzip
import json
import os
from pathlib import Path
import secrets
import sqlite3
import time

from island_v3 import DAY, World, initial_life
from sim_clock import MINUTES_PER_VOLUME, minute_at, tick_at, volume_at
from metrics import minute


def _json(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


class Runtime:
    """Single writer. The web service may share the returned read-only snapshots."""

    def __init__(self, data_dir: Path, now: float | None = None):
        root = Path(data_dir)
        root.mkdir(parents=True, exist_ok=True)
        self._daily = root / "daily"
        self._daily.mkdir(exist_ok=True)
        self._db = sqlite3.connect(root / "world.sqlite3")
        try:
            self._open(now)
            self._restore()
        except Exception:
            self.close()
            raise

    def close(self):
        self._db.close()

    def _open(self, now):
        with self._db as db:
            db.execute("BEGIN IMMEDIATE")
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version == 0:
                if next(self._daily.glob("*.json.gz"), None):
                    raise ValueError("已有日卷但缺少世界数据库，请恢复同一份备份")
                db.execute("CREATE TABLE progress (id INTEGER PRIMARY KEY CHECK(id=1), "
                           "epoch_ms INTEGER NOT NULL, tick INTEGER NOT NULL)")
                db.execute("CREATE TABLE seeds (day INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
                db.execute("CREATE TABLE samples (minute INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
                epoch_ms = round((time.time() if now is None else now) * 1000)
                db.execute("INSERT INTO progress VALUES (1, ?, -1)", (epoch_ms,))
                db.execute("INSERT INTO seeds VALUES (0, ?)", (_json(initial_life()),))
            if version in (0, 1, 2, 3):
                # All pre-v4 databases used six ticks per real minute. Protect a
                # seal already written before an interrupted rollover commit.
                tick, = db.execute("SELECT tick FROM progress WHERE id=1").fetchone()
                day = max(0, tick // DAY)
                if (self._daily / f"{day:06d}.json.gz").exists():
                    tick = (day + 1) * DAY - 1
                if version < 3:
                    activate_at = (tick // 4 + 1) * 4
                    if version < 2:
                        db.execute("ALTER TABLE progress ADD COLUMN crew_from INTEGER NOT NULL DEFAULT 0")
                        db.execute("UPDATE progress SET crew_from=? WHERE id=1", (activate_at,))
                    db.execute("ALTER TABLE progress ADD COLUMN catch_from INTEGER NOT NULL DEFAULT 0")
                    db.execute("UPDATE progress SET catch_from=? WHERE id=1", (activate_at,))
                # Persist one future midnight aligned to both rates. A new world
                # starts at tick -1, so it adopts the minute-long date at tick 0.
                clock_from = (tick // 12 + 1) * 12
                db.execute("ALTER TABLE progress ADD COLUMN clock_from INTEGER NOT NULL DEFAULT 0")
                db.execute("UPDATE progress SET clock_from=? WHERE id=1", (clock_from,))
                db.execute("PRAGMA user_version = 4")
            elif version != 4:
                raise ValueError("无法读取此版本的世界数据库")
            self._epoch_ms, self.crew_from, self.catch_from, self.clock_from = db.execute(
                "SELECT epoch_ms, crew_from, catch_from, clock_from FROM progress WHERE id=1"
            ).fetchone()
            if type(self.clock_from) is not int or self.clock_from < 0 or self.clock_from % 12:
                raise ValueError("存档时钟切换刻无效")
            self.start = self._epoch_ms / 1000

    def _restore(self):
        # A seed includes the preceding volume's final ecology, resident memory
        # and town balances. Replay at most 1,440 observations on a restart.
        tick, = self._db.execute("SELECT tick FROM progress WHERE id=1").fetchone()
        day = max(0, volume_at(tick, self.clock_from))
        seed, = self._db.execute("SELECT payload FROM seeds WHERE day=?", (day,)).fetchone()
        world = World(self.start, day, json.loads(seed), clock_from=self.clock_from,
                      crew_from=self.crew_from, catch_from=self.catch_from)
        rows = self._db.execute(
            "SELECT payload FROM samples WHERE minute BETWEEN ? AND ? ORDER BY minute",
            (day * MINUTES_PER_VOLUME, minute_at(tick, self.clock_from)),
        )
        minutes = []
        for payload, in rows:
            row = json.loads(payload)
            world.advance(row, tick)
            minutes.append(minute(row))
        if world.tick != tick or world.rows != len(minutes):
            raise ValueError("当前世界与保存的采样不一致")
        self._world = world
        self._minutes = minutes
        self._snapshot = None

    def _packet(self, status="running"):
        packet = self._world.packet(status)
        packet["minutes"] = self._minutes.copy()
        return packet

    def _seal(self):
        """Publish before changing the active seed. Retries never replace history."""
        archive = self._daily / f"{self._world.day:06d}.json.gz"
        raw = _json(self._packet("completed")).encode("utf-8")
        if archive.exists():
            if gzip.decompress(archive.read_bytes()) != raw:
                raise ValueError(f"{archive.name} 与重新演算的数据不一致，已保留原件")
            return
        tmp = archive.with_suffix(".gz.part")
        with tmp.open("wb") as stream:
            stream.write(gzip.compress(raw, compresslevel=6, mtime=0))
            stream.flush()
            os.fsync(stream.fileno())
        if gzip.decompress(tmp.read_bytes()) != raw:
            raise ValueError(f"{archive.name} 分卷校验失败")
        tmp.replace(archive)
        if os.name == "posix":
            directory = os.open(self._daily, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)

    def _advance(self, target, row):
        world = self._world
        if world.current is not None:
            # Finish only the previously sampled minute. Unsampled whole
            # minutes stay empty across downtime at either clock rate.
            world.advance(world.current, target, publish=True)
        if row is None:
            return
        day = volume_at(target, self.clock_from)
        if day != world.day:
            if world.rows:
                self._seal()
            seed = dict(world.life, entropy=secrets.randbits(64))
            self._db.execute("INSERT INTO seeds VALUES (?, ?)", (day, _json(seed)))
            self._world = world = World(self.start, day, seed, clock_from=self.clock_from,
                                        crew_from=self.crew_from, catch_from=self.catch_from)
            self._minutes = []
        self._db.execute("INSERT INTO samples VALUES (?, ?)", (row["minute"], _json(row)))
        world.advance(row, target, publish=True)
        self._minutes.append(minute(row))

    def step(self, now: float, sampler) -> dict:
        """Advance to the wall clock, sampling once per observed UTC minute offset."""
        elapsed_ms = round(now * 1000) - self._epoch_ms
        target = tick_at(elapsed_ms / 1000, self.clock_from)
        if self._world is None:
            self._restore()
        previous = self._world.tick
        if target > previous:
            row = None
            current_minute = minute_at(target, self.clock_from)
            if current_minute > minute_at(previous, self.clock_from):
                row = sampler.sample(now)
                row.update(minute=current_minute, elapsed_s=elapsed_ms / 1000)
            try:
                with self._db as db:
                    changed = db.execute("UPDATE progress SET tick=? WHERE id=1 AND tick=?",
                                         (target, previous))
                    if changed.rowcount != 1:
                        raise RuntimeError("此数据卷正由另一个演算进程更新")
                    self._advance(target, row)
                self._snapshot = None
            except Exception:
                # Discard any changes made to the in-memory simulation before
                # a failed commit. The next call retries from durable inputs.
                self._world = None
                raise
        if self._world.current is None:
            raise ValueError("当前时钟早于世界起点")
        if self._snapshot is None:
            self._snapshot = self._packet()
        return self._snapshot
