const CACHE_NAME = "shengxi-shell-v9";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./src/app.js",
  "./src/core.js",
  "./src/demo.js",
  "./src/cet4-builtins.js",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/audio/coffee-river.wav",
  "./assets/audio/night-train.wav",
  "./assets/audio/better-meeting.wav",
  "./assets/audio/cet4-2025-12-1.mp3",
  "./assets/audio/cet4-2026-06-2.mp3",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  if (request.headers.has("range")) {
    event.respondWith(handleRangeRequest(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    return (
      (await cache.match(request)) ??
      (await cache.match("./index.html")) ??
      Response.error()
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const refresh = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  return cached ?? (await refresh) ?? Response.error();
}

async function handleRangeRequest(request) {
  try {
    const range = request.headers.get("range");
    const match = range?.match(/^bytes=(\d*)-(\d*)$/i);
    const normalRequest = new Request(request.url, {
      method: "GET",
      credentials: request.credentials,
    });
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(normalRequest);
    if (!match || !response) return fetch(request);

    const buffer = await response.arrayBuffer();
    const total = buffer.byteLength;
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2]
      ? Math.min(Number(match[2]), total - 1)
      : total - 1;
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start >= total ||
      end < start
    ) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      });
    }

    return new Response(buffer.slice(start, end + 1), {
      status: 206,
      statusText: "Partial Content",
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Content-Length": String(end - start + 1),
        "Content-Type":
          response.headers.get("Content-Type") ?? "application/octet-stream",
      },
    });
  } catch {
    return fetch(request);
  }
}
