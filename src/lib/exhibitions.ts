import { tags } from "../i18n/locales";
import records from "../data/exhibitions.json";
import { localePath } from "../i18n/routing";
import type { Locale } from "../i18n/utils";
export const exhibitions = records;
export type Exhibition = (typeof records)[number];
export const exhibitionPath = (event: Exhibition) =>
  "/blog/exhibitions/" + event.slug + "/";
export const meetingLink = (event: Exhibition, locale: Locale) =>
  localePath(
    "/contact/?meeting=" + encodeURIComponent(event.slug) + "#quote",
    locale,
  );
export function meetingFor(value: string | null) {
  return exhibitions.find((event) => event.slug === value);
}
export function exhibitionEnds(event: Exhibition) {
  return Date.parse(event.endDate + "T00:00:00+08:00") + 86400000;
}
export function exhibitionDates(event: Exhibition, locale: Locale) {
  const format = new Intl.DateTimeFormat(
    locale === "en" ? "en-GB" : tags[locale],
    {
      numberingSystem: "latn",
      calendar: "gregory",
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "Asia/Shanghai",
    },
  );
  return format.formatRange(new Date(event.startDate), new Date(event.endDate));
}
// 页面长期留在新闻栏目。过期仅影响首页预告，含没有脚本的访问。
export async function homeExhibitions(response: Response, now: Date) {
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("text/html")
  )
    return response;
  const expired = exhibitions.filter(
    (event) => now.getTime() >= exhibitionEnds(event),
  );
  if (!expired.length) return response;
  const ids = new Set(expired.map((event) => event.slug));
  const html = (await response.text()).replace(
    /<aside\b[^>]*\bdata-exhibition="([a-z0-9-]+)"[^>]*>[\s\S]*?<\/aside>/g,
    (block, slug: string) => (ids.has(slug) ? "" : block),
  );
  const headers = new Headers(response.headers);
  for (const key of [
    "content-length",
    "content-encoding",
    "etag",
    "last-modified",
  ])
    headers.delete(key);
  return new Response(html, { status: response.status, headers });
}
