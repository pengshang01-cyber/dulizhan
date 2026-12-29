import { expect, it } from "vitest";
import { relatedGuides } from "./related-guides";
const cup = { id: "cupcake-liner-sizes-chart" };
const paper = { id: "greaseproof-vs-standard-cupcake-liners" };
const url = (id: string) => "/zh-hant/blog/" + id + "/";
it("相关指南只从本语言公开文章中选择，双向可达", () => {
  expect(relatedGuides(cup.id, [cup, paper], "", url)).toEqual([paper]);
  expect(relatedGuides(paper.id, [cup, paper], "", url)).toEqual([cup]);
  expect(relatedGuides(cup.id, [cup], "", url)).toEqual([]);
});
it("不重复链接正文中已有的文章", () => {
  const html = `<a href="${url(cup.id)}">量尺寸</a>`;
  expect(relatedGuides(paper.id, [cup], html, url)).toEqual([]);
});
