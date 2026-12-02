import unittest
from collections import Counter

from site_health import audit


class SiteHealthTest(unittest.TestCase):
    origin = "https://factory.test"

    def run_site(self, *, broken=False):
        calls = Counter()

        def get(url, _):
            calls[url] += 1
            path = url.removeprefix(self.origin)
            if path == "/api/inquiry":
                if broken:
                    return 200, "text/html", url, "<p>Home</p>", {}
                return 405, "application/json", url, '{"code":"method_not_allowed"}', {"Allow": "POST"}
            if path == "/sitemap-index.xml":
                return 200, "application/xml", url, "<sitemapindex><sitemap><loc>https://factory.test/sitemap-0.xml</loc></sitemap></sitemapindex>", {}
            if path == "/sitemap-0.xml":
                if broken:
                    return 200, "text/html", url, "<p>Home</p>", {}
                return 200, "application/xml", url, "<urlset><url><loc>https://factory.test/contact/</loc></url></urlset>", {}
            if path == "/":
                html = '<a href="/zh/products/cups/">杯</a><a href="/contact/#quote">联系</a><a href="/catalog.pdf">目录</a><a href="https://other.test/">外站</a>'
            elif path == "/contact/":
                html = '<a href="/missing/#nowhere">旧页</a>' if broken else '<h2 id="quote">报价</h2>'
            elif path == "/missing/" or (broken and path == "/zh/products/cups/"):
                return 404, "text/html", url, "", {}
            elif path == "/catalog.pdf":
                return 200, "application/pdf", url, "", {}
            else:
                html = '<a href="/">Home</a>'
            return 200, "text/html", url, html, {}

        summary, issues = audit(self.origin, ["cups"], get, lambda _: 8 if broken else 60)
        return calls, "\n".join(summary), "\n".join(issues)

    def test_all_public_pages_and_both_category_languages(self):
        calls, summary, issues = self.run_site()
        self.assertEqual(issues, "")
        self.assertEqual(max(calls.values()), 1)
        self.assertIn(self.origin + "/products/cups/", calls)
        self.assertIn(self.origin + "/zh/products/cups/", calls)
        self.assertIn(self.origin + "/catalog.pdf", calls)
        self.assertNotIn("https://other.test/", calls)
        self.assertIn("60 天", summary)

    def test_failure_has_location_and_repair_instructions(self):
        _, _, issues = self.run_site(broken=True)
        for problem in ("证书即将到期", "询盘入口", "网站地图", "/missing/", "/contact/#quote", "/zh/products/cups/"):
            self.assertIn(problem, issues)


if __name__ == "__main__":
    unittest.main()
