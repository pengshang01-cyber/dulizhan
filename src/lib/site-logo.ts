import { isChinese, type Locale } from "../i18n/locales.ts";

// 工厂原件去掉外围空白后为 370 × 200。英文截止于第 151 行，第 154 行起是中文。
// 只对这份标志按原像素取上部，再由浏览器等比显示，防止缩小后混入下一行笔画。
export function wordmarkFrame(locale: Locale, path?: string) {
  if (isChinese(locale) || path?.split(/[\\/]/).at(-1) !== "junbeili-logo.png")
    return;
  return { width: 370, height: 152, fit: "cover", position: "top" } as const;
}
