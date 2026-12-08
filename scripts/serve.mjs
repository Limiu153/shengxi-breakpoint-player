import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const port = Number(process.env.PORT) || 4173;
const host = process.env.HOST || "0.0.0.0";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".woff2": "font/woff2",
};

const server = createServer((request, response) => {
  if (!request.url) {
    respond(response, 400, "Bad Request");
    return;
  }

  const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";

  const target = normalize(join(root, pathname));
  if (
    (target !== root && !target.startsWith(`${root}${sep}`)) ||
    !existsSync(target) ||
    !statSync(target).isFile()
  ) {
    if (!extname(pathname)) {
      serveFile(join(root, "index.html"), request, response);
      return;
    }
    respond(response, 404, "Not Found");
    return;
  }

  serveFile(target, request, response);
});

function serveFile(path, request, response) {
  const stat = statSync(path);
  const extension = extname(path).toLowerCase();
  const contentType = mimeTypes[extension] ?? "application/octet-stream";
  const range = request.headers.range;

  response.setHeader("Accept-Ranges", "bytes");
  response.setHeader("Content-Type", contentType);
  response.setHeader(
    "Cache-Control",
    extension === ".html" || extension === ".js" || extension === ".css"
      ? "no-cache"
      : "public, max-age=86400",
  );

  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) {
      response.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      response.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2]
      ? Math.min(Number(match[2]), stat.size - 1)
      : stat.size - 1;
    if (start >= stat.size || end < start) {
      response.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      response.end();
      return;
    }

    response.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Content-Length": end - start + 1,
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(path, { start, end }).pipe(response);
    return;
  }

  response.writeHead(200, { "Content-Length": stat.size });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  createReadStream(path).pipe(response);
}

function respond(response, status, message) {
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(message),
  });
  response.end(message);
}

server.listen(port, host, () => {
  console.log(`声隙已启动: http://localhost:${port}`);
});
