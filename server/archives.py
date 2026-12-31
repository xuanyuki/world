"""Combine two adjacent volumes for the rolling view and index event text."""
from contextlib import closing
import gzip
import json
import logging
import shutil
import sqlite3
import time

import journal_index
from island_v3 import SPEED
from sim_clock import minute_at, rolling_cutoff, volume_at, volume_tick


def validate_town(obj, last):
    start, rows, trips = obj.get('servicesFrom'), obj.get('services'), obj.get('visits')
    if (type(start) is not int or start%4 or not obj.get('harborFrom',last+1)<=start<=last
            or not isinstance(rows,list) or not isinstance(trips,list) or len(trips)>len(rows)):
        raise ValueError('公共设施启用时间或记录数异常')
    dates=[r[0] for r in obj['harbor'] if r[0]>=start]
    if len(dates)!=len(rows):
        raise ValueError('公共设施缺少日账')
    prior=None
    for k,r in zip(dates,rows):
        if (not isinstance(r,list) or len(r)!=8 or not all(type(v) is int for v in r)
                or r[0]!=k or abs(r[1]) not in (1,2) or abs(r[2])>1 or abs(r[3])>1
                or not (0<=r[4]<=7 and 0<=r[5]<=3 and 0<=r[6]<=96 and 0<=r[7]<=4)
                or prior and prior[5]+r[7]!=r[4]+r[5]):
            raise ValueError('公共设施或接诊记录异常')
        prior=r
    by_day=dict(zip(dates,rows))
    busy={(p['at'],int(p['kind']=='fisher')) for p in obj.get('people',[])}
    last_trip=-4
    for t in trips:
        if not isinstance(t,list) or len(t)!=6 or not all(type(v) is int for v in t):
            raise ValueError('渡船行程格式异常')
        k,src,dst,person,why,token=t
        if (k not in by_day or k<last_trip+4 or src not in (0,1) or dst not in (0,1,2) or src==dst
                or person not in (0,1,2) or (person==2)!=(src==1) or why not in range(6)
                or not 2<=token<=65535 or (k,person) in busy or dst==0 and (k,token&1) in busy
                or (why==4)!=(dst==2) or why in (0,2) and dst!=1
                or why==2 and (by_day[k][1]<0 or not by_day[k][4] or not by_day[k][7] or by_day[k][5])):
            raise ValueError('渡船行程与当日排班不符')
        last_trip=k


