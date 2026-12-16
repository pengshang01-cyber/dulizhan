import type { SiteConfig } from "../config/site";

export type FactoryDocument = SiteConfig["certificates"][number];

// 北京时间到期当日零点起隐藏。页面生成和线上请求使用同一条规则。
export function expired(validUntil: string, now: Date) {
  return now.getTime() >= Date.parse(validUntil + "T00:00:00+08:00");
}

export function currentCertificates(
  documents: FactoryDocument[],
  now = new Date(),
) {
  return documents
    .filter((doc) => doc.kind === "certificate")
    .filter((doc) => !expired(doc.validUntil, now));
}

export function productReports(
  documents: FactoryDocument[],
  slug: string,
  material?: string | null,
) {
  const ids =
    slug === "white-cupcake-liners"
      ? ["fda", "pfas"]
      : material === "硅油纸"
        ? ["gb"]
        : [];
  return documents
    .filter((doc) => doc.kind === "report")
    .filter(({ id }) => ids.includes(id));
}
