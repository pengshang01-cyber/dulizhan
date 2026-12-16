"""每周用公开的只读请求检查正式网站。只需要 Python 标准库。"""

import json
import socket
import ssl
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urldefrag, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
CERT_WARNING_DAYS = 21
DOCUMENT_WARNING_DAYS = 60
MAX_TEXT = 5 * 1024 * 1024
TIMEOUT = 12


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.links = []
        self.base = None

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if fields.get("id"):
            self.ids.add(fields["id"])
        if tag == "a" and fields.get("name"):
            self.ids.add(fields["name"])
        if tag in ("a", "area") and fields.get("href"):
            self.links.append(fields["href"])
        if tag == "base" and fields.get("href") and self.base is None:
            self.base = fields["href"]


class SiteRedirects(HTTPRedirectHandler):
    def __init__(self, origin):
        super().__init__()
        self.origin = origin

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not internal(newurl, self.origin):
            raise ValueError("站内网址跳到了其他网站")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def internal(url, origin):
    parsed = urlsplit(url)
    return (parsed.scheme, parsed.netloc) == (origin.scheme, origin.netloc)


def request(url, origin):
    # 表单只做 GET 探测。响应为文件时仅读取响应头，避免下载目录和模型。
    opener = build_opener(SiteRedirects(origin))
    req = Request(url, headers={"User-Agent": "JunbeiliSiteHealth/1.0"})
    for attempt in range(2):
        try:
            try:
                result = opener.open(req, timeout=TIMEOUT)
            except HTTPError as error:
                result = error
            with result:
                status = result.status
                if attempt == 0 and status in (429, 502, 503, 504):
                    time.sleep(1)
                    continue
                mime = result.headers.get_content_type()
                text = ""
                if mime in ("text/html", "text/xml", "application/xml", "application/json") or urlsplit(url).path.endswith(".xml"):
                    raw = result.read(MAX_TEXT + 1)
                    if len(raw) > MAX_TEXT:
                        raise ValueError("网页或网站地图太大，请检查服务器返回的文件")
                    text = raw.decode(result.headers.get_content_charset() or "utf-8", "replace")
                return status, mime, result.url, text, result.headers
        except (URLError, TimeoutError, ConnectionError):
            if attempt:
                raise
            time.sleep(1)


