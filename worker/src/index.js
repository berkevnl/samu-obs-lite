// Gizlilik: Bu Worker istek gövdesini (şifre, form verileri) kaydetmez, loglamaz ve
// önbelleğe almaz. Gövde yalnızca yönlendirme takibi için bellekte tutulur ve
// istek bitince serbest bırakılır. Hata yanıtları gövde içeriğini yansıtmaz.
// Observability kapalıdır (wrangler.toml).
const TARGET_ORIGIN = "https://obs.samsun.edu.tr";
const MAX_REDIRECTS = 5;
// Haber ve duyurular için üniversite ana sayfası ile duyuru sayfaları okunur.
// Duyuru sayfaları yalnızca samsun.edu.tr alanındaki https adreslerinden seçilir.
const SITE_HOME_PATH = "/__site/home";
const SITE_HOME_URL = "https://samsun.edu.tr/";
const SITE_ANNOUNCEMENT_PATH = "/__site/announcement";
const SITE_FILE_PATH = "/__site/file";
const MAX_SITE_REDIRECTS = 3;
const MAX_SITE_FILE_BYTES = 5 * 1024 * 1024;

const ALLOWED_METHODS = new Set(["GET", "POST", "OPTIONS"]);

function buildCorsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-OBS-Cookie, X-OBS-Referer",
    "Access-Control-Expose-Headers":
      "X-OBS-Set-Cookie, X-OBS-Final-Url, X-OBS-Status",
    "Access-Control-Max-Age": "86400",
  };
}

function parseCookieHeader(cookieStr) {
  const jar = new Map();
  if (!cookieStr) return jar;
  for (const part of cookieStr.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) jar.set(name, value);
  }
  return jar;
}

function extractSetCookies(headers) {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const raw = headers.get("set-cookie");
  return raw ? [raw] : [];
}

function mergeSetCookies(jar, headers) {
  for (const entry of extractSetCookies(headers)) {
    const semi = entry.indexOf(";");
    const pair = (semi === -1 ? entry : entry.slice(0, semi)).trim();
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (name) jar.set(name, value);
  }
}

