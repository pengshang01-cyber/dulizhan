import es from "./markets/es.json" with { type: "json" };
import fr from "./markets/fr.json" with { type: "json" };
import de from "./markets/de.json" with { type: "json" };
import pt from "./markets/pt.json" with { type: "json" };
import ru from "./markets/ru.json" with { type: "json" };
import ar from "./markets/ar.json" with { type: "json" };
import type { Market } from "./locales.ts";
export type Entry = { id?: string; en: string; zh?: string; text: string };
const packs: Record<Market, { entries: Entry[] }> = { es, fr, de, pt, ru, ar };
const indices = new Map<Market, Map<string, Entry>>();
export function lookup(locale: Market, en: string, id?: string) {
  let index = indices.get(locale);
  if (!index) {
    index = new Map(
      packs[locale].entries.map((row) => [row.id ? "@" + row.id : row.en, row]),
    );
    indices.set(locale, index);
  }
  const row = index.get(id ? "@" + id : en);
  return row?.en === en && row.text.trim() ? row.text : undefined;
}
