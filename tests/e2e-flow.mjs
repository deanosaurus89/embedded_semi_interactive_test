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
if (!version.includes("Page 1.6.1") || !version.includes("Helper 1.6.1")) throw new Error(version);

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
await page.locator("#piece-results button", { hasText: "Two models" }).click();
await page.waitForFunction(() => {
  const loaded = document.body.dataset.loadedModel || "";
  const boxes = document.querySelectorAll("#model-results input");
  return loaded.includes("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
    && loaded.includes("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
    && boxes.length >= 2
    && [...boxes].filter((box) => box.checked).length >= 2;
});
const modelTitle = await page.locator("#wizard h2").innerText();
if (/^Choose/.test(modelTitle)) throw new Error(modelTitle);
await page.screenshot({ path: "/opt/cursor/artifacts/v14-models.png" });
await page.click("#wizard-back");
await page.waitForSelector("#piece-results button");
const expectedHash = {
  "Part A": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "Part B": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "Part C": "cccccccccccccccccccccccccccccccccccccccc",
};
const hashes = [];
for (const name of ["Part A", "Part B", "Part C"]) {
  if (name !== "Part A") await page.click("#wizard-back");
  await page.locator("#piece-results button", { hasText: name }).click();
  await page.waitForFunction((hash) => document.body.dataset.loadedModel === hash, expectedHash[name]);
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
const prepareCursor = await page.evaluate(() => getComputedStyle(document.getElementById("view")).cursor);
if (prepareCursor === "grab" || prepareCursor === "grabbing" || prepareCursor === "crosshair") throw new Error(`prepare cursor ${prepareCursor}`);
await page.click("#dock-collapse");
await page.waitForSelector("#dock-restore", { state: "visible" });
await page.waitForSelector("#finish-float", { state: "visible" });
if ((await page.locator("#finish-float").innerText()) !== "Finish prepare") throw new Error("finish label");
await page.screenshot({ path: "/opt/cursor/artifacts/v16-finish.png" });
await page.click("#dock-restore");
await page.waitForSelector("#finish-float", { state: "hidden" });
await page.evaluate(() => window.__probe.setPanelHeight(20));
await page.waitForSelector("#finish-float", { state: "visible" });
await page.waitForSelector("#dock-restore", { state: "visible" });
await page.click("#dock-restore");
await page.waitForSelector("#finish-float", { state: "hidden" });
await page.screenshot({ path: "/opt/cursor/artifacts/v14-restore.png" });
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
    const painted = await page.evaluate(() => window.__probe.triangleCount());
    await page.evaluate(() => window.__probe.nudgeCamera());
    const point2 = await hitPoint();
    if (!point2) throw new Error("brush hit after rotate");
    await page.evaluate((spot) => {
      const view = document.getElementById("view");
      const down = { bubbles: true, cancelable: true, clientX: spot.x, clientY: spot.y + 30, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse" };
      view.dispatchEvent(new PointerEvent("pointerdown", down));
      view.dispatchEvent(new PointerEvent("pointermove", { ...down, clientX: spot.x + 16, clientY: spot.y + 36 }));
      view.dispatchEvent(new PointerEvent("pointerup", { ...down, buttons: 0, clientX: spot.x + 16, clientY: spot.y + 36 }));
    }, point2);
    await page.waitForFunction((count) => window.__probe.triangleCount() >= count && window.__probe.lockedGeom() === false, painted);
    await page.screenshot({ path: "/opt/cursor/artifacts/v13-brush.png" });
  } else {
    await clickModel(clicks);
    if (key === "ctl-circle") {
      await page.click("#fit-cancel");
      await page.waitForFunction(() => window.__probe.pickCount() === 0 && window.__probe.lockedGeom() === false);
      await clickModel(clicks);
      await page.waitForFunction(() => window.__probe.pickCount() === 3);
      await page.screenshot({ path: "/opt/cursor/artifacts/v16-clear.png" });
    }
  }
  await assertLeader(key);
  if (key === "ctl-circle") {
    await page.waitForFunction(() => document.getElementById("blk-label")?.classList.contains("act") && document.getElementById("blk-foot")?.classList.contains("act"));
    const step = await page.locator("#pick-status").innerText();
    if (!/annotation/i.test(step)) throw new Error(step);
    await page.screenshot({ path: "/opt/cursor/artifacts/v14-annotation.png" });
    await page.screenshot({ path: "/opt/cursor/artifacts/v13-markers.png" });
  }
  const warning = await page.locator("body").innerText();
  if (warning.includes("not on the geometry")) throw new Error("anchor warning before confirm");
  await page.click("#assign-confirm");
  if (key === "ctl-circle" || key === "ctl-plane" || key === "ctl-surface") {
    await page.waitForFunction((id) => {
      const kept = window.__probe.geometryCount() + window.__probe.savedBrushes();
      return kept >= 1 && window.__probe.featureStillThere(id);
    }, key);
  }
  if (key === "ctl-surface") {
    await page.waitForFunction(() => window.__probe.featureStillThere("ctl-circle") && window.__probe.featureStillThere("ctl-plane") && window.__probe.featureStillThere("ctl-surface"));
    await page.screenshot({ path: "/opt/cursor/artifacts/v161-three.png" });
  }
  if (key === "ctl-circle") {
    await page.locator("#merkmal-chips button").first().click();
    await page.click("#redefine-geometry");
    await page.waitForFunction(() => window.__probe.pickCount() === 0 && window.__probe.lockedGeom() === false);
    await clickModel(3);
    await page.screenshot({ path: "/opt/cursor/artifacts/v16-redefine.png" });
    await page.click("#assign-confirm");
  }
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
if (!viewClean.brush || !viewClean.snap || !viewClean.toast || viewClean.editing || viewClean.cursor === "crosshair" || viewClean.cursor === "none" || viewClean.cursor === "grab" || viewClean.cursor === "grabbing") {
  throw new Error(JSON.stringify(viewClean));
}
const header = await page.locator(".toolbar").innerText();
if (!/Updated \d{2}:\d{2}/.test(header) || !/Last 20/.test(header) || !/Page 1\.6\.1/.test(header)) {
  throw new Error(header);
}
await page.screenshot({ path: "/opt/cursor/artifacts/v14-header.png" });
const readCamera = () => page.evaluate(() => window.__probe.viewCamera());
const beforeCamera = await readCamera();
const beforeLeader = await page.evaluate(() => window.__probe.leaderWorld("ctl-circle"));
await page.click("#timeline-toggle");
await page.waitForFunction(() => document.getElementById("timeline").hidden);
const afterCamera = await readCamera();
const afterLeader = await page.evaluate(() => window.__probe.leaderWorld("ctl-circle"));
if (beforeCamera.fov !== afterCamera.fov || beforeCamera.x !== afterCamera.x || beforeCamera.tz !== afterCamera.tz) {
  throw new Error(JSON.stringify({ beforeCamera, afterCamera }));
}
if (beforeLeader && afterLeader && (beforeLeader.x !== afterLeader.x || beforeLeader.y !== afterLeader.y)) {
  throw new Error(JSON.stringify({ beforeLeader, afterLeader }));
}
await page.screenshot({ path: "/opt/cursor/artifacts/v15-panel.png" });
await page.click("#timeline-toggle");
await page.waitForSelector("#bubble-timeline canvas");
await page.screenshot({ path: "/opt/cursor/artifacts/v131-view.png" });
const flags = await page.locator("#flags").innerText();
if (!flags.includes("Bore 1") || !flags.includes("Cp") || flags.includes("No values") || /[0-9a-f]{8}-[0-9a-f]{4}/i.test(flags)) {
  throw new Error(flags);
}
if (flags.includes("not on the geometry")) throw new Error(flags);
const selected = await page.locator("#timeline-selected").innerText();
if (!/\([1-9]/.test(selected)) throw new Error(selected);
await page.screenshot({ path: "/opt/cursor/artifacts/v13-stats.png" });

await page.waitForFunction(() => (document.getElementById("bubble-timeline")?.__hits || []).length >= 2);
const tip = await page.evaluate(() => {
  const el = document.getElementById("bubble-timeline");
  const canvas = el.querySelector(".bt-main canvas");
  const hit = el.__hits[0];
  const rect = canvas.getBoundingClientRect();
  const clientX = rect.left + hit.cx;
  const clientY = rect.top + hit.cy;
  canvas.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX, clientY }));
  return { text: el.querySelector(".bt-tip")?.textContent || "", shown: el.querySelector(".bt-tip")?.style.display, start: hit.start, end: el.__hits[el.__hits.length - 1].end };
});
if (!/Click to select/.test(tip.text)) throw new Error(tip.text || "no tooltip");
await page.evaluate(() => {
  const el = document.getElementById("bubble-timeline");
  const canvas = el.querySelector(".bt-main canvas");
  const hit = el.__hits[0];
  const rect = canvas.getBoundingClientRect();
  const common = { bubbles: true, cancelable: true, clientX: rect.left + hit.cx, clientY: rect.top + hit.cy, button: 0 };
  canvas.dispatchEvent(new MouseEvent("mousedown", { ...common, buttons: 1 }));
  canvas.dispatchEvent(new MouseEvent("mouseup", { ...common, buttons: 0 }));
});
await page.waitForFunction((start) => (document.getElementById("header-range")?.textContent || "").includes(start), tip.start);
await page.waitForFunction(() => document.getElementById("stand-badge")?.textContent.includes("Paused (fixed selection)"));
await page.waitForFunction(() => document.getElementById("flags")?.innerText.includes("11.000"));
if ((await page.locator("#flags").innerText()).includes("14.000")) throw new Error("bubble click kept the other days");
await page.screenshot({ path: "/opt/cursor/artifacts/v15-bubble.png" });
await page.evaluate(() => {
  const el = document.getElementById("bubble-timeline");
  const canvas = el.querySelector(".bt-main canvas");
  const hit = el.__hits[el.__hits.length - 1];
  const rect = canvas.getBoundingClientRect();
  const common = { bubbles: true, cancelable: true, clientX: rect.left + hit.cx, clientY: rect.top + hit.cy, button: 0 };
  canvas.dispatchEvent(new MouseEvent("mousedown", { ...common, buttons: 1 }));
  canvas.dispatchEvent(new MouseEvent("mouseup", { ...common, buttons: 0, shiftKey: true }));
});
await page.waitForFunction((end) => (document.getElementById("header-range")?.textContent || "").includes(end), tip.end);
await page.screenshot({ path: "/opt/cursor/artifacts/v14-timeline.png" });
await page.click("#timeline-toggle");
await page.waitForFunction(() => document.getElementById("timeline").hidden);
await page.locator("#refresh-live").fill("45");
await page.locator("#refresh-live").dispatchEvent("change");
await page.click("#save-view-main");
await page.fill("#view-name", "line-a");
await page.click("#view-save-ok");
await page.waitForFunction(() => (document.getElementById("view-embed")?.value || "").includes("view=line-a") && (document.getElementById("view-embed")?.value || "").includes("refresh=45"));
await page.waitForSelector("#view-close", { state: "visible" });
await page.screenshot({ path: "/opt/cursor/artifacts/v14-save.png" });
await page.keyboard.press("Escape");
await page.waitForFunction(() => document.getElementById("view-backdrop")?.hidden);
const saved = await page.locator("#toast").innerText();
if (saved !== "View saved") throw new Error(saved);
await page.screenshot({ path: "/opt/cursor/artifacts/v14-toast.png" });
await page.click("#embed-open");
await page.waitForSelector("#iframe-snippet");
const snippet = await page.locator("#iframe-snippet").inputValue();
if (!snippet.includes("view=line-a") || !snippet.includes("refresh=45")) throw new Error(snippet);
await page.screenshot({ path: "/opt/cursor/artifacts/v13-embed.png" });

const quad = await browser.newPage({ viewport: { width: 1280, height: 800 } });
quad.setDefaultTimeout(60000);
quad.on("pageerror", (error) => errors.push(String(error)));
await quad.goto(`http://127.0.0.1:${port}/index.html?probe=1`, { waitUntil: "domcontentloaded" });
await quad.fill("#project-q", "cover");
await quad.click("#project-search");
await quad.locator("#project-results button", { hasText: "Demo Cover Project 0" }).click();
await quad.locator("#piece-results button", { hasText: "Four models" }).click();
await quad.waitForFunction(() => {
  const loaded = (document.body.dataset.loadedModel || "").split(",").filter(Boolean);
  const boxes = [...document.querySelectorAll("#model-results input")];
  return loaded.length === 4 && boxes.length === 4 && boxes.every((box) => box.checked);
});
await quad.screenshot({ path: "/opt/cursor/artifacts/v141-models.png" });
await quad.click("#models-next");
await quad.waitForSelector("#control-results input");
const featureError = await quad.locator("#wizard-error").textContent();
if ((featureError || "").trim()) throw new Error(featureError);
await quad.click("#wizard-back");
await quad.waitForSelector("#model-results input");
const modelBoxes = quad.locator("#model-results input");
for (let index = 1; index < 4; index += 1) await modelBoxes.nth(index).uncheck();
await quad.click("#models-next");
await quad.waitForSelector("#control-results input");
const oneError = await quad.locator("#wizard-error").textContent();
if ((oneError || "").trim()) throw new Error(oneError);
await quad.click("#wizard-back");
for (let index = 0; index < 4; index += 1) await modelBoxes.nth(index).check();
await quad.click("#models-next");
for (const box of await quad.locator("#control-results input").all()) await box.check();
await quad.click("#controls-apply");
await quad.waitForSelector("#assign-confirm", { state: "visible" });
await quad.click("#type-seg [data-tool=Surface]");
const brushCursor = await quad.evaluate(() => getComputedStyle(document.getElementById("view")).cursor);
if (brushCursor === "crosshair") throw new Error(`brush cursor ${brushCursor}`);
await quad.click("#type-seg [data-tool=Kreis]");
const pointCursor = await quad.evaluate(() => getComputedStyle(document.getElementById("view")).cursor);
if (pointCursor !== "none") throw new Error(`point cursor ${pointCursor}`);
await quad.click("#size-seg [data-size=L]");
const sized = await quad.evaluate(() => {
  const flag = document.querySelector("#flags .flag");
  return { size: flag?.dataset.size || "", width: flag ? getComputedStyle(flag).width : "" };
});
if (sized.size !== "L") throw new Error(JSON.stringify(sized));
await quad.screenshot({ path: "/opt/cursor/artifacts/v141-size.png" });
await quad.evaluate(() => window.__probe.demoCircle("ctl-circle"));
await quad.waitForFunction(() => window.__probe.geometryCount() === 1 && window.__probe.anchored() >= 1);
await quad.click("#clear-features");
await quad.waitForSelector("#clear-confirm", { state: "visible" });
await quad.screenshot({ path: "/opt/cursor/artifacts/v141-clear.png" });
await quad.click("#clear-confirm");
await quad.waitForFunction(() => window.__probe.anchored() === 0 && window.__probe.geometryCount() === 0);
await quad.click("#mode-view");
await quad.waitForSelector("#save-view-main", { state: "visible" });
await quad.click("#save-view-main");
await quad.fill("#view-name", "quad-a");
await quad.click("#view-save-ok");
await quad.waitForFunction(() => (document.getElementById("view-embed")?.value || "").includes("view=quad-a"));
await quad.keyboard.press("Escape");
await quad.goto(`http://127.0.0.1:${port}/index.html?view=quad-a&probe=1`, { waitUntil: "domcontentloaded" });
await quad.waitForFunction(() => (document.body.dataset.loadedModel || "").split(",").filter(Boolean).length === 4);
await quad.screenshot({ path: "/opt/cursor/artifacts/v141-reload.png" });
await quad.close();

await page.request.post(`http://127.0.0.1:${port}/api/test/note?m=${encodeURIComponent("Loaded 50 of 120 parts: server page size")}`);
await page.goto(`http://127.0.0.1:${port}/index.html?view=line-a&probe=1`, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => document.getElementById("timeline")?.hidden === true);
await page.waitForFunction(() => (document.getElementById("load-note")?.textContent || "").includes("Loaded 50 of 120"));
await page.screenshot({ path: "/opt/cursor/artifacts/v141-load-note.png" });
await page.request.post(`http://127.0.0.1:${port}/api/test/fail?m=${encodeURIComponent("HTTP 503")}`);
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => /Data did not load: HTTP 503/.test(document.getElementById("load-note")?.textContent || ""));
await page.screenshot({ path: "/opt/cursor/artifacts/v141-load-fail.png" });
await page.request.post(`http://127.0.0.1:${port}/api/test/note?m=`);

const banner = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await banner.request.post(`http://127.0.0.1:${port}/api/test/version?v=1.1.0`);
await banner.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "domcontentloaded" });
await banner.waitForSelector("#version-banner");
await banner.screenshot({ path: "/opt/cursor/artifacts/v13-banner.png" });
await banner.close();

await browser.close();
await server.close();
const unexpected = errors.filter((item) => !item.startsWith("503 "));
if (unexpected.length) throw new Error(unexpected.join("\n"));
console.log("e2e ok", { firstPage, hashes, selected });
