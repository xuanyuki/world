"""Read container metrics without agents, elevated privileges or host mounts.

The summary CPU, memory and block I/O prefer cgroup v2. Per-core CPU, load and
I/O wait are Linux kernel statistics. Preserve missing measurements as null.
"""
import os
from pathlib import Path
import shutil
import time


PROC = Path("/proc")
SYS = Path("/sys")
MIB = 1 << 20
COLUMNS = (
    "epoch", "cpu_pct", "memory_mib", "load_1m", "free_disk_mib", "network_up",
    "rx_Bps", "tx_Bps", "core0_pct", "core1_pct", "read_Bps", "write_Bps",
    "available_mib", "swap_used_mib", "load_5m", "load_15m", "iowait_pct",
    "processes", "memory_total_mib", "fs_total_mib", "swap_total_mib",
)


def minute(row: dict) -> list:
    """The fixed-width numeric wire format shared by stats, replay and CSV."""
    return [row[key] for key in COLUMNS]


def _read(path):
    try:
        return path.read_text(encoding="ascii", errors="replace").strip()
    except OSError:
        return ""


def _integer(value):
    return int(value) if value.isdecimal() else None


def _fields(path):
    result = {}
    for line in _read(path).splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[1].isdecimal():
            result[parts[0].rstrip(":")] = int(parts[1])
    return result


def _cgroup():
    root = SYS / "fs/cgroup"
    for line in _read(PROC / "self/cgroup").splitlines():
        if line.startswith("0::/"):
            rel = Path(line[4:])
            if not rel.is_absolute() and ".." not in rel.parts and (root / rel).is_dir():
                return root / rel
    return root


def _cpu_capacity(group):
    try:
        cores = len(os.sched_getaffinity(0))
    except (AttributeError, OSError):
        cores = os.cpu_count() or 1
    limits = _read(group / "cpu.max").split()
    if len(limits) == 2 and all(_integer(x) for x in limits):
        return min(cores, int(limits[0]) / int(limits[1]))
    return cores


def _ticks():
    # Linux already counts guest ticks as part of user/nice time.
    ticks = {}
    for line in _read(PROC / "stat").splitlines():
        parts = line.split()
        if not parts or parts[0] not in ("cpu", "cpu0", "cpu1"):
            break
        if len(parts) >= 6 and all(x.isdecimal() for x in parts[1:9]):
            values = [int(x) for x in parts[1:9]]
            ticks[parts[0]] = sum(values), values[3] + values[4], values[4]
    return ticks


def _cpu_delta(ticks, previous, name):
    if name not in ticks or name not in previous:
        return None, None
    total, idle, wait = (a - b for a, b in zip(ticks[name], previous[name]))
    if total <= 0:
        return None, None
    busy = round(100 * (total - idle) / total, 2) if 0 <= idle <= total else None
    iowait = round(100 * wait / total, 2) if 0 <= wait <= total else None
    return busy, iowait


