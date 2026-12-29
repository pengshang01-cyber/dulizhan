import { randomUUID } from "node:crypto";
import { log } from "node:console";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { finished } from "node:stream/promises";
import { URL, fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import makeQR from "qrcode-generator";
import sharp from "sharp";
import { loadCatalog } from "./data.ts";
import { wordmarkFrame } from "../../src/lib/site-logo.ts";

const require = createRequire(import.meta.url);
const output = fileURLToPath(new URL("../../public/catalog/", import.meta.url));
const paper = "#FAF7F1",
  ink = "#30271F",
  muted = "#594D41",
  copper = "#8E492D",
  line = "#DFD5C8";
const margin = 38,
  pageWidth = 595.28,
  pageHeight = 841.89,
  inside = pageWidth - 2 * margin;
const end = 765;
const words = {
  en: {
    cover: "Baking packaging",
    catalog: "Product catalog",
    contents: "Contents",
    series: "Product categories",
    product: "Product",
    sizes: "Sizes and specifications",
    colors: "Available colors",
    custom: "Customization",
    ask: "Ask for details",
    contact: "Contact our team",
    quote: "Request a quote",
    continued: "continued",
    tip: "Scan to send an inquiry. Include the product name or link, the size you need and your delivery destination.",
  },
  zh: {
    cover: "烘焙包装",
    catalog: "产品目录",
    contents: "目录",
    series: "产品分类",
    product: "产品",
    sizes: "尺寸与规格",
    colors: "可选颜色",
    custom: "定制",
    ask: "请询价",
    contact: "联系我们",
    quote: "获取报价",
    continued: "接上页",
    tip: "扫码填写询盘。请附上产品名称或链接、所需规格及收货地，方便我们核对报价。",
  },
};

async function createCatalog(locale, target) {
  const catalog = loadCatalog(locale);
  const copy = words[locale];
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    autoFirstPage: false,
    bufferPages: true,
    lang: locale === "zh" ? "zh-CN" : "en",
    info: {
      Title: catalog.companyName + " | " + copy.catalog,
      Author: catalog.companyName,
    },
  });
  const stream = createWriteStream(target);
  doc.pipe(stream);
  const font = (pkg, filename) =>
    join(dirname(require.resolve(pkg + "/package.json")), "files", filename);
  const cjk = (weight) =>
    font(
      "@fontsource/noto-sans-sc",
      "noto-sans-sc-chinese-simplified-" + weight + "-normal.woff",
    );
  doc.registerFont(
    "body",
    locale === "zh"
      ? cjk(400)
      : font("@fontsource/dm-sans", "dm-sans-latin-400-normal.woff"),
  );
  doc.registerFont(
    "head",
    locale === "zh"
      ? cjk(600)
      : font("@fontsource/newsreader", "newsreader-latin-400-normal.woff"),
  );
  const sectionStarts = new Map();
  let pageNumber = 0;
  function newPage() {
    doc.addPage();
    pageNumber++;
  }
  function style(face, size, color = ink) {
    doc.font(face).fontSize(size).fillColor(color);
  }
  function write(text, x, y, width, size, options = {}) {
    const { face = "body", color = ink, ...layout } = options;
    style(face, size, color);
    doc.text(text, x, y, { width, lineGap: 1.2, ...layout });
    return doc.y;
  }
  function height(text, width, size, face = "body") {
    style(face, size);
    return Math.ceil(doc.heightOfString(text, { width, lineGap: 1.2 }));
  }
  function rule(y, start = margin, stop = pageWidth - margin) {
    doc
      .save()
      .strokeColor(line)
      .lineWidth(0.65)
      .moveTo(start, y)
      .lineTo(stop, y)
      .stroke()
      .restore();
  }
  function band() {
    write(catalog.companyName, margin, 27, inside - 92, 8.8, { color: muted });
    write(copy.catalog, pageWidth - 126, 27, 88, 8.8, {
      align: "right",
      color: muted,
    });
    rule(48);
  }
  const photos = new Map();
  async function photo(file) {
    if (!photos.has(file)) {
      photos.set(
        file,
        await sharp(file)
          .rotate()
          .resize({
            width: 380,
            height: 340,
            fit: "inside",
            withoutEnlargement: true,
          })
          .flatten({ background: "#FFFFFF" })
          .jpeg({ quality: 76, mozjpeg: true })
          .toBuffer(),
      );
    }
    return photos.get(file);
  }
  function placePhoto(bytes, x, y, w, h) {
    doc.image(bytes, x, y, { fit: [w, h], align: "center", valign: "center" });
  }

  // 封面使用现有主图。生产文件保持原样，压缩的小图只存在于这本目录中。
  newPage();
  doc.rect(0, 0, pageWidth, pageHeight).fill(paper);
  if (catalog.logoPath) {
    const logo = await sharp(catalog.logoPath)
      .rotate()
      .resize(
        wordmarkFrame(locale, catalog.logoPath) ?? {
          width: 360,
          height: 155,
          fit: "inside",
        },
      )
      .png()
      .toBuffer();
    doc.image(logo, margin, 35, {
      fit: [132, 51],
      align: "left",
      valign: "center",
    });
  }
  write(catalog.companyName, margin, 111, inside, 13, { color: muted });
  let y = write(copy.cover, margin, 143, inside, 46, { face: "head" });
  y = write(copy.catalog, margin, y + 6, inside, 38, {
    face: "head",
    color: copper,
  });
  const populated = catalog.categories.filter((c) => c.products.length);
  const examples = [
    ...new Set([
      populated[0],
      populated[Math.floor(populated.length / 2)],
      populated.at(-1),
    ]),
  ].filter(Boolean);
  const tile = (inside - 16) / Math.max(1, examples.length);
  for (const [i, c] of examples.entries()) {
    const x = margin + i * (tile + 8),
      yy = y + 31;
    doc.rect(x, yy, tile, 133).fill("#FFFFFF");
    placePhoto(
      await photo(c.products[0].imagePath),
      x + 7,
      yy + 6,
      tile - 14,
      121,
    );
    write(c.title, x, yy + 141, tile, 10, { color: muted });
  }
  const contacts = catalog.contacts.filter(
    ({ value }) =>
      value.includes("@") ||
      value.startsWith("+") ||
      value.startsWith("https://"),
  );
  y = 568;
  rule(y);
  y = write(copy.contact, margin, y + 17, inside, 19, { face: "head" });
  for (const { label, value } of contacts) {
    write(label, margin, y + 7, 85, 9, { color: muted });
    y = write(value, margin + 90, y + 7, inside - 90, 10.5);
  }

  // 目录的页码等各章排好后再回填。PDF 书签和目录链接都指向真实章节。
  const toc = [];
  const entries = [
    ...catalog.categories.map((c) => ({ id: c.id, title: c.title })),
    { id: "contact", title: copy.quote },
  ];
  for (let first = 0; first < entries.length; first += 18) {
    newPage();
    toc.push({
      index: pageNumber - 1,
      entries: entries.slice(first, first + 18),
    });
  }

  const titleX = margin + 91,
    titleW = 143,
    specX = titleX + titleW + 13,
    specW = pageWidth - margin - specX;
  for (const category of catalog.categories) {
    let first = true;
    function chapterPage() {
      newPage();
      band();
      if (first) {
        sectionStarts.set(category.id, pageNumber);
        doc.addNamedDestination(category.id);
        doc.outline.addItem(category.title);
      }
      write(copy.series, margin, 64, inside, 9, { color: copper });
      const after = write(
        category.title + (first ? "" : " · " + copy.continued),
        margin,
        82,
        inside,
        25,
        { face: "head" },
      );
      write(copy.product, margin, after + 10, specX - margin - 12, 9, {
        color: muted,
      });
      write(copy.sizes, specX, after + 10, specW, 9, { color: muted });
      rule(after + 28);
      first = false;
      return after + 29;
    }
    let rowY = chapterPage();
    for (const p of category.products) {
      const preview = await photo(p.imagePath);
      const specs = p.sizes.length ? p.sizes : [copy.ask];
      const details = [
        ...(p.material ? [p.material] : []),
        copy.colors +
          " · " +
          (p.colors.join(locale === "zh" ? "、" : ", ") || copy.ask),
        copy.custom + " · " + p.customization,
      ];
      const titleHeight = height(p.title, titleW, 13, "head");
      const detailsHeight = details.reduce(
        (sum, s) => sum + height(s, titleW, 9) + 4,
        0,
      );
      const minHeight = Math.max(84, titleHeight + detailsHeight + 17);
      const specHeights = specs.map((s) => height(s, specW, 9.3) + 3);
      const total =
        Math.max(
          minHeight,
          specHeights.reduce((a, b) => a + b, 0),
        ) + 17;
      if (rowY + Math.min(total, end - 150) > end && rowY > 152)
        rowY = chapterPage();
      let start = 0;
      while (start < specs.length) {
        const top = rowY + 9;
        placePhoto(preview, margin, top, 81, 73);
        const title = p.title + (start ? " · " + copy.continued : "");
        let metaY =
          write(title, titleX, top, titleW, 13, {
            face: "head",
            link: p.href,
          }) + 5;
        for (const s of details)
          metaY = write(s, titleX, metaY, titleW, 9, { color: muted }) + 4;
        let specY = top;
        let index = start;
        for (; index < specs.length; index++) {
          if (index > start && specY + specHeights[index] > end - 6) break;
          specY = write(specs[index], specX, specY, specW, 9.3) + 3;
        }
        rowY = Math.max(top + 73, metaY, specY) + 8;
        if (rowY > end + 1) throw Error("Catalog row exceeds page: " + p.slug);
        rule(rowY);
        start = index;
        if (start < specs.length) rowY = chapterPage();
      }
    }
  }
  newPage();
  band();
  sectionStarts.set("contact", pageNumber);
  doc.addNamedDestination("contact");
  doc.outline.addItem(copy.quote);
  write(copy.catalog, margin, 87, inside, 10, { color: copper });
  y = write(copy.contact, margin, 113, inside, 36, { face: "head" });
  y =
    write(catalog.companyName, margin, y + 18, inside, 16, { face: "head" }) +
    23;
  for (const { label, value } of catalog.contacts) {
    rule(y);
    write(label, margin, y + 8, 104, 10, { color: muted });
    y = write(value, margin + 108, y + 8, inside - 108, 11) + 10;
  }
  const qr = makeQR(0, "M");
  qr.addData(catalog.contactUrl);
  qr.make();
  const count = qr.getModuleCount(),
    unit = 3,
    quiet = 4,
    qrSize = (count + 2 * quiet) * unit;
  y += 20;
  doc.rect(margin, y, qrSize, qrSize).fill("#FFFFFF");
  doc.fillColor("#000000");
  for (let row = 0; row < count; row++)
    for (let col = 0; col < count; col++)
      if (qr.isDark(row, col)) {
        doc.rect(
          margin + (col + quiet) * unit,
          y + (row + quiet) * unit,
          unit,
          unit,
        );
      }
  doc.fill();
  doc.link(margin, y, qrSize, qrSize, catalog.contactUrl);
  const quoteX = margin + qrSize + 24,
    quoteW = inside - qrSize - 24;
  let qy = write(copy.quote, quoteX, y + 5, quoteW, 21, {
    face: "head",
    color: copper,
    link: catalog.contactUrl,
  });
  qy = write(copy.tip, quoteX, qy + 8, quoteW, 11);
  write(catalog.contactUrl, quoteX, qy + 8, quoteW, 9.5, {
    color: copper,
    link: catalog.contactUrl,
  });

  for (const sheet of toc) {
    doc.switchToPage(sheet.index);
    band();
    write(copy.series, margin, 70, inside, 10, { color: copper });
    write(copy.contents, margin, 93, inside, 31, { face: "head" });
    let ty = 153;
    for (const entry of sheet.entries) {
      rule(ty);
      write(entry.title, margin, ty + 7, inside - 47, 12);
      write(
        String(sectionStarts.get(entry.id)),
        pageWidth - margin - 44,
        ty + 7,
        44,
        12,
        { color: copper, align: "right" },
      );
      doc.goTo(margin, ty, inside, 31, entry.id);
      ty += 31;
    }
  }
  for (let i = 0; i < pageNumber; i++) {
    doc.switchToPage(i);
    rule(791);
    write(new URL(catalog.contactUrl).hostname, margin, 801, inside - 70, 8.5, {
      color: muted,
    });
    write(i + 1 + " / " + pageNumber, pageWidth - margin - 67, 801, 67, 8.5, {
      color: muted,
      align: "right",
    });
  }
  doc.end();
  await finished(stream);
  const bytes = (await stat(target)).size;
  if (bytes >= 10_000_000) throw Error("Catalog exceeds 10 MB: " + locale);
  return {
    locale,
    pages: pageNumber,
    products: catalog.categories.reduce((n, c) => n + c.products.length, 0),
    bytes,
  };
}

await mkdir(output, { recursive: true });
const staging = fileURLToPath(
  new URL("../../.astro/catalog-staging/", import.meta.url),
);
await mkdir(staging, { recursive: true });
for (const locale of ["en", "zh"]) {
  const final = join(output, "junbeili-" + locale + ".pdf");
  const temporary = join(staging, locale + "-" + randomUUID() + ".pdf");
  try {
    const report = await createCatalog(locale, temporary);
    await rename(temporary, final);
    log(JSON.stringify(report));
  } finally {
    await rm(temporary, { force: true });
  }
}
