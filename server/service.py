"""Run a single persistent simulation and serve its live and archived views."""
from contextlib import closing, contextmanager
import logging
import os
from pathlib import Path
import signal
import threading
import time

from archives import Archives
from dashboard import Dashboard
from island_v3 import SPEED
from sim_clock import elapsed_at
from metrics import Sampler
from runtime import Runtime


@contextmanager
def writer_lock(root):
    """Refuse a second writer when two containers share a data volume."""
    with (root / ".writer.lock").open("a+b") as lock:
        try:
            if os.name == "nt":
                import msvcrt
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise RuntimeError("无法锁定存档，请确认同一数据卷只有一个服务在写入") from exc
        yield


def run(root, bind, port, public_port, stop):
    root.mkdir(parents=True, exist_ok=True)
    with writer_lock(root), closing(Runtime(root)) as world:
        sampler = Sampler(root, world.start)
        with Dashboard((bind, port), Archives(root), public_port, Sampler(root, world.start)) as http:
            http.publish(world.step(time.time(), sampler))
            listener = threading.Thread(target=http.serve_forever, daemon=True)
            pulses = threading.Thread(target=http.sample_fast, daemon=True)
            listener.start()
            pulses.start()
            logging.info("潮汐岛已启动，端口 %d，当前第 %d 卷", http.server_port, http.state["day"] + 1)
            try:
                while not stop.is_set():
                    tick = round(http.state["frames"][-1][0] * SPEED)
                    due = world.start + elapsed_at(tick + 1, world.clock_from)
                    if stop.wait(max(0.05, min(15, due - time.time()))):
                        break
                    if not listener.is_alive() or not pulses.is_alive():
                        raise RuntimeError("观测线程意外退出")
                    if time.time() < due:
                        continue
                    previous = http.state["day"]
                    http.publish(world.step(time.time(), sampler))
                    if previous != http.state["day"]:
                        logging.info("已封存第 %d 卷", previous + 1)
            finally:
                http.stop()
                listener.join()
                pulses.join()
                logging.info("服务已停止，保留最新演算进度")


def main():
    logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO)
    stop = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    port = int(os.environ.get("WORLD_LISTEN_PORT", "8765"))
    public_port = int(os.environ.get("WORLD_PORT", port))
    if not (1 <= port <= 65535 and 1 <= public_port <= 65535):
        raise ValueError("端口应介于 1 和 65535 之间")
    root = Path(os.environ.get("WORLD_DATA", "data")).resolve()
    run(root, os.environ.get("WORLD_BIND", "0.0.0.0"), port, public_port, stop)


if __name__ == "__main__":
    main()
