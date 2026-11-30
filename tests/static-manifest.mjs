import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const cmd = fs.readFileSync(path.join(root, "local-server/DL-Merkmal-Viewer.cmd"), "utf8");
const start = cmd.indexOf("$Script:StaticFiles");
const end = cmd.indexOf(")", start);
const list = cmd.slice(start, end);
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
const needed = new Set(["index.html", "css/app.css", "css/v1.css", "js/app.js", "models/milkyway.obj"]);
for (const match of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)) needed.add(match[1]);
for (const match of app.matchAll(/from "\.\/([^"]+)"/g)) needed.add(`js/${match[1]}`);
const missing = [...needed].filter((file) => !list.includes(`'${file}'`));
if (missing.length) throw new Error(`Launcher kopiert nicht: ${missing.join(", ")}`);
if (!cmd.includes("$Script:Version = '1.6.0'")) throw new Error("Version is not 1.6.0");
console.log("static-manifest ok", needed.size);
