import { formatMessage, type Locale } from "./locales";
export type { Locale } from "./locales";
// 浏览器只读本页操作所需的短句，不下载任何整套词库。
let messages: Record<string, string> | undefined;
export function t(
  key: string,
  _locale: Locale,
  params: Record<string, string | number> = {},
) {
  messages ??= JSON.parse(
    document.getElementById("page-messages")?.textContent || "{}",
  ) as Record<string, string>;
  return formatMessage(messages[key] ?? "", params);
}
