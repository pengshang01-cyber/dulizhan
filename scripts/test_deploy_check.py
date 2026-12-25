import json
import unittest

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


if __name__ == "__main__":
    unittest.main()
