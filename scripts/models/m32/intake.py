"""复制六款工厂拍摄原件并核对内容，生成的照片、视频和工作索引只在本机保存。"""
import argparse
from hashlib import file_digest
from pathlib import Path
import json
import shutil

ROOT = Path(__file__).resolve().parents[3]
WORK = ROOT / "data-import/local/M32"
GROUPS = ("02", "03", "04", "05", "07", "08")

def checksum(path):
    with path.open("rb") as infile:
        return file_digest(infile, "sha256").hexdigest()

def intake(source):
    entries = []
    folders = {folder.name[:2]: folder for folder in source.iterdir() if folder.is_dir()}
    for group in GROUPS:
        folder = folders[group]
        files = sorted((p for p in folder.rglob("*") if p.is_file()), key=lambda p:p.relative_to(folder).as_posix())
        for number, original in enumerate(files, 1):
            dest = WORK / "source" / original.relative_to(source)
            dest.parent.mkdir(parents=True,exist_ok=True)
            digest = checksum(original)
            if not dest.exists() or checksum(dest) != digest:
                shutil.copyfile(original,dest)
            if checksum(dest) != digest:
                raise OSError(f"文件复制不完整：{dest}")
            entries.append(dict(id=f"{group}-{number:02}", group=group, source=str(original),
                                file=dest.relative_to(ROOT).as_posix(), sha256=digest, bytes=dest.stat().st_size))
    (WORK/"index.json").write_text(json.dumps(entries,ensure_ascii=False,indent=2),encoding="utf8")

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("source",type=Path,help="工厂六个子文件夹所在位置")
    intake(parser.parse_args().source)
