import json
import unittest
from unittest.mock import patch

import deploy_check

from deploy_pages import HEADINGS, NS, PAGES, check_pages
from deploy_check import EVERY_SECONDS, WAIT_MINUTES, describe, report, wait_for

ORIGIN = "https://factory.test"
OLD, NEW = "1" * 40, "2" * 40


def page(commit, status=200):
    text = json.dumps({"commit": commit, "builtAt": "2026-12-24T08:20:00.000Z"})
    return status, "application/json", ORIGIN, text, {}


class DeployCheckTest(unittest.TestCase):
    def run_check(self, answers):
        """answers 依次是每次访问得到的结果，最后一个会一直重复。"""
        self.now = 0
        self.urls = []

        def get(url, _):
            self.urls.append(url)
            answer = answers[min(len(self.urls), len(answers)) - 1]
            if isinstance(answer, Exception):
                raise answer
            return answer

        def sleep(seconds):
            self.now += seconds

        ok, record, problem = wait_for(ORIGIN, NEW, get, lambda: self.now, sleep)
        return ok, report(ok, record, problem, describe("", NEW), ORIGIN)

    def test_waits_until_the_new_version_is_live(self):
        ok, text = self.run_check([page(OLD), OSError("断线"), page(OLD, 503), page(NEW)])
        self.assertTrue(ok)
        self.assertEqual(self.now, 3 * EVERY_SECONDS)
        self.assertIn("已经更新", text)
        self.assertIn("2026-12-24 16:20", text)
        self.assertTrue(all(url.startswith(ORIGIN + "/version.json?t=") for url in self.urls))

    def test_reports_the_old_version_when_nothing_changes(self):
        ok, text = self.run_check([page(OLD)])
        self.assertFalse(ok)
        self.assertEqual(self.now, WAIT_MINUTES * 60)
        for part in (OLD[:8], NEW[:8], "旧版本", "照常能打开", "发给 Codex"):
            self.assertIn(part, text)

    def test_reports_when_the_site_or_the_record_is_missing(self):
        for answer, words in [
            (OSError("连接超时"), "连不上"),
            (page(OLD, 502), "HTTP 502"),
            (page("", 404), "还没有版本记录"),
            (page("main"), "读不懂"),
            (page(None), "读不懂"),
            ((200, "text/html", ORIGIN, "<p>Home</p>", {}), "读不懂"),
            ((200, "application/json", ORIGIN, "[]", {}), "读不懂"),
        ]:
            ok, text = self.run_check([answer])
            self.assertFalse(ok)
            self.assertIn(words, text)
            self.assertNotIn("照常能打开", text)

    def test_names_the_merge_in_plain_words(self):
        merge = "Merge pull request #94 from someone/m79-three-products\n\nM79: 三款上网站\n"
        self.assertEqual(describe(merge, NEW), "第 94 号（M79: 三款上网站），版本 22222222")
        self.assertEqual(describe("改了一行文字\n", NEW), "改了一行文字，版本 22222222")
        self.assertEqual(describe("", NEW), "版本 22222222")


class PublicPagesTest(unittest.TestCase):
    def setUp(self):
        self.pages = {}
        for lang, (prefix, headings) in HEADINGS.items():
            for path, word in zip(PAGES, headings, strict=True):
                body = f'<html lang="{lang}"><h1>{word}</h1></html>'
                if path == "contact/":
                    body += '<form data-inquiry-form><input name="email"></form>'
                self.pages[ORIGIN+"/"+prefix+path] = body
        locs = "".join(f"<url><loc>{url}</loc></url>" for url in self.pages)
        self.map = ORIGIN + "/sitemap-0.xml"
        self.index = ORIGIN + "/sitemap-index.xml"
        self.pages[self.map] = f'<urlset xmlns="{NS[1:-1]}">{locs}</urlset>'
        self.pages[self.index] = (f'<sitemapindex xmlns="{NS[1:-1]}"><sitemap>'
                                  f'<loc>{self.map}</loc></sitemap></sitemapindex>')

    def get(self, url, _):
        if url not in self.pages:
            return 404, "text/html", url, "", {}
        return 200, "text/html", url, self.pages[url], {}

    def test_checks_three_languages_with_one_shared_sitemap(self):
        self.assertEqual(len(self.pages), 14)
        self.assertEqual(check_pages(ORIGIN, self.get), [])

    def test_reports_wrong_language_missing_form_and_bad_page_together(self):
        self.pages[ORIGIN+"/ar/"] = self.pages[ORIGIN+"/"]
        self.pages[ORIGIN+"/zh/contact/"] = self.pages[ORIGIN+"/zh/contact/"].split("<form")[0]
        self.pages[ORIGIN+"/"] = '<html lang="en"><footer>Baking cups</footer>'
        del self.pages[ORIGIN+"/ar/"+PAGES[2]]
        errors = check_pages(ORIGIN, self.get)
        self.assertEqual(len(errors), 4)
        result = report(True, page(NEW), None, "新版本", ORIGIN, errors)
        for word in ("页面语言", "邮箱栏", "大标题", "HTTP 404", "新版本已上线"):
            self.assertIn(word, result)

    def test_sitemap_requires_all_pages(self):
        self.pages[self.map] = self.pages[self.map].replace("/ar/contact/", "/else/")
        self.assertEqual(check_pages(ORIGIN, self.get), ["网站地图缺少 "+ORIGIN+"/ar/contact/"])
        self.pages[self.index] = "broken"
        self.assertIn("地图无法核对", check_pages(ORIGIN, self.get)[0])

    def test_only_a_matching_version_checks_pages_and_fails_on_broken_content(self):
        with (patch.object(deploy_check.sys, "argv", ["check", NEW]),
              patch.object(deploy_check.subprocess, "run") as git,
              patch.object(deploy_check, "wait_for") as version,
              patch.object(deploy_check, "check_pages") as pages,
              patch("builtins.print")):
            git.return_value.stdout = "update"
            version.return_value = False, {"commit": OLD}, None
            self.assertEqual(deploy_check.main(), 1)
            pages.assert_not_called()
            version.return_value = True, {"commit": NEW}, None
            pages.return_value = ["缺少询价表单"]
            self.assertEqual(deploy_check.main(), 1)
            pages.return_value = []
            self.assertEqual(deploy_check.main(), 0)

    def test_no_foreign_map_requests(self):
        self.pages[self.index] = self.pages[self.index].replace(ORIGIN, "https://other.invalid")
        self.assertIn("地址不符合", check_pages(ORIGIN, self.get)[0])


if __name__ == "__main__":
    unittest.main()
