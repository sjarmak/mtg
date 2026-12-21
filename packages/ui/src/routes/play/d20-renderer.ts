/**
 * Real-time 3D faceted d20 geometry and Canvas2D renderer for the opening roll.
 * Models physical tabletop roll kinematics: a die tossed forward across felt
 * on a single rolling axis perpendicular to travel, with three damped gravity
 * bounces and a height-responsive cast shadow so the predetermined rolled face
 * tumbles naturally onto the table and settles flat with zero back-and-forth
 * precession ("lolling").
 */

export type DieTint = 'purple' | 'pink';

export type Vec3 = readonly [number, number, number];
export type Quat = readonly [number, number, number, number]; // [x, y, z, w]

export interface D20Face {
  readonly value: number;
  readonly center: Vec3;
  readonly normal: Vec3;
  readonly down: Vec3;
  readonly right: Vec3;
  readonly corners: readonly [Vec3, Vec3, Vec3];
}

export interface D20Pose {
  readonly rotation: Quat;
  /** Horizontal table offset from settled rest position, in canvas-size fractions. */
  readonly offsetX: number;
  /** Vertical table offset from settled rest position, in canvas-size fractions. */
  readonly offsetY: number;
  /** Normalized bounce elevation above the felt (`0` on the table, `1` at peak hop). */
  readonly height: number;
  readonly settled: boolean;
}

