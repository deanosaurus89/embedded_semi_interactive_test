import { startE2EServer, port } from "./e2e-server.mjs";
import playwright from "/tmp/pwtest/node_modules/playwright-core/index.js";

const { chromium } = playwright;

const server = await startE2EServer();
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(60000);
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("response", (response) => {
  if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
});

await page.goto(`http://127.0.0.1:${port}/index.html?probe=1`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("#project-search");
const version = await page.locator("#app-version").innerText();
if (!version.includes("Page 1.3.1") || !version.includes("Helper 1.3.1")) throw new Error(version);

await page.fill("#project-q", "cover");
await page.click("#project-search");
await page.waitForFunction(() => document.querySelectorAll("#project-results button").length >= 13);
const firstPage = await page.locator("#project-results button").count();
const moreHidden = await page.locator("#project-more").isHidden();
if (!moreHidden) throw new Error("More should stay hidden when every match fits");
const all = await page.locator("#project-results").innerText();
if (!/Demo Cover Project 0/.test(all) || !/Demo Cover Project 12/.test(all)) throw new Error(all);
await page.screenshot({ path: "/opt/cursor/artifacts/v13-search.png" });

await page.locator("#project-results button", { hasText: "Demo Cover Project 0" }).click();
await page.waitForSelector("#piece-results button");
const hashes = [];
for (const name of ["Part A", "Part B", "Part C"]) {
  if (name !== "Part A") await page.click("#wizard-back");
  await page.locator("#piece-results button", { hasText: name }).click();
  await page.waitForFunction((previous) => document.body.dataset.loadedModel && document.body.dataset.loadedModel !== previous, hashes.at(-1) || "");
  hashes.push(await page.evaluate(() => document.body.dataset.loadedModel));
}
if (new Set(hashes).size !== 3) throw new Error(hashes.join(","));
await page.screenshot({ path: "/opt/cursor/artifacts/v13-reference.png" });

await page.click("#models-next");
await page.waitForSelector("#control-results input");
const controlText = await page.locator("#control-results").innerText();
if (!controlText.includes("Bore 1") || !controlText.includes("Diameter") || /[0-9a-f]{8}-[0-9a-f]{4}/i.test(controlText)) {
  throw new Error(controlText);
}
for (const box of await page.locator("#control-results input").all()) await box.check();
await page.click("#controls-apply");
await page.waitForSelector("#assign-confirm", { state: "visible" });
await page.screenshot({ path: "/opt/cursor/artifacts/v13-panel.png" });

async function hitPoint() {
  return page.evaluate(() => {
    const view = document.getElementById("view");
    const rect = view.getBoundingClientRect();
    for (let y = 0.35; y <= 0.7; y += 0.05) {
      for (let x = 0.25; x <= 0.7; x += 0.05) {
        const clientX = rect.left + rect.width * x;
        const clientY = rect.top + rect.height * y;
        if (window.__probe.hit(clientX, clientY)) return { x: clientX, y: clientY };
      }
    }
    return null;
  });
}

async function clickModel(times) {
  const points = await page.evaluate((count) => {
    const view = document.getElementById("view");
    const rect = view.getBoundingClientRect();
    const found = [];
    for (let y = 0.28; y <= 0.78; y += 0.07) {
      for (let x = 0.18; x <= 0.72; x += 0.07) {
        const clientX = rect.left + rect.width * x;
        const clientY = rect.top + rect.height * y;
        const hit = window.__probe.hit(clientX, clientY);
        if (!hit?.point) continue;
        const far = found.every((item) => Math.hypot(item.wx - hit.point.x, item.wy - hit.point.y, item.wz - hit.point.z) > 8);
        if (!far) continue;
        found.push({ x: clientX, y: clientY, wx: hit.point.x, wy: hit.point.y, wz: hit.point.z });
        if (found.length >= count) return found;
      }
    }
    return found;
  }, times);
  if (points.length < times) throw new Error(`only ${points.length} hits`);
  await page.evaluate((spots) => {
    const view = document.getElementById("view");
    for (const point of spots) {
      const common = { bubbles: true, cancelable: true, clientX: point.x, clientY: point.y, button: 0, pointerId: 1, pointerType: "mouse" };
      view.dispatchEvent(new PointerEvent("pointerdown", { ...common, buttons: 1 }));
      view.dispatchEvent(new PointerEvent("pointerup", { ...common, buttons: 0 }));
    }
  }, points);
}

async function assertLeader(key) {
  try {
    await page.waitForFunction((id) => {
      const point = window.__probe.leaderWorld(id);
      const center = window.__probe.previewCenter();
      if (!point) return false;
      if (!center) return true;
      const distance = Math.hypot(point.x - center.x, point.y - center.y, point.z - center.z);
      return distance < 30;
    }, key, { timeout: 8000 });
  } catch (error) {
    const info = await page.evaluate((id) => ({
      status: document.getElementById("pick-status")?.textContent,
      tool: document.getElementById("tool")?.value,
      point: window.__probe.leaderWorld(id),
      center: window.__probe.previewCenter(),
      lines: document.querySelectorAll("#leaders line").length,
    }), key);
    throw new Error(JSON.stringify(info));
  }
}

const order = [
  ["#type-seg [data-tool=Kreis]", 3, "ctl-circle", false],
  ["#type-seg [data-tool=Ebene]", 3, "ctl-plane", false],
  ["#type-seg [data-tool=Surface]", 0, "ctl-surface", true],
  ["[data-anchor=point]", 1, "ctl-point", false],
];
await page.uncheck("#snap");
for (const [selector, clicks, key, brush] of order) {
  await page.click(selector);
  if (brush) {
    await page.locator("#brush-radius").evaluate((input) => {
      input.value = "40";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const point = await hitPoint();
    if (!point) throw new Error("brush hit");
    await page.evaluate((spot) => {
      const view = document.getElementById("view");
      const down = { bubbles: true, cancelable: true, clientX: spot.x, clientY: spot.y, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse" };
      view.dispatchEvent(new PointerEvent("pointerdown", down));
      view.dispatchEvent(new PointerEvent("pointermove", { ...down, clientX: spot.x + 24, clientY: spot.y + 8 }));
      view.dispatchEvent(new PointerEvent("pointerup", { ...down, buttons: 0, clientX: spot.x + 24, clientY: spot.y + 8 }));
    }, point);
    await page.waitForFunction(() => Number((document.getElementById("brush-count")?.textContent || "0").replace(/\D/g, "")) > 0);
    await page.screenshot({ path: "/opt/cursor/artifacts/v13-brush.png" });
  } else {
    await clickModel(clicks);
  }
  await assertLeader(key);
  if (key === "ctl-circle") await page.screenshot({ path: "/opt/cursor/artifacts/v13-markers.png" });
  const warning = await page.locator("body").innerText();
  if (warning.includes("not on the geometry")) throw new Error("anchor warning before confirm");
  await page.click("#assign-confirm");
}
await page.screenshot({ path: "/opt/cursor/artifacts/v13-markers.png" });
await page.click("#assign-confirm");
await page.waitForSelector("#embed-open", { state: "visible" });
const point = await hitPoint();
if (point) {
  await page.evaluate((spot) => {
    const view = document.getElementById("view");
    const common = { bubbles: true, cancelable: true, clientX: spot.x, clientY: spot.y, button: 0, pointerId: 1, pointerType: "mouse" };
    view.dispatchEvent(new PointerEvent("pointerdown", { ...common, buttons: 1 }));
    view.dispatchEvent(new PointerEvent("pointerup", { ...common, buttons: 0 }));
  }, point);
}
const viewClean = await page.evaluate(() => ({
  brush: document.getElementById("brush-ring")?.hidden !== false,
  snap: document.getElementById("snap-hover")?.hidden !== false,
  toast: document.getElementById("toast")?.hidden !== false,
  cursor: getComputedStyle(document.getElementById("view")).cursor,
  editing: document.body.classList.contains("is-editing"),
}));
if (!viewClean.brush || !viewClean.snap || !viewClean.toast || viewClean.editing || viewClean.cursor === "crosshair") {
  throw new Error(JSON.stringify(viewClean));
}
await page.screenshot({ path: "/opt/cursor/artifacts/v131-view.png" });
const flags = await page.locator("#flags").innerText();
if (!flags.includes("Bore 1") || !flags.includes("Cp") || flags.includes("No values") || /[0-9a-f]{8}-[0-9a-f]{4}/i.test(flags)) {
  throw new Error(flags);
}
if (flags.includes("not on the geometry")) throw new Error(flags);
const selected = await page.locator("#timeline-selected").innerText();
if (!/\([1-9]/.test(selected)) throw new Error(selected);
await page.screenshot({ path: "/opt/cursor/artifacts/v13-stats.png" });

await page.click("#save-view-main");
await page.fill("#view-name", "line-a");
await page.click("#view-save-ok");
await page.click("#embed-open");
await page.waitForSelector("#iframe-snippet");
const snippet = await page.locator("#iframe-snippet").inputValue();
if (!snippet.includes("view=line-a")) throw new Error(snippet);
await page.screenshot({ path: "/opt/cursor/artifacts/v13-embed.png" });

const banner = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await banner.request.post(`http://127.0.0.1:${port}/api/test/version?v=1.1.0`);
await banner.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "domcontentloaded" });
await banner.waitForSelector("#version-banner");
await banner.screenshot({ path: "/opt/cursor/artifacts/v13-banner.png" });
await banner.close();

await browser.close();
await server.close();
if (errors.length) throw new Error(errors.join("\n"));
console.log("e2e ok", { firstPage, hashes, selected });
