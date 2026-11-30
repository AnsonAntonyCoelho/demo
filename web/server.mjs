import { createServer, request } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { redirectPage } from "./page-redirect.mjs";

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml"
};
const port = Number(process.env.PORT || 3000);
const host = process.env.WEB_HOST || "127.0.0.1";
const address = host.includes(":") ? `[${host}]` : host;
const backendPort = Number(process.env.API_PORT || 8080);

function proxy(req, res) {
  const headers = { ...req.headers, host: "127.0.0.1:" + backendPort };
  const upstream = request({ hostname: "127.0.0.1", port: backendPort, method: req.method, path: req.url, headers }, response => {
    res.writeHead(response.statusCode, response.headers);
    response.pipe(res);
  });
  upstream.setTimeout(120000, () => upstream.destroy());
  upstream.on("error", () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "The app is temporarily unavailable. Try again later." }));
  });
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
}

createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (path.startsWith("/api/")) return proxy(req, res);
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    if (redirectPage(req, res)) return;
    const file = resolve(root, "." + (path.endsWith("/") ? path + "index.html" : path));
    if (!file.startsWith(resolve(root) + sep)) {
      res.writeHead(404).end();
      return;
    }
    if (!(await stat(file)).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("Content-Type", mime[extname(file)] || "application/octet-stream");
    if (req.method === "HEAD") return res.end();
    const stream = createReadStream(file);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  } catch {
    res.writeHead(404).end("File not found");
  }
}).listen(port, host, () => console.log(`Laptop Finder is available at ${process.env.APP_ORIGIN || `http://${address}:${port}`}`));
