import { unlocalizedPath } from "../i18n/routing";
import {
  exhibitions,
  exhibitionEnds,
  homeExhibitions,
} from "../lib/exhibitions";
import { mergedProductPath } from "../lib/merged-products";
import site from "../data/site.json";
import { expired } from "../lib/factory-documents";
import { INQUIRY_LIMITS, validateInquiryPayload } from "../lib/inquiry-payload";
import { buildInquiryEmail } from "./email";
import { readDesignForm, prepareDesign, emailBody } from "./design-attachments";
import { DesignFileError, type Files } from "../lib/design-files";

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  TURNSTILE_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
  INQUIRY_TO_EMAIL?: string;
  INQUIRY_FROM_EMAIL?: string;
}

export interface InquiryDependencies {
  fetch?: typeof fetch;
  now?: () => Date;
}

const indexingHeaders: Record<string, string> = site.allowIndexing
  ? {}
  : { "X-Robots-Tag": "noindex, nofollow" };

function json(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...indexingHeaders,
      ...extraHeaders,
    },
  });
}

class PayloadTooLarge extends Error {}
class UpstreamTimeout extends Error {}

const TURNSTILE_ERROR_CODES = [
  "missing-input-secret",
  "invalid-input-secret",
  "missing-input-response",
  "invalid-input-response",
  "bad-request",
  "timeout-or-duplicate",
  "internal-error",
] as const;

interface VerificationDiagnostic {
  reason:
    | "rejected"
    | "http_error"
    | "invalid_response"
    | "network_error"
    | "timeout";
  upstreamStatus?: number;
  errorCodes: (typeof TURNSTILE_ERROR_CODES)[number][];
}

function verificationErrorCodes(
  result: unknown,
): VerificationDiagnostic["errorCodes"] {
  const codes =
    result && typeof result === "object" && "error-codes" in result
      ? result["error-codes"]
      : undefined;
  // 只返回官方固定错误码；上游的其他字段可能含隐私，不能透传或写入日志。
  return Array.isArray(codes)
    ? TURNSTILE_ERROR_CODES.filter((code) => codes.includes(code))
    : [];
}

async function readJson(request: Request): Promise<unknown> {
  const announcedLength = Number(request.headers.get("content-length"));
  if (announcedLength > INQUIRY_LIMITS.bodyBytes) throw new PayloadTooLarge();
  if (!request.body) throw new SyntaxError();
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > INQUIRY_LIMITS.bodyBytes) {
        await reader.cancel();
        throw new PayloadTooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } finally {
    reader.releaseLock();
  }
}

