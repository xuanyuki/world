"""Bounded guest-variable transport shared by the island and its local viewer."""
import base64
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import re
import subprocess
import time
import zlib


MAX_PART = 62000
MAX_PARTS = 8
MAX_RAW = 2097152
_MARK = "__tide_split__"
_FIELDS = {_MARK, "tag", "bank", "count", "size", "sha256"}
_banks = OrderedDict()


def _tag(tag):
    # Reserve the double underscore for derived names. The sender's manifest
    # cannot direct the reader to an unrelated guest variable.
    if (not isinstance(tag, str) or len(tag) > 32 or "__" in tag or
            not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", tag)):
        raise ValueError("VMware 数据通道名异常")


def _width(size, count):
    # Balanced, base64-aligned pieces avoid a very short final variable.
    return (size + 4*count - 1) // (4*count) * 4


def publish(tag, value, write, read=None):
    """Commit a pre-encoded packet. Optional read(tag) returns bytes or None/KeyError if absent."""
    _tag(tag)
    if (not isinstance(value, str) or not 0 < len(value) <= MAX_PART*MAX_PARTS
            or len(value) % 4 or not value.isascii()):
        raise ValueError("VMware 数据包长度或编码异常")
    if len(value) <= MAX_PART:
        write(tag, value)
        return
    # Recover only the committed header after restart, never the payload pieces.
    previous = _banks.get(tag)
    if previous is None and read is not None:
        header = _get(read, tag, optional=True)
        if header is not None:
            previous = _manifest_bank(tag, _decode(header))
    bank = 0 if previous is None else 1 - previous
    size = len(value)
    count = (size + MAX_PART - 1) // MAX_PART
    width = _width(size, count)
    manifest = {_MARK: 1, "tag": tag, "bank": bank, "count": count, "size": size,
                "sha256": hashlib.sha256(value.encode("ascii")).hexdigest()}
    header = base64.b64encode(zlib.compress(json.dumps(manifest, separators=(",", ":")).encode()))
    for i in range(count):
        write(f"{tag}__p{bank}_{i}", value[i*width:(i+1)*width])
    # A timeout might occur after the header was committed. Re-read on retry.
    if read is not None:
        _banks.pop(tag, None)
    write(tag, header.decode("ascii"))
    _banks[tag] = bank
    _banks.move_to_end(tag)
    if len(_banks) > 32:
        _banks.popitem(last=False)


def _decode(encoded):
    dec = zlib.decompressobj()
    data = dec.decompress(base64.b64decode(encoded, validate=True), MAX_RAW)
    if not dec.eof or dec.unused_data:
        raise ValueError("VMware 压缩数据不完整或超过上限")
    try:
        return json.loads(data)
    except RecursionError as exc:
        raise ValueError("VMware 数据嵌套过深") from exc


def _get(read, name, *, optional=False):
    try:
        data = read(name)
    except KeyError as exc:
        if optional:
            return None
        raise ValueError("VMware 数据包缺失") from exc
    if optional and data is None:
        return None
    if not isinstance(data, bytes) or not 0 < len(data) <= MAX_PART:
        raise ValueError("VMware 数据包长度异常")
    return data


def _manifest_bank(tag, obj):
    if not isinstance(obj, dict) or _MARK not in obj:
        return None
    if (set(obj) != _FIELDS or obj["tag"] != tag or
            any(type(obj[key]) is not int for key in (_MARK, "bank", "count", "size")) or
            obj[_MARK] != 1 or obj["bank"] not in (0, 1) or
            not isinstance(obj["sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", obj["sha256"])):
        raise ValueError("VMware 分包清单格式异常")
    size, count, bank = obj["size"], obj["count"], obj["bank"]
    if (not MAX_PART < size <= MAX_PART*MAX_PARTS or size % 4 or
            count != (size + MAX_PART - 1) // MAX_PART):
        raise ValueError("VMware 分包数量或长度异常")
    return bank


class ChangedSnapshot(ValueError):
    """The writer committed a new frame or the transferred bytes were damaged."""


def unpack(tag, read):
    """Decode one snapshot. The callback returns a stripped base64 bytestring."""
    _tag(tag)
    return _unpack(tag, read, _get(read, tag), map)[0]


def _unpack(tag, read, header, map_parts):
    obj = _decode(header)
    bank = _manifest_bank(tag, obj)
    if bank is None:
        return obj, None
    size, count = obj["size"], obj["count"]
    width = _width(size, count)

    def piece(i):
        part = _get(read, f"{tag}__p{bank}_{i}")
        if len(part) != min(width, size-i*width):
            raise ValueError("VMware 分段长度异常")
        return part

    # Ordered map must finish before the independent commit check below.
    packet = b"".join(map_parts(piece, range(count)))
    if hashlib.sha256(packet).hexdigest() != obj["sha256"] or _get(read, tag) != header:
        raise ChangedSnapshot("VMware 分包内容有误或读写跨帧")
    data = _decode(packet)
    if isinstance(data, dict) and _MARK in data:
        raise ValueError("VMware 数据包不能嵌套分包清单")
    return data, header


class SnapshotReader:
    """One collector per VM. Only independent pieces of a commit run concurrently."""

    def __init__(self, stop):
        self.stop = stop
        self.serial_until = 0.0
        self.last_world_header = None

    def _parts(self, piece, indices):
        if time.monotonic() < self.serial_until:
            return list(map(piece, indices))
        try:
            with ThreadPoolExecutor(max_workers=2, thread_name_prefix="world-part") as pool:
                # Finish, or drain, one pair before starting another.
                parts = []
                for i in range(0, len(indices), 2):
                    parts.extend(pool.map(piece, indices[i:i+2]))
                return parts
        except (OSError, subprocess.SubprocessError, RuntimeError) as exc:
            self.serial_until = time.monotonic() + 300
            if isinstance(exc, RuntimeError):
                raise OSError("无法启动分包读取线程") from exc
            raise

    def receive(self, tag, read):
        if tag not in ("World", "Prior"):
            return unpack(tag, read)
        header = _get(read, tag)
        if tag == "World":
            # A scheduled poll can beat the guest's commit. Only use the last
            # validated manifest as a hint. Never reuse any snapshot contents.
            for _ in range(3):
                if header != self.last_world_header:
                    break
                if self.stop.wait(.09):
                    raise InterruptedError("宿主正在关停")
                header = _get(read, tag)
        try:
            data, verified = _unpack(tag, read, header, self._parts)
        except ChangedSnapshot:
            # Discard the entire attempt. Even the final header must be fresh.
            data, verified = _unpack(tag, read, _get(read, tag), map)
        if tag == "World":
            self.last_world_header = verified
        return data
