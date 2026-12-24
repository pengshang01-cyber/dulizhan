import { describe, expect, it } from "vitest";
import { site } from "../config/site";
import { getFaqs } from "./faq";
import { productReports } from "./factory-documents";
import { handleRequest } from "../worker";

describe("factory documents", () => {
  const docs = site.certificates;
  const certificates = docs.filter((d) => d.kind === "certificate");
  const reports = docs.filter((d) => d.kind === "report");

  it("keeps the seven document numbers, including the leading zero", () => {
    expect(certificates.map((d) => d.number)).toEqual([
      "SW24Q20683R0S",
      "粤XK16-205-00583",
      "0203042",
    ]);
    expect(reports.map((d) => d.number)).toEqual([
      "CANHL25011950001",
      "CANEC26018431401",
      "S241114045001-2",
      "PTC26031302401C-CN01",
    ]);
  });
  it.each(["zh", "en"] as const)(
    "identifies each tested sample and date in the %s FAQ",
    (locale) => {
      const row = getFaqs(locale).find(({ link }) =>
        link?.href.endsWith("/about/#certificates"),
      );
      for (const report of reports) {
        expect(row?.answer).toContain(report.name[locale]);
        expect(row?.answer).toContain(report.sample[locale]);
        expect(row?.answer).toContain(report.reportDate);
      }
    },
  );
  it("only links related samples for explicitly covered products", () => {
    expect(
      productReports(docs, "white-cupcake-liners", "防油纸").map((d) => d.id),
    ).toEqual(["fda", "pfas"]);
    expect(
      productReports(docs, "tulip-baking-cups", "硅油纸").map((d) => d.id),
    ).toEqual(["gb"]);
    expect(
      productReports(docs, "lotus-baking-cups", "硅油纸 / 防油纸（不带淋膜）"),
    ).toEqual([]);
    expect(productReports(docs, "colored-cupcake-liners", "防油纸")).toEqual(
      [],
    );
    expect(productReports(docs, "pet-coated-baking-cups")).toEqual([]);
  });

  const visit = (path: string, at: string, method = "GET") =>
    handleRequest(
      new Request("https://junbeili.com" + path, {
        method,
        headers: { "if-none-match": "stale" },
      }),
      {
        ASSETS: {
          fetch: async (request: Request) => {
            if (request.headers.has("if-none-match"))
              return new Response(null, { status: 304 });
            const html =
              '<section data-valid-until="2030-01-11"><h2>Credentials</h2>' +
              certificates
                .map(
                  (doc) =>
                    '<article id="doc-' +
                    doc.id +
                    '" data-valid-until="' +
                    doc.validUntil +
                    '">' +
                    doc.number +
                    "</article>",
                )
                .join("") +
              "</section><section><article>Reports</article></section>";
            return new Response(html, {
              headers: { "content-type": "text/html", etag: "stale" },
            });
          },
        },
      },
      { now: () => new Date(at) },
    );

  it.each([
    "/",
    "/zh/",
    "/about/",
    "/zh/about/",
    "/quality/",
    "/zh/quality/index.html",
  ])(
    "retires stale pages at the start of the expiry day in Shanghai, including %s",
    async (path) => {
      expect((await visit(path, "2027-03-23T15:59:59Z")).status).toBe(304);
      const response = await visit(path, "2027-03-23T16:00:00Z");
      expect(response.headers.has("etag")).toBe(false);
      const html = await response.text();
      expect(html).not.toContain("粤XK16");
      expect(html).toContain("SW24Q20683R0S");
      expect(html).toContain("0203042");
      expect(html).toContain("Reports");
      expect(
        await (await visit(path, "2027-05-07T00:00:00+08:00")).text(),
      ).not.toContain("SW24Q20683R0S");
      expect(
        await (await visit(path, "2030-01-11T00:00:00+08:00")).text(),
      ).toBe("<section><article>Reports</article></section>");
      expect(
        (await visit(path, "2030-01-11T00:00:00+08:00", "HEAD")).body,
      ).toBeNull();
    },
  );

  it("withdraws expired llms.txt entries in Shanghai while retaining reports", async () => {
    const text = [
      "## Certifications & production license",
      "",
      ...certificates.map(
        (d) => "- " + d.number + " · Expires " + d.validUntil,
      ),
      "",
      "## Test reports for submitted samples",
      "",
      ...reports.map((d) => "- " + d.number),
      "- 圓形紙碗 · 280 g/m²",
    ].join("\n");
    const get = async (at: string) => {
      const response = await handleRequest(
        new Request("https://junbeili.com/llms.txt"),
        {
          ASSETS: {
            fetch: async () =>
              new Response(text, {
                headers: { "content-type": "text/plain" },
              }),
          },
        },
        { now: () => new Date(at) },
      );
      expect(response.headers.get("content-type")).toBe(
        "text/plain; charset=utf-8",
      );
      return response.text();
    };
    expect(await get("2027-03-23T15:59:59Z")).toBe(text);
    const during = await get("2027-03-23T16:00:00Z");
    expect(during).not.toContain("粤XK16");
    expect(during).toContain("0203042");
    const after = await get("2030-01-10T16:00:00Z");
    expect(after).toContain("圓形紙碗 · 280 g/m²");
    expect(after).not.toContain("Expires");
    expect(after).not.toContain("Certifications & production license");
    for (const report of reports) expect(after).toContain(report.number);
  });
  it("withdraws expired previews and leaves the sample reports alone", async () => {
    const at = "2027-03-24T00:00:00+08:00";
    expect((await visit("/_astro/doc-license.hash.webp", at)).status).toBe(410);
    expect(
      (await visit("/_astro/doc-license.hash_small.webp", at)).status,
    ).toBe(410);
    expect((await visit("/_astro/doc-pfas.hash.webp", at)).status).toBe(304);
  });
});
