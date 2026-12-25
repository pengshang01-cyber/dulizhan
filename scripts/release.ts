import { execFileSync } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import type { AstroIntegration } from "astro";

const gitHead = () =>
  execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

// Cloudflare 生成网站时会给出提交号；在自己电脑上生成时问 git；都没有也不影响生成。
export function releaseCommit(
  env: Record<string, string | undefined> = process.env,
  head: () => string = gitHead,
): string | null {
  const valid = (sha = "") =>
    /^[0-9a-f]{40}$/.test(sha.trim()) ? sha.trim() : null;
  try {
    return valid(env.WORKERS_CI_COMMIT_SHA) ?? valid(head());
  } catch {
    return null;
  }
}

export function releaseIntegration(commit = releaseCommit()): AstroIntegration {
  return {
    name: "release-record",
    hooks: {
      // Cloudflare 会把 node_modules/.astro 留到下一次。处理过的图片接着用，产品记录必须重读：
      // 2026-12-24 第 80 号改了产品规格的读法，旧记录没跟着变，合并后正式网站没能生成。
      "astro:config:setup": async ({ command, config, logger }) => {
        if (command !== "build") return;
        await rm(new URL("data-store.json", config.cacheDir), { force: true });
        logger.info("重新读取全部产品、分类和文章");
      },
      // 正式网站的 /version.json 写着当前是哪个提交，合并后的核对靠它。
      "astro:build:done": async ({ dir }) => {
        const record = { commit, builtAt: new Date().toISOString() };
        await writeFile(
          new URL("version.json", dir),
          JSON.stringify(record, null, 2) + "\n",
        );
      },
    },
  };
}