def certificate_days(host):
    context = ssl.create_default_context()
    with socket.create_connection((host, 443), timeout=TIMEOUT) as connection:
        with context.wrap_socket(connection, server_hostname=host) as secure:
            expires = ssl.cert_time_to_seconds(secure.getpeercert()["notAfter"])
    return int((expires - time.time()) // 86400)


def live_categories():
    visible = set()
    for file in (ROOT / "src/content/products").glob("*.json"):
        product = json.loads(file.read_text(encoding="utf-8"))
        if not product.get("draft", False):
            visible.add(product["category"].removesuffix(".json"))
    return sorted(visible)


def audit(origin, categories, get=request, cert=certificate_days, *, documents=(), today=None):
    parsed = urlsplit(origin)
    if parsed.scheme != "https" or not parsed.hostname or parsed.path not in ("", "/"):
        raise ValueError("请在网站资料中填写完整的 HTTPS 正式域名")
    base = origin.rstrip("/") + "/"
    problems = []
    summary = []

    def issue(url, cause, remedy, source=None):
        where = f"（入口 {source}）" if source else ""
        problems.append(f"- `{url}` {cause}{where}。{remedy}")

    today = today or datetime.now(timezone(timedelta(hours=8))).date()
    for doc in documents:
        if doc["kind"] != "certificate":
            continue
        days_left = (date.fromisoformat(doc["validUntil"]) - today).days
        if 0 <= days_left <= DOCUMENT_WARNING_DAYS:
            name = doc["name"]["zh"]
            when = "今天到期，页面已隐藏" if days_left == 0 else f"还有 {days_left} 天到期"
            issue(base + "zh/about/#certificates",
                  f"证书 60 天内到期｜{name}（{doc['number']}）{when}，到期日 {doc['validUntil']}",
                  "请联系工厂核对续期情况，收到新证后更新网站资料和首页预览图。")

    try:
        days = cert(parsed.hostname)
        summary.append(f"HTTPS 证书还剩 {days} 天。")
        if days < CERT_WARNING_DAYS:
            issue(base, "证书即将到期", "到 Cloudflare 的 SSL/TLS 查看证书签发和自动续期状态。")
    except (OSError, ValueError) as error:
        issue(base, f"证书连接失败（{error}）", "检查域名解析以及 Cloudflare 的边缘证书。")

    api = urljoin(base, "api/inquiry")
    try:
        status, mime, _, text, headers = get(api, parsed)
        payload = json.loads(text) if mime == "application/json" else {}
        if status != 405 or "POST" not in headers.get("Allow", "").upper().split(",") or not isinstance(payload, dict) or payload.get("code") != "method_not_allowed":
            issue(api, f"询盘入口没有返回预期提示（HTTP {status}）", "检查 Worker 是否已部署、/api/inquiry 是否先交给 Worker。")
        else:
            summary.append("询盘入口能回应，只读请求收到预期的 405。")
    except (OSError, ValueError) as error:
        issue(api, f"询盘入口检查失败（{error}）", "检查 Worker 的路由和最近一次部署。")

    required = {base, urljoin(base, "zh/")}
    for category in categories:
        for lang in ("", "zh/"):
            required.add(urljoin(base, f"{lang}products/{category}/"))
    sitemap_queue = {urljoin(base, "sitemap-index.xml")}
    maps = set()
    seeds = set(required)
    while sitemap_queue:
        url = sitemap_queue.pop()
        if url in maps:
            continue
        maps.add(url)
        try:
            status, _, _, text, _ = get(url, parsed)
            if status != 200:
                raise ValueError(f"HTTP {status}")
            root = ElementTree.fromstring(text)
            kind = root.tag.split("}")[-1]
            entry = {"sitemapindex": "sitemap", "urlset": "url"}.get(kind)
            if not entry:
                raise ValueError("返回内容不是网站地图")
            locations = [loc.text.strip() for loc in root.findall(f"./{{*}}{entry}/{{*}}loc") if loc.text and loc.text.strip()]
            if not locations:
                raise ValueError("网站地图没有地址")
            if any(not internal(loc, parsed) for loc in locations):
                raise ValueError("地图中含有其他域名")
            if kind == "sitemapindex":
                sitemap_queue.update(locations)
            else:
                seeds.update(locations)
        except (OSError, ValueError, ElementTree.ParseError) as error:
            issue(url, f"网站地图无法使用（{error}）", "查看正式域名、收录开关和最近的构建输出，再重新部署。")

    # 从地图及导航递归检查；两个地方出现同一链接，只访问一次。
    pending = {url: None for url in seeds}
    visited = set()
    anchors = {}
    fragments = {}
    pages = 0

    def inspect(url):
        try:
            status, mime, final, text, _ = get(url, parsed)
            if not 200 <= status < 300:
                return None, final, f"HTTP {status}"
            if url in seeds and mime != "text/html":
                return None, final, "主要页面没有返回 HTML 网页"
            if mime != "text/html":
                return None, final, None
            html = Links()
            html.feed(text)
            return html, final, None
        except (OSError, ValueError) as error:
            return None, url, str(error)

    with ThreadPoolExecutor(max_workers=4) as pool:
        while pending:
            batch, pending = pending, {}
            visited.update(batch)
            for url, (html, final, error) in zip(batch, pool.map(inspect, batch)):
                if error:
                    issue(url, f"打不开（{error}）", "检查页面是否已发布，修正入口里的链接，重新部署。", batch[url])
                    continue
                if html is None:
                    continue
                pages += 1
                anchors[url] = html.ids
                document_base = urljoin(final, html.base or "")
                for href in html.links:
                    try:
                        link, fragment = urldefrag(urljoin(document_base, href))
                        if not internal(link, parsed):
                            continue
                    except ValueError:
                        issue(href, "网址写法有误", "修正入口里的网址后重新部署。", url)
                        continue
                    if link not in visited:
                        pending.setdefault(link, url)
                    if fragment:
                        fragments.setdefault((link, unquote(fragment).split(":~:text=")[0]), url)
    for (url, anchor), source in fragments.items():
        if anchor and anchor.lower() != "top" and url in anchors and anchor not in anchors[url]:
            issue(f"{url}#{anchor}", "页面上找不到链接指向的位置", "核对页面里的小节和链接末尾的名称。", source)

    summary.append(f"核对 {len(categories)} 个在售分类的中英文页面，访问 {len(visited)} 个站内地址，读到 {pages} 个网页，检查 {len(maps)} 个网站地图文件。")
    return summary, problems


def main():
    output = Path(sys.argv[1]) if len(sys.argv) == 2 else None
    site = json.loads((ROOT / "src/data/site.json").read_text(encoding="utf-8"))
    summary, problems = audit(site["domain"], live_categories(), documents=site.get("certificates", []))
    lines = ["## 网站体检", "", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "", *summary, "", f"发现 {len(problems)} 处问题。", *problems]
    report = "\n".join(lines)
    print(report)
    if output:
        # 完整结果保存在运行日志中；Issue 正文有长度限制。
        if len(report) > 48000:
            report = report[:48000].rsplit("\n", 1)[0] + "\n\n其余问题见完整运行日志。"
        output.write_text(report + "\n", encoding="utf-8")
    return int(bool(problems))


if __name__ == "__main__":
    sys.exit(main())
