import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { redirectPage } from "./page-redirect.mjs";

function configureRedirects(server) {
  server.middlewares.use((req, res, next) => {
    if (!redirectPage(req, res)) next();
  });
}

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        home: fileURLToPath(new URL("./homepage/index.html", import.meta.url)),
        brand: fileURLToPath(new URL("./brandpage/index.html", import.meta.url)),
        compare: fileURLToPath(new URL("./compare/index.html", import.meta.url)),
        product: fileURLToPath(new URL("./productinfopage/index.html", import.meta.url)),
        devices: fileURLToPath(new URL("./homepage/devices.html", import.meta.url)),
        login: fileURLToPath(new URL("./login/index.html", import.meta.url))
      }
    }
  },
  plugins: [tailwindcss(), {
    name: "page-redirects",
    configureServer: configureRedirects,
    configurePreviewServer: configureRedirects
  }],
  server: { proxy: { "/api": "http://127.0.0.1:8080" } }
});
