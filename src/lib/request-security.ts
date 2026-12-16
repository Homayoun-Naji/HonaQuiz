/**
 * Defense-in-depth same-origin verification for state-changing API requests.
 * Complements Auth.js `SameSite=Lax` session cookies by blocking cross-origin
 * and subdomain CSRF requests when `Sec-Fetch-Site`, `Origin`, or `Referer`
 * metadata is supplied by the browser.
 */
export function verifySameOriginMutationRequest(
  request: Request
): { ok: true } | { ok: false; status: 403; error: string } {
  const method = (request.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { ok: true };
  }

  const forbidden = {
    ok: false as const,
    status: 403 as const,
    error: "درخواست تغییر اطلاعات از مبدأ غیرمجاز رد شد.",
  };

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (
    secFetchSite &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "none"
  ) {
    return forbidden;
  }

  const expectedHost = resolveExpectedHost(request);
  if (!expectedHost) {
    return forbidden;
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    if (originHeader === "null") {
      return forbidden;
    }
    try {
      const originUrl = new URL(originHeader);
      if (
        (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") ||
        originUrl.host.toLowerCase() !== expectedHost.toLowerCase()
      ) {
        return forbidden;
      }
      return { ok: true };
    } catch {
      return forbidden;
    }
  }

  const refererHeader = request.headers.get("referer")?.trim();
  if (refererHeader) {
    try {
      const refererUrl = new URL(refererHeader);
      if (
        (refererUrl.protocol !== "http:" && refererUrl.protocol !== "https:") ||
        refererUrl.host.toLowerCase() !== expectedHost.toLowerCase()
      ) {
        return forbidden;
      }
    } catch {
      return forbidden;
    }
  }

  return { ok: true };
}

function resolveExpectedHost(request: Request): string | null {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost) {
    return forwardedHost;
  }

  const hostHeader = request.headers.get("host")?.trim();
  if (hostHeader) {
    return hostHeader;
  }

  try {
    const parsedUrl = new URL(request.url);
    return parsedUrl.host || null;
  } catch {
    return null;
  }
}
