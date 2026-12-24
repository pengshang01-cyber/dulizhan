import { describe, expect, it } from "vitest";
import { site } from "../config/site";
import { locales } from "../i18n/locales";
import { t } from "../i18n/utils";
import { factoryVideo } from "./factory-video";

describe("factory tour", () => {
  it("links to the published tour and uses a local poster", () => {
    expect(site.factoryVideoPoster).toMatch(
      /^\.\.\/assets\/images\/site\/.+\.webp$/,
    );
    expect(factoryVideo(site.youtubeVideoId)).toEqual({
      url: "https://www.youtube.com/watch?v=UHhEucjlUIU",
      embedUrl: "https://www.youtube-nocookie.com/embed/UHhEucjlUIU",
      details: {
        name: "Baking Cup & Cupcake Liner Factory in China | Junbeili Factory Tour",
        duration: "PT1M29S",
        uploadDate: "2026-12-20T00:32:08-08:00",
      },
    });
  });
  it("keeps the metadata tied to the original video", () => {
    expect(factoryVideo("TODO_YOUTUBE_VIDEO_ID")).toBeUndefined();
    expect(factoryVideo("TESTVIDEO01")?.details).toBeUndefined();
    expect(factoryVideo("https://example.org")).toBeUndefined();
  });
  it.each(locales)(
    "has translated copy and a privacy notice for %s",
    (locale) => {
      for (const id of [
        "video.posterAlt",
        "video.watch",
        "privacy.video",
        "video.description",
      ]) {
        const text = t(id, locale);
        expect(text).toBeTruthy();
        expect(text).not.toBe(id);
        if (locale !== "en") expect(text).not.toBe(t(id, "en"));
      }
      expect(t("privacy.video", locale)).toContain("YouTube");
    },
  );
});
