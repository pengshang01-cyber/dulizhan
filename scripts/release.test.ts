import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseCommit, releaseIntegration } from "./release";

const cloud = "a".repeat(40);
const local = "b".repeat(40);

describe("网站版本记录", () => {
  let root = "";
  let folder: URL;
  const exists = (name: string) =>
    access(new URL(name, folder)).then(
      () => true,
      () => false,
    );
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "release-"));
    folder = pathToFileURL(root + "/");
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("先用 Cloudflare 给的提交号，没有再问 git，都没有也能生成", () => {
    const head = () => local + "\n";
    expect(releaseCommit({ WORKERS_CI_COMMIT_SHA: cloud }, head)).toBe(cloud);
    expect(releaseCommit({}, head)).toBe(local);
    expect(releaseCommit({ WORKERS_CI_COMMIT_SHA: "main" }, head)).toBe(local);
    expect(
      releaseCommit({}, () => {
        throw new Error("没有 git");
      }),
    ).toBeNull();
  });

  it("正式生成前清掉旧的产品记录，图片留着；本地预览不清", async () => {
    await writeFile(new URL("data-store.json", folder), "旧记录");
    await mkdir(new URL("assets/", folder));
    await writeFile(new URL("assets/cup.webp", folder), "图片");
    const setup = (command: string) =>
      (
        releaseIntegration(cloud).hooks["astro:config:setup"] as unknown as (
          options: object,
        ) => Promise<void>
      )({ command, config: { cacheDir: folder }, logger: { info: vi.fn() } });
    await setup("dev");
    expect(await exists("data-store.json")).toBe(true);
    await setup("build");
    expect(await exists("data-store.json")).toBe(false);
    expect(await exists("assets/cup.webp")).toBe(true);
    // 第一次生成、没有旧记录时也不能报错
    await setup("build");
  });

  it("生成后写下提交号和时间", async () => {
    const done = releaseIntegration(cloud).hooks["astro:build:done"] as
      ((options: object) => Promise<void>) | undefined;
    await done!({ dir: folder });
    const record = JSON.parse(
      await readFile(new URL("version.json", folder), "utf8"),
    );
    expect(record.commit).toBe(cloud);
    expect(Math.abs(Date.now() - Date.parse(record.builtAt))).toBeLessThan(
      60_000,
    );
  });
});
