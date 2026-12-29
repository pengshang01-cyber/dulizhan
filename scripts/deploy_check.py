"""合并到 main 以后，等正式网站换成新版本。只读取公开页面，只需要 Python 标准库。"""

import json
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from deploy_pages import check_pages
from site_health import ROOT, request

# 平时合并后 4–5 分钟能换好。前面有预览在排队时会慢一些，所以多等一阵。
WAIT_MINUTES = 25
EVERY_SECONDS = 30
BEIJING = timezone(timedelta(hours=8))


def live_version(origin, get=request):
    """读正式网站的版本记录，返回（记录，读不到的原因）。"""
    url = f"{origin.rstrip('/')}/version.json?t={int(time.time())}"
    try:
        status, _, _, text, _ = get(url, urlsplit(origin))
        if status == 404:
            return None, "正式网站上还没有版本记录"
        if status != 200:
            return None, f"正式网站没有正常回应（HTTP {status}）"
    except (OSError, ValueError) as error:
        return None, f"正式网站连不上（{error}）"
    try:
        record = json.loads(text)
        if re.fullmatch(r"[0-9a-f]{40}", record["commit"]):
            return record, None
    except (KeyError, TypeError, ValueError):
        pass
    return None, "正式网站的版本记录读不懂"


def wait_for(origin, commit, get=request, clock=time.monotonic, sleep=time.sleep):
    """一直等到正式网站换成 commit，或者等够时间。返回（换好了吗，最后读到的记录，原因）。"""
    deadline = clock() + WAIT_MINUTES * 60
    while True:
        record, problem = live_version(origin, get)
        if record and record["commit"] == commit:
            return True, record, None
        if clock() >= deadline:
            return False, record, problem
        sleep(EVERY_SECONDS)


def describe(message, commit):
    """把提交说明变成人看得懂的一句，例如：第 94 号（M79: 三款上网站）。"""
    lines = [line.strip() for line in message.splitlines() if line.strip()]
    first = lines[0] if lines else ""
    merged = re.match(r"Merge pull request #(\d+)\b", first)
    if merged:
        title = f"（{lines[1]}）" if len(lines) > 1 else ""
        return f"第 {merged[1]} 号{title}，版本 {commit[:8]}"
    return f"{first}，版本 {commit[:8]}" if first else f"版本 {commit[:8]}"


def built_at(record):
    try:
        moment = datetime.fromisoformat(record["builtAt"].replace("Z", "+00:00"))
        return moment.astimezone(BEIJING).strftime("%Y-%m-%d %H:%M")
    except (KeyError, AttributeError, ValueError):
        return "时间不明"


def report(ok, record, problem, name, origin, errors=None):
    if errors:
        return "\n".join([
            "## 新版本已上线，但页面核对没有通过", "",
            f"现在是 {name}。以下页面或网站地图需要检查。", "",
            *(f"- {error}" for error in errors), "",
            "请先打开列出的网址，检查页面、标题、询价栏或地图。若改过标题，也请同步核对用的文字。",
            "下一次上线核对通过后，这张单子会自动关闭。",
        ])
    if ok:
        return "\n".join([
            "## 正式网站已经更新",
            "",
            f"现在是 {name}，北京时间 {built_at(record)} 生成。",
            "英文、简体中文、阿拉伯语的首页、纸碗分类、寿司盒、联系页及网站地图均通过核对。",
        ])
    if record:
        head = "## 合并了，但正式网站还没有更新"
        now = f"正式网站现在是旧版本 {record['commit'][:8]}，北京时间 {built_at(record)} 生成。网站照常能打开，只是新内容没上去。"
    else:
        head = "## 合并以后，正式网站查不到新版本"
        now = f"{problem}。请先用手机打开 {origin} 看看能不能正常访问。"
    return "\n".join([
        head,
        "",
        f"应该上线的是 {name}。合并后等了 {WAIT_MINUTES} 分钟，还没等到。",
        "",
        now,
        "",
        "**怎么办：** 把这封邮件的内容发给 Codex，让它查清这一次为什么没有生成成功，修好再推送。",
        "网站更新成功以后，这张单子会自动关掉。",
    ])


def main():
    commit = sys.argv[1]
    output = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    origin = json.loads((ROOT / "src/data/site.json").read_text(encoding="utf-8"))["domain"]
    message = subprocess.run(
        ["git", "log", "-1", "--format=%B", commit], cwd=ROOT,
        capture_output=True, text=True, encoding="utf-8", check=False,
    ).stdout
    ok, record, problem = wait_for(origin, commit)
    errors = check_pages(origin) if ok else []
    text = report(ok, record, problem, describe(message, commit), origin, errors)
    print(text)
    if output:
        output.write_text(text + "\n", encoding="utf-8")
    return int(not ok or bool(errors))


if __name__ == "__main__":
    sys.exit(main())
