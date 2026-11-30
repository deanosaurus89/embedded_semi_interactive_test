import { buildMesh, nearestFeaturePoint } from "../js/mesh-select.js";
import { fitSlotFromEnds } from "../js/fit.js";

const positions = [
  0, 0, 0, 2, 0, 0, 0, 2, 0,
  0, 0, 0, 2, 0, 0, 0, 0, 2,
];
const mesh = buildMesh(new Float32Array(positions), null);
if (mesh.featureEdges.length < 1) throw new Error("no feature edge");
const shared = mesh.featureEdges.find((edge) => {
  const along = Math.abs(edge.b[0] - edge.a[0]) > 1 && Math.abs(edge.a[1]) < 1e-6 && Math.abs(edge.b[1]) < 1e-6;
  return along;
});
if (!shared) throw new Error(JSON.stringify(mesh.featureEdges));
const snapped = nearestFeaturePoint(mesh, [1, 0.05, 0.04]);
if (!snapped || Math.hypot(snapped.point[1], snapped.point[2]) > 0.02) throw new Error(JSON.stringify(snapped));
if (Math.abs(snapped.point[0] - 1) > 0.05) throw new Error("snapped off the edge");

function circle(cx, cy, cz, radius, angle) {
  return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle), cz];
}
const points = [0, 2, 4].map((turn) => circle(0, 0, 0, 1, turn)).concat([0, 2, 4].map((turn) => circle(6, 0, 0, 1, turn)));
const slot = fitSlotFromEnds(points);
if (Math.abs(slot.radius - 1) > 0.15) throw new Error(`radius ${slot.radius}`);
if (Math.abs(slot.direction[0]) < 0.9) throw new Error(`axis rotated ${slot.direction}`);
if (Math.abs(slot.center[0] - 3) > 0.3) throw new Error(`center ${slot.center}`);
console.log("prepare-robust ok", { edges: mesh.featureEdges.length, radius: slot.radius });
