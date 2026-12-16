import unittest
from datetime import date
from collections import Counter

from site_health import audit


class SiteHealthTest(unittest.TestCase):
    origin = "https://factory.test"

    def run_site(self, *, broken=False, **kwargs):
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

        summary, issues = audit(self.origin, ["cups"], get, lambda _: 8 if broken else 60, **kwargs)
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

    def test_public_document_reminders_include_day_60_and_ignore_test_reports(self):
        documents = [
            {"kind": "certificate", "name": {"zh": "生产许可证"}, "number": "L1", "validUntil": "2027-03-24"},
            {"kind": "report", "reportDate": "2027-01-23"},
        ]
        for day, expected in [
            ("2027-01-22", ""), ("2027-01-23", "还有 60 天到期"),
            ("2027-03-23", "还有 1 天到期"), ("2027-03-24", "今天到期"),
            ("2027-03-25", ""),
        ]:
            _, _, issues = self.run_site(documents=documents, today=date.fromisoformat(day))
            if expected:
                self.assertIn(expected, issues)
                self.assertIn("生产许可证（L1）", issues)
                self.assertIn("2027-03-24", issues)
            else:
                self.assertEqual(issues, "")

    def test_failure_has_location_and_repair_instructions(self):
        _, _, issues = self.run_site(broken=True)
        for problem in ("证书即将到期", "询盘入口", "网站地图", "/missing/", "/contact/#quote", "/zh/products/cups/"):
            self.assertIn(problem, issues)


if __name__ == "__main__":
    unittest.main()