function serializeCookieJar(jar) {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function sanitizeReferer(rawReferer) {
  if (!rawReferer) return `${TARGET_ORIGIN}/oibs/std/login.aspx`;
  try {
    const resolved = new URL(rawReferer, TARGET_ORIGIN);
    if (resolved.origin === TARGET_ORIGIN) return resolved.toString();
  } catch {
    // Fallback to login page referer
  }
  return `${TARGET_ORIGIN}/oibs/std/login.aspx`;
}

// Yalnızca üniversitenin https adresleri (samsun.edu.tr ve alt alan adları) kabul edilir.
function toAllowedSiteUrl(rawUrl) {
  if (!rawUrl) return null;
  let target;
  try {
    target = new URL(rawUrl);
  } catch {
    return null;
  }
  const trusted = target.hostname === "samsun.edu.tr" || target.hostname.endsWith(".samsun.edu.tr");
  // OBS'nin kendisi bu yoldan okunmaz; kendi Worker yolu vardır.
  if (target.hostname === "obs.samsun.edu.tr") return null;
  if (target.protocol !== "https:" || !trusted || target.username || target.password) return null;
  return target.toString();
}

// İstemciden gelen çerez, başlık veya parametre iletilmez; yalnızca herkese açık sayfa okunur.
async function fetchSitePage(siteUrl, corsHeaders, { file = false } = {}) {
  try {
    // Duyuru adresleri çoğunlukla alt alan adına yönlenir (ör. sks.samsun.edu.tr).
    // Her yönlendirme aynı kurala göre yeniden doğrulanır.
    let currentUrl = siteUrl;
    let upstream = null;
    for (let hop = 0; hop <= MAX_SITE_REDIRECTS; hop += 1) {
      upstream = await fetch(currentUrl, {
        headers: { Accept: file ? "*/*" : "text/html", "Accept-Language": "tr-TR,tr;q=0.9" },
        redirect: "manual",
      });
      const location = upstream.headers.get("Location");
      if (upstream.status < 300 || upstream.status >= 400 || !location) break;
      const next = toAllowedSiteUrl(new URL(location, currentUrl).toString());
      if (!next) {
        return new Response("Blocked external redirect", { status: 502, headers: corsHeaders });
      }
      currentUrl = next;
    }
    if (upstream.status !== 200) {
      return new Response("Site unavailable", { status: 502, headers: corsHeaders });
    }
    if (file) {
      // Yalnızca küçük Excel tabloları iletilir; başka dosya türleri ve büyük dosyalar reddedilir.
      const path = new URL(currentUrl).pathname.toLowerCase();
      const declared = Number(upstream.headers.get("Content-Length") || 0);
      if (!/\.xlsx$/.test(path) || declared > MAX_SITE_FILE_BYTES) {
        return new Response("Unsupported file", { status: 415, headers: corsHeaders });
      }
      const data = await upstream.arrayBuffer();
      if (data.byteLength > MAX_SITE_FILE_BYTES) {
        return new Response("File too large", { status: 413, headers: corsHeaders });
      }
      return new Response(data, {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/octet-stream", "Cache-Control": "no-store" },
      });
    }
    return new Response(upstream.body, {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch {
    return new Response("Site unavailable", { status: 502, headers: corsHeaders });
  }
}

export default {
  async fetch(request) {
    const corsHeaders = buildCorsHeaders();

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (!ALLOWED_METHODS.has(request.method)) {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: corsHeaders,
      });
    }

    const reqUrl = new URL(request.url);

    if (reqUrl.pathname === "/__health") {
      return new Response(
        JSON.stringify({ ok: true, target: TARGET_ORIGIN }),
        {
          status: 200,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          },
        }
      );
    }

    if (reqUrl.pathname === SITE_HOME_PATH) {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
      }
      return fetchSitePage(SITE_HOME_URL, corsHeaders);
    }

    if (reqUrl.pathname === SITE_ANNOUNCEMENT_PATH) {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
      }
      const siteUrl = toAllowedSiteUrl(reqUrl.searchParams.get("url"));
      if (!siteUrl) {
        return new Response("Forbidden target", { status: 403, headers: corsHeaders });
      }
      return fetchSitePage(siteUrl, corsHeaders);
    }

    if (reqUrl.pathname === SITE_FILE_PATH) {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
      }
      const fileUrl = toAllowedSiteUrl(reqUrl.searchParams.get("url"));
      if (!fileUrl) {
        return new Response("Forbidden target", { status: 403, headers: corsHeaders });
      }
      return fetchSitePage(fileUrl, corsHeaders, { file: true });
    }

    let currentUrl = new URL(reqUrl.pathname + reqUrl.search, TARGET_ORIGIN);
    if (currentUrl.origin !== TARGET_ORIGIN) {
      return new Response("Forbidden target", { status: 403, headers: corsHeaders });
    }

    const cookieJar = parseCookieHeader(request.headers.get("X-OBS-Cookie"));
    const bodyBuffer =
      request.method === "POST" ? await request.arrayBuffer() : null;

    let method = request.method;
    let payload = bodyBuffer;
    const contentType = request.headers.get("Content-Type");
    const referer = sanitizeReferer(request.headers.get("X-OBS-Referer"));

    let upstreamRes = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const upstreamHeaders = new Headers();
      upstreamHeaders.set("Origin", TARGET_ORIGIN);
      upstreamHeaders.set("Referer", referer);
      upstreamHeaders.set(
        "Accept",
        request.headers.get("Accept") ||
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8"
      );
      upstreamHeaders.set("Accept-Language", "tr-TR,tr;q=0.9,en;q=0.8");

      if (method === "POST" && contentType) {
        upstreamHeaders.set("Content-Type", contentType);
      }

      const cookieHeader = serializeCookieJar(cookieJar);
      if (cookieHeader) {
        upstreamHeaders.set("Cookie", cookieHeader);
      }

      upstreamRes = await fetch(currentUrl.toString(), {
        method,
        headers: upstreamHeaders,
        body: method === "POST" ? payload : undefined,
        redirect: "manual",
      });

      mergeSetCookies(cookieJar, upstreamRes.headers);

      const isRedirect =
        upstreamRes.status >= 300 &&
        upstreamRes.status < 400 &&
        upstreamRes.headers.has("Location");

      if (!isRedirect) {
        break;
      }

      const nextUrl = new URL(
        upstreamRes.headers.get("Location"),
        currentUrl.toString()
      );
      if (nextUrl.origin !== TARGET_ORIGIN) {
        return new Response("Blocked external redirect", {
          status: 502,
          headers: corsHeaders,
        });
      }

      currentUrl = nextUrl;
      if (upstreamRes.status !== 307 && upstreamRes.status !== 308) {
        method = "GET";
        payload = null;
      }
    }

    const responseHeaders = new Headers(corsHeaders);
    const upstreamType = upstreamRes.headers.get("Content-Type");
    if (upstreamType) {
      responseHeaders.set("Content-Type", upstreamType);
    }
    responseHeaders.set("Cache-Control", "no-store");
    responseHeaders.set("X-OBS-Final-Url", currentUrl.pathname + currentUrl.search);
    responseHeaders.set("X-OBS-Status", String(upstreamRes.status));

    const mergedCookies = serializeCookieJar(cookieJar);
    if (mergedCookies) {
      responseHeaders.set("X-OBS-Set-Cookie", mergedCookies);
    }

    // İstek gövdesi artık gerekli değil; referansı bırak.
    payload = null;
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });
  },
};
