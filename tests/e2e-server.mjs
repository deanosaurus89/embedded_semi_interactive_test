import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export const port = Number(process.env.E2E_PORT || 4199);
let helperVersion = "1.6.1";

const projects = Array.from({ length: 13 }, (_, index) => [
  `proj-${index}`,
  `Demo Cover Project ${index}`,
  `Workspace ${index % 5}`,
]);

function quad(shift) {
  const z = shift;
  return `o part\nv -30 ${-16 + z} 0\nv 30 ${-16 + z} 0\nv 30 ${16 + z} 0\nv -30 ${16 + z} 0\nf 1 2 3\nf 1 3 4\n`;
}

const models = {
  aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa: quad(0),
  bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb: quad(4),
  cccccccccccccccccccccccccccccccccccccccc: quad(8),
  dddddddddddddddddddddddddddddddddddddddd: quad(12),
};

const controls = [
  { id: "ctl-circle", objectName: "Bore 1", name: "Diameter", type: "Circle", nominal: 10, tolerances: { low: -0.1, up: 0.1 }, label: "Bore 1 / Diameter" },
  { id: "ctl-plane", objectName: "Face 1", name: "Flatness", type: "Plane", nominal: 0, tolerances: { low: 0, up: 0.2 }, label: "Face 1 / Flatness" },
  { id: "ctl-surface", objectName: "Face 2", name: "Surface profile", type: "Surface", nominal: 0, tolerances: { low: -0.1, up: 0.1 }, label: "Face 2 / Surface profile" },
  { id: "ctl-point", objectName: "Hole 2", name: "Position", type: "Position", nominal: 5, tolerances: { low: -0.2, up: 0.2 }, label: "Hole 2 / Position" },
];

function liveDoc(url) {
  const from = url?.searchParams.get("from") || "";
  const to = url?.searchParams.get("to") || "";
  const days = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"]
    .filter((day) => (!from || day >= from) && (!to || day <= to));
  const characteristics = controls.map((control) => {
    const nominal = control.nominal;
    const usl = nominal + control.tolerances.up;
    const lsl = nominal + control.tolerances.low;
    return {
      id: control.id,
      name: control.label,
      objectName: control.objectName,
      controlName: control.name,
      type: control.type,
      unit: "mm",
      nominal,
      usl,
      lsl,
      measurements: days.map((day) => {
        const dayIndex = Number(day.slice(-2));
        return {
          pieceId: `piece-${dayIndex}`,
          pieceName: `Part ${dayIndex}`,
          value: nominal + dayIndex,
          timestamp: "2020-01-01T00:00:00Z",
          creationDateUser: `${day}T21:33:25Z`,
        };
      }),
    };
  });
  return {
    schemaVersion: 1,
    source: "live",
    stale: false,
    refreshSeconds: 60,
    fetchedAt: "2026-11-12T08:15:00Z",
    part: { id: "proj-1", name: "Sim gauge A", template: { id: "piece:part-a", name: "Part A" } },
    pieces: days.map((day) => ({ id: `piece-${day.slice(-2)}`, name: `Part ${day.slice(-2)}`, timestamp: `${day}T21:33:25Z` })),
    features: [],
    characteristics,
  };
}

const views = new Map();
let liveNote = "";
let liveFail = "";

function send(res, code, body, type) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(buf);
}

