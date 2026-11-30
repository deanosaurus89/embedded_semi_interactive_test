// Screen-space brush over a tessellated mesh. Faces are world-space triangles.

export function brushFaces(faces, center, radius, viewDir) {
  const reach = Math.max(Number(radius) || 0, 0);
  const reach2 = reach * reach;
  const picked = [];
  for (const face of faces || []) {
    if (!frontFacing(face, viewDir)) continue;
    if (near(face, center, reach2)) picked.push(face);
  }
  return picked;
}

function frontFacing(face, viewDir) {
  if (!viewDir) return true;
  const dot = face.nx * viewDir[0] + face.ny * viewDir[1] + face.nz * viewDir[2];
  return dot < -0.02;
}

function near(face, center, reach2) {
  const cx = (face.ax + face.bx + face.cx) / 3;
  const cy = (face.ay + face.by + face.cy) / 3;
  const cz = (face.az + face.bz + face.cz) / 3;
  if (dist2(cx, cy, cz, center) <= reach2) return true;
  return dist2(face.ax, face.ay, face.az, center) <= reach2
    || dist2(face.bx, face.by, face.bz, center) <= reach2
    || dist2(face.cx, face.cy, face.cz, center) <= reach2;
}

function dist2(x, y, z, center) {
  const dx = x - center[0];
  const dy = y - center[1];
  const dz = z - center[2];
  return dx * dx + dy * dy + dz * dz;
}

export function surfaceAnchor(triangles) {
  if (!triangles?.length) return null;
  let areaSum = 0;
  const sum = [0, 0, 0];
  const cents = [];
  for (const triangle of triangles) {
    const ab = [triangle.b.x - triangle.a.x, triangle.b.y - triangle.a.y, triangle.b.z - triangle.a.z];
    const ac = [triangle.c.x - triangle.a.x, triangle.c.y - triangle.a.y, triangle.c.z - triangle.a.z];
    const cross = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ];
    const area = Math.hypot(...cross) / 2 || 1e-6;
    const c = {
      x: (triangle.a.x + triangle.b.x + triangle.c.x) / 3,
      y: (triangle.a.y + triangle.b.y + triangle.c.y) / 3,
      z: (triangle.a.z + triangle.b.z + triangle.c.z) / 3,
    };
    cents.push(c);
    areaSum += area;
    sum[0] += c.x * area;
    sum[1] += c.y * area;
    sum[2] += c.z * area;
  }
  const mean = { x: sum[0] / areaSum, y: sum[1] / areaSum, z: sum[2] / areaSum };
  let best = cents[0];
  let bestD = Infinity;
  for (const point of cents) {
    const d = (point.x - mean.x) ** 2 + (point.y - mean.y) ** 2 + (point.z - mean.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = point;
    }
  }
  return best;
}
