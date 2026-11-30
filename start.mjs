import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.env.PORT || 3000);
const apiPort = Number(process.env.API_PORT || 8080);
const webHost = process.env.WEB_HOST || "127.0.0.1";
const webAddress = webHost.includes(":") ? `[${webHost}]` : webHost;
const origin = process.env.APP_ORIGIN || `http://${webAddress}:${port}`;
const webCheck = webHost === "0.0.0.0" || webHost === "::" ? "http://127.0.0.1:" + port : `http://${webAddress}:${port}`;
const backend = "http://127.0.0.1:" + apiPort;
const path = relative => fileURLToPath(new URL(relative, import.meta.url));
const children = [];
let stopping = false;

function close(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}

function run(command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: "inherit" });
  children.push(child);
  child.once("error", error => {
    console.error(error.message);
    close(1);
  });
  child.once("exit", code => close(code ?? 1));
}

process.once("SIGINT", () => close(0));
process.once("SIGTERM", () => close(0));

try {
  if (!process.env.APP_ORIGIN && (webHost === "0.0.0.0" || webHost === "::")) {
    throw new Error("Set APP_ORIGIN to the address browsers use to open the app.");
  }
  for (const url of [backend, webCheck]) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(600) });
      throw new Error("A server is already running at " + url + ". Stop it or set PORT and API_PORT.");
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
    }
  }
  run("java", ["-jar", "demo-ui.jar", "--server.port=" + apiPort, "--app.origin=" + origin], path("./api/"));
  const deadline = Date.now() + 30000;
  while (!stopping) {
    try {
      const response = await fetch(backend + "/api/auth/csrf", { signal: AbortSignal.timeout(800) });
      if (response.ok) break;
    } catch { /* Spring Boot is still starting. */ }
    if (Date.now() >= deadline) throw new Error("The backend didn’t become ready within 30 seconds.");
    await delay(250);
  }
  if (!stopping) run(process.execPath, ["server.mjs"], path("./web/"));
} catch (error) {
  console.error(error.message);
  close(1);
}
