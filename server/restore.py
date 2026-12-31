"""Copy a stopped world's backup into a new empty Compose volume."""
from contextlib import closing
from pathlib import Path
import shutil
import sqlite3


def restore(source, target):
    if any(target.iterdir()):
        raise ValueError("目标卷已有内容，请使用新的 Compose 项目名和空卷")
    db_path = source / "world.sqlite3"
    if not db_path.is_file() or any(p.is_symlink() for p in source.rglob("*")):
        raise ValueError("请选择包含 world.sqlite3 的备份目录，且目录内不得含符号链接")
    with closing(sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True)) as db:
        if db.execute("PRAGMA quick_check").fetchone() != ("ok",):
            raise ValueError("备份未通过 SQLite 检查")
        progress = db.execute("SELECT tick FROM progress WHERE id=1").fetchone()
        if not progress:
            raise ValueError("备份缺少演算进度")
    for path in source.rglob("*"):
        to = target / path.relative_to(source)
        if path.is_dir():
            to.mkdir(exist_ok=True)
        elif path.is_file():
            to.parent.mkdir(parents=True, exist_ok=True)
            with path.open("rb") as src, to.open("xb") as dest:
                shutil.copyfileobj(src, dest)
    print(f"已恢复备份，保存进度为第 {progress[0]} 刻")


if __name__ == "__main__":
    restore(Path("/backup"), Path("/data"))
