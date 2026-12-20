import type { SiteConfig, SocialPlatform } from "../config/site";
import { confirmedText } from "./placeholders";
import { configuredOrigin } from "./indexing";

function profile(platform: SocialPlatform, value: string) {
  const href = confirmedText(value);
  if (!href || !configuredOrigin(href)) return;
  const url = new URL(href);
  const host = platform + ".com";
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.pathname === "/" ||
    !(url.hostname === host || url.hostname.endsWith("." + host))
  )
    return;
  return url.href;
}

// 公开主页供点击，频道固定地址只作同一账号的别名。
export function socialAccounts(config: SiteConfig) {
  const networks = Object.keys(config.socialLinks) as SocialPlatform[];
  return networks.flatMap((platform) => {
    const href = profile(platform, config.socialLinks[platform]);
    if (!href) return [];
    const channel =
      platform === "youtube"
        ? profile(platform, config.youtubeChannelUrl)
        : undefined;
    const alias =
      channel &&
      channel !== href &&
      /^\/channel\/UC[\w-]{22}\/?$/.test(new URL(channel).pathname)
        ? channel
        : undefined;
    return [{ platform, href, alias }];
  });
}