export interface D20CanvasContext {
  save(): void;
  restore(): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc?(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  scale?(x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  fillText(text: string, x: number, y: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  lineJoin: string;
  font: string;
  textAlign: string;
  textBaseline: string;
}

const PHI = (1 + Math.sqrt(5)) / 2;
const CAMERA_Z = 14;
const BASE_PROJECTION_SCALE = 0.178;
const LIGHT_DIR = unit([-0.45, -0.65, 0.7]);
const WORLD_PER_FONT_PX = 0.00728;
const EPS = 0.01;
const TOTAL_ROLL_RADIANS = 3 * Math.PI; // 1.5 forward turns: back-hidden at u=0, flat on face at u=1

interface DiePalette {
  readonly base: readonly [number, number, number];
  readonly ink: string;
  /** Normalized start offset on the table (travels monotonically to `(0, 0)`). */
  readonly startOffset: readonly [number, number];
}

const PALETTES: Record<DieTint, DiePalette> = {
  pink: {
    base: [76, 88, 98],
    ink: 'rgb(244, 240, 232)',
    startOffset: [0.19, -0.13],
  },
  purple: {
    base: [196, 188, 171],
    ink: 'rgb(31, 34, 37)',
    startOffset: [-0.19, 0.13],
  },
};

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(p: Vec3, k: number): Vec3 {
  return [p[0] * k, p[1] * k, p[2] * k];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function unit(p: Vec3): Vec3 {
  const len = Math.hypot(p[0], p[1], p[2]);
  return len === 0 ? [0, 0, 1] : [p[0] / len, p[1] / len, p[2] / len];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildIcosahedron(): readonly D20Face[] {
  const vertices: Vec3[] = [];
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      vertices.push([0, a, b * PHI], [a, b * PHI, 0], [a * PHI, 0, b]);
    }
  }

  const raw: { readonly center: Vec3; readonly corners: readonly [Vec3, Vec3, Vec3] }[] = [];
  for (let i = 0; i < vertices.length; i += 1) {
    const a = vertices[i]!;
    for (let j = i + 1; j < vertices.length; j += 1) {
      const b = vertices[j]!;
      const ab = sub(a, b);
      if (Math.abs(dot(ab, ab) - 4) > 1e-6) continue;
      for (let k = j + 1; k < vertices.length; k += 1) {
        const c = vertices[k]!;
        const ac = sub(a, c);
        const bc = sub(b, c);
        if (Math.abs(dot(ac, ac) - 4) > 1e-6 || Math.abs(dot(bc, bc) - 4) > 1e-6) continue;
        const center: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
        raw.push({ center, corners: [a, b, c] });
      }
    }
  }

  raw.sort(
    (left, right) =>
      left.center[0] - right.center[0] ||
      left.center[1] - right.center[1] ||
      left.center[2] - right.center[2],
  );

  // Pair opposite faces so every pair sums to 21, matching a fair d20.
  const values = new Map<string, number>();
  const keyOf = (p: Vec3): string => `${p[0].toFixed(5)},${p[1].toFixed(5)},${p[2].toFixed(5)}`;
  let assignedPairs = 0;
  for (const { center } of raw) {
    const key = keyOf(center);
    if (!values.has(key)) {
      assignedPairs += 1;
      values.set(key, assignedPairs);
      values.set(keyOf(scale(center, -1)), 21 - assignedPairs);
    }
  }

  return raw.map(({ center, corners }) => {
    const normal = unit(center);
    const down = unit(sub(center, corners[0]));
    const right = unit(cross(down, normal));
    return {
      value: values.get(keyOf(center))!,
      center,
      normal,
      down,
      right,
      corners,
    };
  });
}

export const D20_FACES_GEOMETRY: readonly D20Face[] = buildIcosahedron();

function faceForValue(value: number): D20Face {
  const clamped = clamp(Math.round(value), 1, 20);
  return D20_FACES_GEOMETRY.find((face) => face.value === clamped) ?? D20_FACES_GEOMETRY[0]!;
}

/** Convert a 3x3 row-major rotation matrix (rows r0, r1, r2) to a unit quaternion. */
function mat3ToQuat(r0: Vec3, r1: Vec3, r2: Vec3): Quat {
  const m00 = r0[0];
  const m01 = r0[1];
  const m02 = r0[2];
  const m10 = r1[0];
  const m11 = r1[1];
  const m12 = r1[2];
  const m20 = r2[0];
  const m21 = r2[1];
  const m22 = r2[2];
  const trace = m00 + m11 + m22;
  let x = 0;
  let y = 0;
  let z = 0;
  let w = 1;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    w = 0.25 / s;
    x = (m21 - m12) * s;
    y = (m02 - m20) * s;
    z = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  return normalizeQuat([x, y, z, w]);
}

function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  return len === 0 ? [0, 0, 0, 1] : [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function mulQuat(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function rotateByQuat(p: Vec3, q: Quat): Vec3 {
  const [qx, qy, qz, qw] = q;
  const [px, py, pz] = p;
  const tx = 2 * (qy * pz - qz * py);
  const ty = 2 * (qz * px - qx * pz);
  const tz = 2 * (qx * py - qy * px);
  return [
    px + qw * tx + (qy * tz - qz * ty),
    py + qw * ty + (qz * tx - qx * tz),
    pz + qw * tz + (qx * ty - qy * tx),
  ];
}

const TARGET_QUATS: ReadonlyMap<number, Quat> = new Map(
  D20_FACES_GEOMETRY.map((face) => [face.value, mat3ToQuat(face.right, face.down, face.normal)]),
);

function axisAngleToQuat(axis: Vec3, angle: number): Quat {
  const n = unit(axis);
  const half = angle / 2;
  const s = Math.sin(half);
  return [n[0] * s, n[1] * s, n[2] * s, Math.cos(half)];
}

/** Three-hop damped parabolic gravity curve ending in a felt roll (`0.84..1.0`). */
function bounceHeightAt(u: number): number {
  if (u <= 0 || u >= 0.84) return 0;
  if (u < 0.42) {
    const local = u / 0.42;
    return 4 * local * (1 - local);
  }
  if (u < 0.68) {
    const local = (u - 0.42) / 0.26;
    return 0.34 * 4 * local * (1 - local);
  }
  const local = (u - 0.68) / 0.16;
  return 0.1 * 4 * local * (1 - local);
}

/**
 * Compute the 3D pose of a die at normalized roll progress `progress` in `[0, 1]`.
 *
 * Models tabletop throw physics: monotonic travel into rest, three damped
 * gravity hops, and rotation around a single roll axis perpendicular to the
 * path of motion (with felt-friction deceleration so the face settles flat onto
 * `value` with zero back-and-forth "lolling").
 */
export function d20PoseAt(progress: number, value: number, tint: DieTint): D20Pose {
  const palette = PALETTES[tint];
  const targetFace = faceForValue(value);
  const endQuat = TARGET_QUATS.get(targetFace.value)!;

  const u = clamp(progress, 0, 1);
  if (u >= 1) {
    return { rotation: endQuat, offsetX: 0, offsetY: 0, height: 0, settled: true };
  }

  const remaining = 1 - u;
  const travelEase = Math.pow(remaining, 2.25);
  const spinEase = Math.pow(remaining, 2.05);

  const [sx, sy] = palette.startOffset;
  const offsetX = sx * travelEase;
  const offsetY = sy * travelEase;
  const height = bounceHeightAt(u);

  // Direction of tabletop travel is `(-sx, -sy)`; roll forward around `dir × Z_up` = `(-sy, sx, 0)`.
  const rollAxis = unit([-sy, sx, 0]);
  const rotation = normalizeQuat(mulQuat(axisAngleToQuat(rollAxis, TOTAL_ROLL_RADIANS * spinEase), endQuat));
  return { rotation, offsetX, offsetY, height, settled: false };
}

/** Return the face number currently pointing closest to the camera for a given pose. */
export function frontMostFaceValue(rotation: Quat): number {
  let bestValue = 1;
  let bestZ = -Infinity;
  for (const face of D20_FACES_GEOMETRY) {
    const normal = rotateByQuat(face.normal, rotation);
    if (normal[2] > bestZ) {
      bestZ = normal[2];
      bestValue = face.value;
    }
  }
  return bestValue;
}

function projectPoint(p: Vec3, cx: number, cy: number, size: number, height = 0): readonly [number, number] {
  const liftedCameraZ = CAMERA_Z - height * 2.1;
  const factor = (size * BASE_PROJECTION_SCALE * CAMERA_Z) / (liftedCameraZ - p[2]);
  return [cx + p[0] * factor, cy + p[1] * factor];
}

function drawTableShadow(ctx: D20CanvasContext, cx: number, cy: number, size: number, height: number): void {
  if (ctx.arc === undefined || ctx.scale === undefined) return;
  const rx = size * BASE_PROJECTION_SCALE * (1.26 + height * 0.28);
  const ry = rx * 0.52;
  const sx = cx + size * (0.015 + height * 0.055);
  const sy = cy + size * BASE_PROJECTION_SCALE * 1.15 + size * height * 0.07;
  const alpha = clamp(0.32 - height * 0.14, 0.14, 0.34);

  ctx.save();
  ctx.transform(1, 0, 0, ry / rx, sx, sy);
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = `rgba(10, 12, 16, ${alpha.toFixed(3)})`;
  ctx.fill();
  ctx.restore();
}

function rgbString(r: number, g: number, b: number): string {
  return `rgb(${String(clamp(Math.round(r), 0, 255))}, ${String(clamp(Math.round(g), 0, 255))}, ${String(clamp(Math.round(b), 0, 255))})`;
}

/** Render one frame of the 3D faceted d20 onto a Canvas2D context. */
export function drawD20Frame(
  ctx: D20CanvasContext,
  width: number,
  height: number,
  pose: D20Pose,
  tint: DieTint,
): number {
  const palette = PALETTES[tint];
  const size = Math.min(width, height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (size <= 0) return frontMostFaceValue(pose.rotation);

  const cx = width / 2 + pose.offsetX * size;
  const cy = height / 2 + pose.offsetY * size - pose.height * size * 0.095;

  drawTableShadow(ctx, width / 2 + pose.offsetX * size, height / 2 + pose.offsetY * size, size, pose.height);

  interface VisibleFace {
    readonly face: D20Face;
    readonly center: Vec3;
    readonly normal: Vec3;
    readonly down: Vec3;
    readonly right: Vec3;
    readonly corners: readonly [Vec3, Vec3, Vec3];
  }

  const visible: VisibleFace[] = [];
  let frontValue = 1;
  let frontZ = -Infinity;
  for (const face of D20_FACES_GEOMETRY) {
    const center = rotateByQuat(face.center, pose.rotation);
    const normal = rotateByQuat(face.normal, pose.rotation);
    if (normal[2] > frontZ) {
      frontZ = normal[2];
      frontValue = face.value;
    }
    const toCamera: Vec3 = [-center[0], -center[1], CAMERA_Z - pose.height * 2.1 - center[2]];
    if (dot(normal, toCamera) <= 0) continue;
    visible.push({
      face,
      center,
      normal,
      down: rotateByQuat(face.down, pose.rotation),
      right: rotateByQuat(face.right, pose.rotation),
      corners: [
        rotateByQuat(face.corners[0], pose.rotation),
        rotateByQuat(face.corners[1], pose.rotation),
        rotateByQuat(face.corners[2], pose.rotation),
      ],
    });
  }

  visible.sort((a, b) => a.center[2] - b.center[2]);

  const strokeWidth = Math.max(1, size * 0.0065);
  for (const item of visible) {
    // Exact matte-faceted lighting and crisp beveled edge blend from render-opening-dice.py.
    const light = 0.76 + 0.31 * Math.max(0, dot(item.normal, LIGHT_DIR));
    const r = Math.min(255, Math.round(palette.base[0] * light));
    const g = Math.min(255, Math.round(palette.base[1] * light));
    const b = Math.min(255, Math.round(palette.base[2] * light));
    const edgeColor = rgbString(r * 0.55 + 255 * 0.45, g * 0.55 + 255 * 0.45, b * 0.55 + 255 * 0.45);

    const p0 = projectPoint(item.corners[0], cx, cy, size, pose.height);
    const p1 = projectPoint(item.corners[1], cx, cy, size, pose.height);
    const p2 = projectPoint(item.corners[2], cx, cy, size, pose.height);

    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.closePath();
    ctx.fillStyle = rgbString(r, g, b);
    ctx.fill();
    ctx.strokeStyle = edgeColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Project face numeral onto the exact plane of the triangle.
    const [px, py] = projectPoint(item.center, cx, cy, size, pose.height);
    const [rx, ry] = projectPoint(add(item.center, scale(item.right, EPS)), cx, cy, size, pose.height);
    const [dx, dy] = projectPoint(add(item.center, scale(item.down, EPS)), cx, cy, size, pose.height);
    const ux = (rx - px) / EPS;
    const uy = (ry - py) / EPS;
    const vx = (dx - px) / EPS;
    const vy = (dy - py) / EPS;
    const det = ux * vy - uy * vx;
    if (Math.abs(det) < 1) continue;

    const label = String(item.face.value);
    const needsBar = item.face.value === 6 || item.face.value === 9;

    ctx.save();
    ctx.transform(
      ux * WORLD_PER_FONT_PX,
      uy * WORLD_PER_FONT_PX,
      vx * WORLD_PER_FONT_PX,
      vy * WORLD_PER_FONT_PX,
      px,
      py,
    );
    ctx.font = '700 100px "MTG D20 Numerals", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.ink;
    ctx.fillText(label, 0, 2);
    if (needsBar) {
      ctx.fillRect(-20, 44, 40, 6);
    }
    ctx.restore();
  }

  return frontValue;
}