def _memory(group):
    mem = _fields(PROC / "meminfo")
    if not mem and os.name == "nt":
        # Optional local development on Windows, no third-party dependencies.
        import ctypes
        data = (ctypes.c_ulonglong * 8)()
        data[0] = ctypes.sizeof(data)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(data)):
            mem = {"MemTotal": data[1] // 1024, "MemAvailable": data[2] // 1024}

    def values(controller, capacity, remaining):
        used = _integer(_read(group / f"{controller}.current"))
        cap = _integer(_read(group / f"{controller}.max"))
        total = mem[capacity] * 1024 if capacity in mem else None
        free = mem[remaining] * 1024 if remaining in mem else None
        if used is None:
            if total is not None and free is not None:
                used = max(0, total - free)
        elif cap is not None:
            total = min(total, cap) if total is not None else cap
            left = max(0, cap - used)
            free = min(free, left) if free is not None else left
        return tuple(round(n / MIB, 1) if n is not None else None for n in (used, free, total))

    used, free, total = values("memory", "MemTotal", "MemAvailable")
    swap, _, swap_total = values("memory.swap", "SwapTotal", "SwapFree")
    return used, free, total, swap, swap_total


def _net():
    # Only collect aggregate byte counters in this network namespace.
    devices = {}
    states = set()
    for line in _read(PROC / "net/dev").splitlines():
        name, _, fields = line.strip().partition(":")
        parts = fields.split()
        if name == "lo" or len(parts) < 9 or not parts[0].isdecimal() or not parts[8].isdecimal():
            continue
        devices[name] = int(parts[0]), int(parts[8])
        states.add(_read(SYS / "class/net" / name / "operstate"))
    status = None
    if "up" in states:
        status = "up"
    elif states and states <= {"down", "lowerlayerdown", "notpresent", "dormant"}:
        status = "down"
    return status, devices


def _disk_io(group):
    devices = {}
    for line in _read(group / "io.stat").splitlines():
        name, _, fields = line.partition(" ")
        counts = dict(pair.split("=", 1) for pair in fields.split() if "=" in pair)
        if counts.get("rbytes", "").isdecimal() and counts.get("wbytes", "").isdecimal():
            devices[name] = int(counts["rbytes"]), int(counts["wbytes"])
    if not devices:
        io = _fields(PROC / "self/io")
        if "read_bytes" in io and "write_bytes" in io:
            devices["process"] = io["read_bytes"], io["write_bytes"]
    return devices


def _rates(current, previous, seconds):
    if not current or current.keys() != previous.keys():
        return None, None
    result = []
    for i in (0, 1):
        deltas = [pair[i] - previous[key][i] for key, pair in current.items()]
        result.append(round(sum(deltas) / seconds) if min(deltas) >= 0 else None)
    return result


class Sampler:
    """Keep separate rate baselines for archival (60 s) and live (2 s) reads."""

    def __init__(self, data_dir: Path, epoch: float | None = None):
        self.data_dir = Path(data_dir)
        self.epoch = epoch
        self.group = _cgroup()
        self._previous = {}

    def _sample(self, timestamp, interval):
        fs = shutil.disk_usage(self.data_dir)
        used, available, total, swap, swap_total = _memory(self.group)
        try:
            load, load5, load15 = (round(x, 3) for x in os.getloadavg())
        except (AttributeError, OSError):
            load = load5 = load15 = None
        try:
            with os.scandir(PROC) as entries:
                processes = sum(p.name.isdecimal() for p in entries)
        except OSError:
            processes = None
        ticks = _ticks()
        network, net = _net()
        io = _disk_io(self.group)
        capacity = _cpu_capacity(self.group)
        usage = _fields(self.group / "cpu.stat").get("usage_usec")
        source = "cgroup" if usage is not None else "kernel"
        if usage is None and "cpu" not in ticks:
            usage = time.process_time_ns() // 1000
            source = "process"
        before = self._previous.get(interval)
        self._previous[interval] = timestamp, ticks, net, io, source, usage, capacity
        cpu = core0 = core1 = wait = rx = tx = read = write = None
        if before and 0 < (seconds := timestamp - before[0]) <= interval * 1.5:
            _, old_ticks, old_net, old_io, old_source, old_usage, old_capacity = before
            kernel_cpu, wait = _cpu_delta(ticks, old_ticks, "cpu")
            core0, _ = _cpu_delta(ticks, old_ticks, "cpu0")
            core1, _ = _cpu_delta(ticks, old_ticks, "cpu1")
            if source == old_source and capacity == old_capacity:
                if source == "kernel":
                    cpu = kernel_cpu
                elif usage >= old_usage and capacity:
                    cpu = round(min(100, (usage - old_usage) / (seconds * capacity * 10000)), 2)
            rx, tx = _rates(net, old_net, seconds)
            read, write = _rates(io, old_io, seconds)
        # These two counters only supply entropy for deterministic world replay.
        cpu_total, cpu_idle, _ = ticks.get("cpu", (usage, 0, 0))
        return dict(
            epoch=timestamp, cpu_pct=cpu, memory_mib=used, load_1m=load, free_disk_mib=fs.free // MIB,
            network=network, network_up=int(network == "up") if network else None,
            rx_Bps=rx, tx_Bps=tx, core0_pct=core0, core1_pct=core1, read_Bps=read, write_Bps=write,
            available_mib=available, swap_used_mib=swap, load_5m=load5, load_15m=load15,
            iowait_pct=wait, processes=processes, memory_total_mib=total, fs_total_mib=fs.total // MIB,
            swap_total_mib=swap_total, cpu_total=cpu_total, cpu_idle=cpu_idle,
        )

    def sample(self, timestamp: float) -> dict:
        if self.epoch is None:
            self.epoch = timestamp
        elapsed = timestamp - self.epoch
        return dict(self._sample(timestamp, 60), minute=int(elapsed // 60), elapsed_s=elapsed)

    def fast_sample(self, timestamp: float) -> list:
        return minute(self._sample(timestamp, 2))
