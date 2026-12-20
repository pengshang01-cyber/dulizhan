import type { SiteConfig } from "../config/site";
import { confirmedText } from "./placeholders";

export function companyFigures(config: SiteConfig) {
  const value = (id: string) =>
    confirmedText(config.stats.find((s) => s.id === id)?.value);
  const founded = value("founded");
  const minimum = (id: string) => {
    const count = value(id)?.match(/^([1-9]\d*)\+$/);
    return count ? Number(count[1]) : undefined;
  };
  return {
    founded: founded && /^\d{4}$/.test(founded) ? founded : undefined,
    employees: minimum("employees"),
    machines: minimum("machines"),
  };
}

// 英文地址从右向左拆分。门牌和工业区之间也有逗号。
export function factoryLocation(config: SiteConfig) {
  const full = confirmedText(config.factoryAddress.en);
  if (!full) return {};
  const [country, province, city, district, town, ...streetParts] = full
    .split(",")
    .map((s) => s.trim())
    .reverse();
  const street = streetParts.reverse().join(", ");
  if (
    !street ||
    !city ||
    !province ||
    !country ||
    !/ Town$/i.test(town) ||
    !/ District$/i.test(district)
  )
    return { address: full };

  // PostalAddress 里没有镇和区的独立字段，用地点的上下级关系保留这两层。
  const location = [
    ["Country", country],
    ["AdministrativeArea", province],
    ["City", city],
    ["AdministrativeArea", district],
    ["AdministrativeArea", town],
    ["Place", street],
  ].reduce<Record<string, unknown> | undefined>(
    (parent, [type, name]) => ({
      "@type": type,
      name,
      containedInPlace: parent,
    }),
    undefined,
  );
  return {
    address: {
      "@type": "PostalAddress",
      streetAddress: [street, town, district].join(", "),
      addressLocality: city,
      addressRegion: province,
      addressCountry: country,
    },
    location,
  };
}
