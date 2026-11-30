const catalogCacheName = "laptop-finder-catalog-v1";
const catalogCacheLifetime = 5 * 60 * 1000;
const summaryFailureLifetime = 60 * 1000;
let cacheGeneration = 0;

function catalogCacheKey(path, method, json) {
  const [route, query] = path.split("?");
  if (method === "GET" && /^(?:\/products(?:\/[^/]+(?:\/price-check)?)?|\/account\/products\/[^/]+)$/.test(route)) {
    const params = new URLSearchParams(query);
    params.sort();
    return route + "?" + params.toString();
  }
  if (method === "POST" && ["/ai/price-review", "/ai/upgrade-review"].includes(path)) {
    return path + " " + JSON.stringify(json);
  }
  return null;
}

function readCatalogCache() {
  try {
    const entries = JSON.parse(sessionStorage.getItem(catalogCacheName));
    return new Map(Array.isArray(entries) ? entries : []);
  } catch {
    return new Map();
  }
}

function writeCatalogCache(key, entry) {
  try {
    const entries = readCatalogCache();
    for (const [oldKey, oldEntry] of entries) {
      if (oldEntry.expires <= Date.now()) entries.delete(oldKey);
    }
    entries.delete(key);
    entries.set(key, entry);
    sessionStorage.setItem(catalogCacheName, JSON.stringify([...entries].slice(-40)));
  } catch { /* Requests still work if browser storage is unavailable. */ }
}

export async function requestApi(path, { method = "GET", json, form, signal } = {}) {
  signal?.throwIfAborted();
  const key = form ? null : catalogCacheKey(path, method, json);
  const generation = cacheGeneration;
  const entry = key == null ? undefined : readCatalogCache().get(key);
  if (entry?.expires > Date.now()) {
    if (entry.error) throw Object.assign(new Error(entry.error.message), { status: entry.error.status });
    return entry.payload;
  }

  const headers = { "X-Laptop-App": "1" };
  if (json !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    const { token } = await requestApi("/auth/csrf", { signal });
    headers["X-XSRF-TOKEN"] = token;
  }
  const response = await fetch("/api" + path, {
    method, headers, body: form || (json === undefined ? undefined : JSON.stringify(json)), signal
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const fallback = response.status === 413 ? "Choose an image up to 5 MB." : "The request failed. Try again.";
    const message = typeof payload?.message === "string" ? payload.message : "";
    const internal = response.status >= 500 || /\b(?:gemini|rapidapi|z\.ai|spring boot|api key|ai provider)\b/i.test(message);
    const unavailable = path.startsWith("/ai/") ? "This feature is temporarily unavailable. Try again later."
      : "We couldn’t load this information right now. Try again later.";
    const error = new Error(internal ? unavailable : message || fallback);
    error.status = response.status;
    if (key && method === "POST" && response.status >= 500 && generation === cacheGeneration) {
      writeCatalogCache(key, {
        expires: Date.now() + summaryFailureLifetime, error: { message: error.message, status: error.status }
      });
    }
    throw error;
  }
  if (key && payload != null && generation === cacheGeneration) {
    writeCatalogCache(key, { expires: Date.now() + catalogCacheLifetime, payload });
  }
  if (method === "POST" && ["/auth/login", "/auth/logout", "/auth/verify"].includes(path)) {
    cacheGeneration++;
    try { sessionStorage.removeItem(catalogCacheName); } catch { /* Browser storage is optional. */ }
  }
  return payload;
}

