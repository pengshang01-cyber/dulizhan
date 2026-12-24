import { site } from "../config/site";
import { confirmedLocalized, type Locale } from "../i18n/utils";
import { confirmedText } from "./placeholders";

const terms = [
  "quotationTerms",
  "paymentTerms",
  "sampleCost",
  "productionLeadTime",
] as const;

// 正文只允许引用这里列出的公开字段。报告换号或条款更新时，文章和资料页一起更新。
export function buyerGuideText(source: string, locale: Locale) {
  return source.replace(
    /\{\{(site|report)\.([^{}]+)\}\}/g,
    (token, kind, key: string) => {
      let value: string | undefined;
      if (kind === "site") {
        const term = terms.find((item) => item === key);
        if (term) value = confirmedLocalized(site[term], locale);
      } else {
        const [id, field] = key.split(".");
        const doc = site.certificates.find((d) => d.id === id);
        if (doc?.kind === "report" && key === id + "." + field) {
          if (field === "number") value = confirmedText(doc.number);
          if (field === "sample" || field === "result")
            value = confirmedLocalized(doc[field], locale);
        }
      }
      if (!value) throw new Error("采购指南引用的资料缺失，请核对 " + token);
      return value.replaceAll("|", "\\|").replace(/\s+/g, " ");
    },
  );
}