def combined(today, prior, days):
    p = dict(today, days=days)
    if not prior or prior['day']+1!=today['day']:
        return p
    clock = today.get('clockFrom')
    newest = round(today['frames'][-1][0] * SPEED)
    cutoff = rolling_cutoff(newest, clock)
    cutoff_minute = minute_at(newest, clock) - 1440
    p['frames']=[f for f in prior['frames'] if round(f[0]*SPEED)>cutoff]+today['frames']
    p['events']=[e for e in prior['events'] if round(e[0]*SPEED)>cutoff]+today['events']
    # Compare minute buckets, not sub-second scheduling delays at the boundary.
    p['minutes']=[r for r in prior['minutes']
                  if int((r[0]-today['start']+.005)//60)>cutoff_minute]+today['minutes']
    for key in ('episodes','animals','shows','vessels'):
        p[key]=list({(e['at'],e.get('kind')):e for e in prior.get(key,[])+today.get(key,[])
                     if e['until']>cutoff}.values())
    if 'peopleFrom' in today:
        p['people'] = [e for e in prior.get('people',[]) if e['until']>cutoff
                       or 'prep' in e and e['prep']['forTick']+4>cutoff] + today['people']
    if 'mindFrom' in today:
        p['decisions'] = [r for r in prior.get('decisions',[]) if r[0]+4>cutoff] + today['decisions']
    for key in ('meals', 'routines', 'prepResults'):
        if key in today:
            p[key] = [r for r in prior.get(key,[]) if r[0]+4>cutoff] + today[key]
    if 'harborFrom' in today:
        p['harbor'] = [r for r in prior.get('harbor',[]) if r[0]+4>cutoff] + today['harbor']
    if 'servicesFrom' in today:
        for key in ('services','visits'):
            p[key] = [r for r in prior.get(key,[]) if r[0]+4>cutoff] + today[key]
    for key,records in (
        ('climate',prior.get('climate',[])+today.get('climate',[])),
        ('history',prior['habitat'].get('history',[])+[[volume_tick(today['day'], clock), today['habitat']['builds']]]
                   +today['habitat'].get('history',[]))
    ):
        # A departure at the cutoff can still be visible in the next frame.
        # Keep its preceding inventory too, so the viewer knows what left.
        first=next((i for i,r in enumerate(records) if r[0]>cutoff),len(records))
        retained=records[max(0,first-(2 if key=='history' else 1)):]
        if key=='history':
            p['habitat']=dict(prior['habitat'],history=retained)
        else:
            p[key]=retained
    p['samples']=len(p['minutes'])
    p['minDisk']=min((r[4] for r in p['minutes'] if r[4] is not None), default=None)
    p['maxMem']=max((r[2] for r in p['minutes'] if r[2] is not None), default=None)
    cpus=[r[1] for r in p['minutes'] if r[1] is not None]
    p['peak']=max(cpus, default=None)
    p['avg']=round(sum(cpus)/len(cpus),3) if cpus else None
    return p


class Archives:
    def __init__(self, root):
        self.root = root
        self.folder = root / "daily"
        self.journal = root / "journal.sqlite3"
        self.days = []
        self.day = self.prior = self.indexed = None

    def read(self, day):
        with gzip.open(self.folder / f"{day:06d}.json.gz", "rt", encoding="utf-8") as f:
            packet = json.load(f)
        if packet["day"] != day or packet["status"] != "completed":
            raise ValueError("历史卷与日期不符")
        return packet

    def publish(self, today):
        day = today["day"]
        if day != self.day:
            paths = self.folder.glob("[0-9]" * 6 + ".json.gz")
            self.days = sorted(int(p.name[:6]) for p in paths if int(p.name[:6]) < day)
            self.prior = self.read(day - 1) if day - 1 in self.days else None
            # A shutdown between sealing the last tick and indexing its events
            # can leave an already-indexed day one or more events short.
            missing = set(self.days) - journal_index.indexed_days(self.journal)
            if self.days:
                missing.add(self.days[-1])
            for number in sorted(missing):
                packet = self.prior if number == day - 1 else self.read(number)
                journal_index.sync(self.journal, packet)
            self.day = day
        key = day, today["events"]
        if self.indexed != key:
            journal_index.sync(self.journal, today)
            self.indexed = key
        return combined(today, self.prior, self.days)

    def query(self, params, view):
        result = journal_index.query(self.journal, params)
        result.update(start=view["start"], day=view["day"], days=view["days"])
        if "clockFrom" in view:
            result["clockFrom"] = view["clockFrom"]
        return result

    def health(self, view):
        now = time.time()
        tick = round(view["frames"][-1][0] * SPEED)
        day = view["day"]
        issues = []
        if view["status"] != "running" or not -30 <= now - view["last"] <= 90:
            issues.append("演算未更新")
        minutes = view["minutes"]
        if not minutes or now - minutes[-1][0] > 135:
            issues.append("分钟采样未更新")
        stamps = [int((r[0] - view["start"] + .005) // 60) for r in minutes]
        if any(a >= b for a, b in zip(stamps, stamps[1:])):
            issues.append("采样时间重复或错序")
        # A restart can legitimately leave unobserved dates in the window.
        # Report gaps separately from readiness and consistency failures.
        clock = view.get("clockFrom")
        newest = minute_at(tick, clock)
        lower = max(0, newest - 1439)
        present = sum(lower <= m <= newest for m in stamps)
        first = max(view.get("harborFrom", 0), (rolling_cutoff(tick, clock) // 4 + 1) * 4)
        days = [r[0] for r in view["harbor"] if first <= r[0] <= tick]
        if len(set(days)) != len(days):
            issues.append("群岛日账重复")
        try:
            validate_town(view, tick)
        except ValueError as exc:
            issues.append(str(exc))
        journal = sum(volume_at(round(m * SPEED), clock) == day for m, _ in view["events"])
        indexed = None
        try:
            uri = self.journal.as_uri() + "?mode=ro"
            with closing(sqlite3.connect(uri, uri=True, timeout=1)) as db:
                indexed = db.execute("SELECT COUNT(*) FROM entries WHERE packet=?", (day,)).fetchone()[0]
        except sqlite3.Error:
            logging.exception("守塔日志索引检查失败")
        if indexed != journal:
            issues.append("守塔日志索引待同步")
        disk = shutil.disk_usage(self.root).free // 1048576
        if disk < 1024:
            issues.append("数据卷可用空间不足 1 GiB")
        return dict(ok=not issues, checked=round(now, 3), last=view["last"], tick=tick, day=day,
                    minutes=present, missingMinutes=newest + 1 - lower - present,
                    islandDays=len(days), missingDays=(tick - first) // 4 + 1 - len(days),
                    townDays=len(view["services"]), crossings=len(view["visits"]),
                    journal=journal, indexed=indexed, freeMiB=disk, issues=issues)
