"""版本对上以后，读三种语言的正文和同一份网站地图。不提交表单。"""

import re
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from site_health import request

PAGES = ("", "products/paper-bowls-trays/",
         "products/paper-bowls-trays/paper-sushi-boxes/", "contact/")
HEADINGS = {
    "en": ("", ("Baking cups", "paper bowls", "Paper Sushi Boxes", "Your Next Order")),
    "zh-Hans": ("zh/", ("烘焙纸杯", "纸碗定制", "寿司盒", "下一笔采购")),
    "ar": ("ar/", ("قوالب الخبز", "أوعية وصوانٍ ورقية", "علب سوشي", "لطلبكم المقبل")),
}
NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.language = ""
        self.heading = []
        self.in_heading = self.in_form = self.email = False

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == "html":
            self.language = fields.get("lang")
        if tag == "h1":
            self.in_heading = True
        if tag == "form":
            self.in_form = "data-inquiry-form" in fields
        if tag == "input" and self.in_form and fields.get("name") == "email":
            self.email = True

    def handle_endtag(self, tag):
        if tag == "h1":
            self.in_heading = False
        if tag == "form":
            self.in_form = False

    def handle_data(self, text):
        if self.in_heading:
            self.heading.append(text)


def read(url, origin, get):
    status, mime, final, body, _ = get(url, origin)
    if status != 200:
        raise ValueError(f"HTTP {status}")
    if final != url:
        raise ValueError("跳转到了别处")
    if not url.endswith(".xml") and mime != "text/html":
        raise ValueError("返回的内容不是网页")
    return body


def sitemap_urls(index, origin, get):
    root = ET.fromstring(read(index, origin, get))
    if root.tag != NS + "sitemapindex":
        raise ValueError("没有读到地图索引")
    paths = {node.text for node in root.findall(f"{NS}sitemap/{NS}loc")}
    if not paths or len(paths) > 10:
        raise ValueError("请检查分地图数量")
    result = set()
    for url in paths:
        if not url or not re.fullmatch(r"https://"+re.escape(origin.netloc)+r"/sitemap-\d+\.xml", url):
            raise ValueError("分地图地址不符合本站规则")
        doc = ET.fromstring(read(url, origin, get))
        if doc.tag != NS + "urlset":
            raise ValueError(f"{url} 缺少网址清单")
        result.update(node.text for node in doc.findall(f"{NS}url/{NS}loc"))
    return result


def check_pages(base, get=request):
    base = base.rstrip("/") + "/"
    origin = urlsplit(base)
    checks = {base+prefix+path: (language, heading)
              for language, (prefix, headings) in HEADINGS.items()
              for path, heading in zip(PAGES, headings, strict=True)}

    def inspect(url):
        lang, word = checks[url]
        try:
            page = Page()
            page.feed(read(url, origin, get))
            page.close()
            if page.language != lang:
                return f"{url} 页面语言不对，应为 {lang}"
            if word not in " ".join("".join(page.heading).split()):
                return f"{url} 大标题找不到“{word}”"
            if url.endswith("/contact/") and not page.email:
                return f"{url} 找不到询价表单的邮箱栏"
        except (OSError, ValueError) as error:
            return f"{url} 无法核对（{error}）"
        return None

    with ThreadPoolExecutor(max_workers=4) as pool:
        errors = [message for message in pool.map(inspect, checks) if message]
    index = base+"sitemap-index.xml"
    try:
        urls = sitemap_urls(index, origin, get)
        errors.extend(f"网站地图缺少 {url}" for url in checks if url not in urls)
    except (OSError, ValueError, ET.ParseError) as error:
        errors.append(f"{index} 网站地图无法核对（{error}）")
    return errors