async function fetchJsonWithTimeout(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 10_000,
) {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new UpstreamTimeout("外部服务响应超时"));
      controller.abort();
    }, timeoutMs);
  });
  try {
    // 响应头和正文共用截止时间；即使上游忽略 abort，也会按时返回失败。
    return await Promise.race([
      (async () => {
        const response = await fetcher(url, {
          ...init,
          signal: controller.signal,
        });
        const result: unknown = await response.json();
        return { response, result };
      })(),
      deadline,
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

// 到期时旧的静态页也必须撤下资料，包括关闭脚本和请求缓存副本的访客。
const documentDates = site.certificates.flatMap(({ id, validUntil }) =>
  validUntil ? [{ id, validUntil }] : [],
);
async function currentDocuments(response: Response, now: Date) {
  const type = response.headers.get("content-type") ?? "";
  if (
    !response.ok ||
    !(type.includes("text/html") || type.includes("text/plain"))
  )
    return response;
  // 对应 FactoryDocuments 的独立资料卡和整组。按卡片先删，再判断整组。
  const filter = (node: string, date: string) =>
    expired(date, now) ? "" : node;
  const body = await response.text();
  // llms.txt 每份证件独占一行，报告日期不是到期日。
  const content = type.includes("text/plain")
    ? body
        .replace(/^- .* · Expires (\d{4}-\d{2}-\d{2})\r?\n/gm, filter)
        .replace(
          /^## Certifications & production license\r?\n\r?\n(?=\r?\n|$)/m,
          "",
        )
    : body
        .replace(
          /<article\b[^>]*\bdata-valid-until="([\d-]+)"[^>]*>[\s\S]*?<\/article>/g,
          filter,
        )
        .replace(
          /<section\b[^>]*\bdata-valid-until="([\d-]+)"[^>]*>[\s\S]*?<\/section>/g,
          filter,
        );
  const headers = new Headers(response.headers);
  for (const key of [
    "content-length",
    "content-encoding",
    "etag",
    "last-modified",
  ])
    headers.delete(key);
  headers.set("Cache-Control", "no-cache");
  return new Response(content, { status: response.status, headers });
}

export async function handleRequest(
  request: Request,
  env: Env,
  dependencies: InquiryDependencies = {},
): Promise<Response> {
  const { hostname, pathname, search } = new URL(request.url);
  const newsAlias = /^(\/(?:zh-hant|zh|es|fr|de|pt|ru|ar))?\/news(?=\/|$)/.test(
    pathname,
  )
    ? pathname
        .replace(/^(\/(?:zh-hant|zh|es|fr|de|pt|ru|ar))?\/news/, "$1/blog")
        .replace(/\/?$/, "/")
    : undefined;
  const mergedPath = mergedProductPath(pathname) ?? newsAlias;
  if (mergedPath || hostname === "www.junbeili.com") {
    const target = new URL(
      hostname === "www.junbeili.com" ? "https://junbeili.com" : request.url,
    );
    target.pathname = mergedPath ?? pathname;
    target.search = search;
    return new Response(null, {
      status: 301,
      headers: { ...indexingHeaders, Location: target.href },
    });
  }
  if (!pathname.startsWith("/api/")) {
    const now = dependencies.now?.() ?? new Date();
    const bare = unlocalizedPath(pathname);
    const home = ["/", "/index.html"].includes(bare);
    const documents = /^\/(?:about|quality)(?:\/(?:index\.html)?)?$/.test(bare);
    if (
      pathname.startsWith("/_astro/doc-") &&
      documentDates.some(
        (doc) =>
          pathname.startsWith("/_astro/doc-" + doc.id + ".") &&
          expired(doc.validUntil, now),
      )
    )
      return new Response(null, { status: 410 });
    const filterNews =
      home &&
      exhibitions.some((event) => now.getTime() >= exhibitionEnds(event));
    const filterDocuments =
      (home || documents || pathname === "/llms.txt") &&
      documentDates.some((doc) => expired(doc.validUntil, now));
    let result: Response;
    if (
      ["GET", "HEAD"].includes(request.method) &&
      (filterNews || filterDocuments)
    ) {
      const fresh = new Request(request, { method: "GET" });
      for (const name of [
        "if-none-match",
        "if-modified-since",
        "range",
        "if-range",
      ])
        fresh.headers.delete(name);
      result = await env.ASSETS.fetch(fresh);
      if (filterDocuments) result = await currentDocuments(result, now);
      if (filterNews) result = await homeExhibitions(result, now);
      if (request.method === "HEAD")
        result = new Response(null, {
          status: result.status,
          headers: result.headers,
        });
    } else {
      result = await env.ASSETS.fetch(request);
    }
    // 静态文件可能只返回 text/plain，部分浏览器会把中文和 g/m² 按本地编码显示。
    if (
      pathname === "/llms.txt" &&
      result.ok &&
      result.headers.get("content-type")?.startsWith("text/plain")
    ) {
      result = new Response(result.body, result);
      result.headers.set("Content-Type", "text/plain; charset=utf-8");
    }
    return result;
  }
  if (pathname !== "/api/inquiry")
    return json({ ok: false, code: "not_found" }, 404);
  if (request.method !== "POST")
    return json({ ok: false, code: "method_not_allowed" }, 405, {
      Allow: "POST",
    });
  const format = request.headers
    .get("content-type")
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();
  if (format !== "application/json" && format !== "multipart/form-data")
    return json({ ok: false, code: "unsupported_media_type" }, 415);
  let input: unknown;
  let files: Map<string, Files> | undefined;
  try {
    if (format === "multipart/form-data")
      ({ input, files } = await readDesignForm(request));
    else input = await readJson(request);
  } catch (error) {
    if (error instanceof DesignFileError)
      return json(
        { ok: false, code: error.code },
        error.code === "payload_too_large" ? 413 : 400,
      );
    return error instanceof PayloadTooLarge
      ? json({ ok: false, code: "payload_too_large" }, 413)
      : json({ ok: false, code: "invalid_json" }, 400);
  }
  // 蜜罐先于凭据检查和外部调用，静默成功且不发送邮件。
  if (
    input &&
    typeof input === "object" &&
    "website" in input &&
    typeof input.website === "string" &&
    input.website.trim()
  )
    return json({ ok: true });
  const validated = validateInquiryPayload(input);
  if (!validated.ok)
    return json(
      { ok: false, code: "validation_error", fields: validated.fields },
      400,
    );
  if (
    !files &&
    input &&
    typeof input === "object" &&
    "items" in input &&
    Array.isArray(input.items) &&
    input.items.some(
      (item) => item && typeof item === "object" && item.designId,
    )
  ) {
    return json({ ok: false, code: "missing_design" }, 400);
  }
  const names = [
    "TURNSTILE_SECRET_KEY",
    "RESEND_API_KEY",
    "INQUIRY_TO_EMAIL",
    "INQUIRY_FROM_EMAIL",
  ] as const;
  if (
    names.some((name) => {
      const value = env[name]?.trim();
      return !value || value.startsWith("TODO_");
    })
  )
    return json({ ok: false, code: "unavailable" }, 503);
  const data = validated.data;
  const fetcher = dependencies.fetch ?? fetch;
  let verified = false;
  let verification: VerificationDiagnostic = {
    reason: "invalid_response",
    errorCodes: [],
  };
  try {
    const { response, result } = await fetchJsonWithTimeout(
      fetcher,
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: env.TURNSTILE_SECRET_KEY!.trim(),
          response: data.turnstileToken,
          remoteip: request.headers.get("CF-Connecting-IP") ?? undefined,
        }),
      },
    );
    verified =
      response.ok &&
      Boolean(
        result &&
        typeof result === "object" &&
        "success" in result &&
        result.success === true,
      );
    verification = {
      reason: !response.ok
        ? "http_error"
        : result &&
            typeof result === "object" &&
            "success" in result &&
            result.success === false
          ? "rejected"
          : "invalid_response",
      upstreamStatus: response.status,
      errorCodes: verificationErrorCodes(result),
    };
  } catch (error) {
    verification = {
      reason:
        error instanceof UpstreamTimeout
          ? "timeout"
          : error instanceof SyntaxError
            ? "invalid_response"
            : "network_error",
      errorCodes: [],
    };
  }
  if (!verified) {
    // 日志和响应共用白名单诊断，不记录密钥、token、异常文本、IP 或客户资料。
    console.warn("inquiry.turnstile_verification_failed", verification);
    return json({ ok: false, code: "verification_failed", verification }, 403);
  }
  let custom: Awaited<ReturnType<typeof prepareDesign>> | undefined;
  if (files) {
    try {
      const items =
        (input as { items?: { slug: string; designId?: string }[] }).items ??
        [];
      custom = await prepareDesign(
        files,
        data,
        items.filter((i) => i.designId).map((i) => i.slug),
      );
    } catch (error) {
      const code =
        error instanceof DesignFileError ? error.code : "invalid_design";
      return json(
        { ok: false, code },
        code === "payload_too_large" ? 413 : 400,
      );
    }
  }
  const email = buildInquiryEmail(
    data,
    dependencies.now?.() ?? new Date(),
    custom?.designs,
  );
  try {
    const { response, result } = await fetchJsonWithTimeout(
      fetcher,
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: emailBody(
          {
            from: env.INQUIRY_FROM_EMAIL,
            to: [env.INQUIRY_TO_EMAIL],
            reply_to: data.email,
            ...email,
          },
          custom?.attachments,
        ),
      },
      custom ? 60_000 : 10_000,
    );
    if (
      !response.ok ||
      !result ||
      typeof result !== "object" ||
      !("id" in result) ||
      typeof result.id !== "string" ||
      !result.id
    )
      return json({ ok: false, code: "delivery_failed" }, 502);
  } catch {
    return json({ ok: false, code: "delivery_failed" }, 502);
  }
  return json({ ok: true });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await handleRequest(request, env);
    if (
      !new URL(request.url).hostname.endsWith(
        "-dulizhan.pengshang01.workers.dev",
      )
    )
      return response;
    const preview = new Response(response.body, response);
    preview.headers.set("X-Robots-Tag", "noindex, nofollow");
    return preview;
  },
};
