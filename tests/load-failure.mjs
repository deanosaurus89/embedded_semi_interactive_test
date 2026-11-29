import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "/tmp/ppt/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const port = 4194;

function send(res, code, body, type) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(code, { "Content-Type": type || "text/plain", "Cache-Control": "no-store" });
  res.end(buf);
}

let hangModel = false;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/api/hang") {
    hangModel = true;
    return send(res, 200, "ok");
  }
  if (url.pathname === "/api/version") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end('{"error":"kein Helfer"}');
    return;
  }
  if (url.pathname.endsWith("/models/milkyway.obj")) {
    if (hangModel) return;
    return send(res, 404, "missing model", "text/plain");
  }
  const file = path.normalize(path.join(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, "missing");
  const ext = path.extname(file);
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".obj": "model/obj" };
  send(res, 200, fs.readFileSync(file), types[ext] || "application/octet-stream");
});

await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage();
page.on("pageerror", (error) => console.error("PAGE", error.message));
page.setDefaultTimeout(20000);
await page.goto(`http://127.0.0.1:${port}/index.html?modelTimeout=1`, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => (document.getElementById("steps")?.textContent || "").includes("Projekt"), { timeout: 4000 });
const during = await page.evaluate(() => {
  const button = document.getElementById("prepare");
  const rect = button.getBoundingClientRect();
  const top = document.elementFromPoint(rect.left + 8, rect.top + 8);
  return { steps: document.getElementById("steps").textContent.includes("Ansicht"), hit: top?.id || top?.textContent };
});
if (!during.steps || during.hit !== "prepare") throw new Error(`Kopfzeile blockiert: ${JSON.stringify(during)}`);
await page.waitForFunction(() => {
  const retry = document.getElementById("load-retry");
  const text = document.getElementById("loading-text")?.textContent || "";
  return retry && !retry.hidden && /nicht gefunden|Zeitüberschreitung|geladen/.test(text);
}, { timeout: 8000 });
const failed = await page.evaluate(() => ({
  text: document.getElementById("loading-text").textContent,
  retry: !document.getElementById("load-retry").hidden,
  steps: document.getElementById("steps").textContent.replace(/\s+/g, " ").trim(),
}));
if (!failed.retry || !failed.steps.includes("Projekt")) throw new Error(JSON.stringify(failed));
await fetch(`http://127.0.0.1:${port}/api/hang`);
const hung = await browser.newPage();
hung.on("pageerror", (error) => console.error("PAGE", error.message));
await hung.goto(`http://127.0.0.1:${port}/index.html?modelTimeout=1`, { waitUntil: "domcontentloaded" });
await hung.waitForFunction(() => (document.getElementById("steps")?.textContent || "").includes("Projekt"), { timeout: 4000 });
await hung.waitForFunction(() => (document.getElementById("loading-text")?.textContent || "").includes("Zeitüberschreitung"), { timeout: 8000 });
const retry = await hung.$eval("#load-retry", (el) => !el.hidden);
if (!retry) throw new Error("Haenger ohne Erneut-versuchen");
await browser.close();
server.close();
console.log("load-failure ok", failed.text);