export function startE2EServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname === "/api/test/version" && req.method === "POST") {
      helperVersion = url.searchParams.get("v") || "1.1.0";
      return send(res, 200, { ok: true }, "application/json");
    }
    if (url.pathname === "/api/test/note" && req.method === "POST") {
      liveNote = url.searchParams.get("m") || "";
      liveFail = "";
      return send(res, 200, { ok: true }, "application/json");
    }
    if (url.pathname === "/api/test/fail" && req.method === "POST") {
      liveFail = url.searchParams.get("m") || "HTTP 503";
      return send(res, 200, { ok: true }, "application/json");
    }
    if (url.pathname === "/api/version") return send(res, 200, { name: "DL-Merkmal-Viewer", version: helperVersion }, "application/json");
    if (url.pathname === "/api/settings") return send(res, 200, { server: "", tokenSet: false, pollSeconds: 60 }, "application/json");
    if (url.pathname === "/api/projects") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const matched = projects.filter((item) => item[1].toLowerCase().includes(q));
      const skip = Number(url.searchParams.get("skip") || 0);
      const top = Number(url.searchParams.get("top") || 20);
      const slice = matched.slice(skip, skip + top);
      const more = skip + slice.length < matched.length ? "skip" : "";
      return send(res, 200, {
        total: matched.length,
        skip,
        top,
        more,
        items: slice.map(([id, name, workspaceName]) => ({ id, name, workspaceName })),
      }, "application/json");
    }
    const templates = url.pathname.match(/^\/api\/projects\/([^/]+)\/templates$/);
    if (templates) return send(res, 200, { items: [] }, "application/json");
    const pieces = url.pathname.match(/^\/api\/projects\/([^/]+)\/pieces$/);
    if (pieces) {
      return send(res, 200, {
        items: [
          { id: "part-a", name: "Part A" },
          { id: "part-b", name: "Part B" },
          { id: "part-c", name: "Part C" },
          { id: "part-multi", name: "Two models" },
          { id: "part-quad", name: "Four models" },
        ],
      }, "application/json");
    }
    const modelList = url.pathname.match(/^\/api\/pieces\/([^/]+)\/models$/);
    if (modelList) {
      const id = modelList[1];
      if (id === "part-multi") {
        return send(res, 200, {
          items: [
            { name: "body.obj", hash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", sizeBytes: 200 },
            { name: "cover.obj", hash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", sizeBytes: 240 },
          ],
        }, "application/json");
      }
      if (id === "part-quad") {
        return send(res, 200, {
          items: [
            { name: "body.obj", hash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", sizeBytes: 200 },
            { name: "cover.obj", hash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", sizeBytes: 220 },
            { name: "pin.obj", hash: "cccccccccccccccccccccccccccccccccccccccc", sizeBytes: 180 },
            { name: "plate.obj", hash: "dddddddddddddddddddddddddddddddddddddddd", sizeBytes: 210 },
          ],
        }, "application/json");
      }
      const hash = id === "part-b"
        ? "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        : id === "part-c"
          ? "cccccccccccccccccccccccccccccccccccccccc"
          : "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
      return send(res, 200, { items: [{ name: `${id}.obj`, hash, sizeBytes: 200 }] }, "application/json");
    }
    const model = url.pathname.match(/^\/api\/models\/([0-9a-f]+)$/);
    if (model) return send(res, 200, models[model[1]] || quad(0), "model/obj");
    if (url.pathname === "/api/controls") return send(res, 200, { items: controls }, "application/json");
    if (url.pathname === "/api/live") {
      if (liveFail) return send(res, 503, { error: liveFail }, "application/json");
      const doc = liveDoc(url);
      if (liveNote) doc.loadNote = liveNote;
      return send(res, 200, doc, "application/json");
    }
    if (url.pathname === "/api/timeline") {
      return send(res, 200, {
        total: 4,
        buckets: [
          { date: "2026-11-01", count: 1 },
          { date: "2026-11-02", count: 1 },
          { date: "2026-11-03", count: 1 },
          { date: "2026-11-04", count: 1 },
        ],
      }, "application/json");
    }
    if (url.pathname === "/api/views" && req.method === "GET") {
      return send(res, 200, { items: [...views.values()].map((doc) => ({ name: doc.name })) }, "application/json");
    }
    if (url.pathname === "/api/views" && req.method === "POST") {
      let raw = "";
      req.on("data", (chunk) => { raw += chunk; });
      req.on("end", () => {
        const doc = JSON.parse(raw || "{}");
        views.set(doc.name, doc);
        send(res, 200, { ok: true }, "application/json");
      });
      return;
    }
    const named = url.pathname.match(/^\/api\/views\/([^/]+)$/);
    if (named) {
      const saved = views.get(decodeURIComponent(named[1]));
      return send(res, 200, saved || { name: named[1], schemaVersion: 2, models: [], controls: [], placements: {}, geometries: [] }, "application/json");
    }
    const file = path.normalize(path.join(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      send(res, 404, "missing", "text/plain");
      return;
    }
    const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".obj": "model/obj" };
    send(res, 200, fs.readFileSync(file), types[path.extname(file)] || "application/octet-stream");
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

if (process.argv[1] && process.argv[1].endsWith("e2e-server.mjs")) {
  await startE2EServer();
  console.log(`e2e ${port}`);
}
