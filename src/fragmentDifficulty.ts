import type { SilhouettePieceDef } from './levels';

export type DifficultyTier = 'TUTORIAL' | 'NOVICE' | 'ADEPT' | 'LAYERED' | 'MASTER';

export interface DifficultySpec {
  tier: DifficultyTier;
  label: string;
  shortLabel: string;
  rank: 0 | 1 | 2 | 3 | 4;
  /** Maximum normalized bounding-box span (width or height in [0..1]) per sculpted stone shard */
  maxShardSpan: number;
  /** Maximum normalized polygon area (UV²) per sculpted stone shard */
  maxShardArea: number;
  /** Minimum area threshold below which we stop bisecting to preserve bold polyhedral rock silhouettes */
  minShardArea: number;
  /** Target minimum shard count per level */
  targetMinShards: number;
  /** Target maximum shard count per level */
  targetMaxShards: number;
  /** Optical depth spread along the projection axis */
  depthSpread: number;
  /** Angular alignment win tolerance in degrees */
  toleranceDeg: number;
  /** Threshold in seconds for earning the 神速寻影 achievement badge */
  speedrunSec: number;
  /** 3-star completion time budget (seconds) */
  star3Sec: number;
  /** 2-star completion time budget (seconds) */
  star2Sec: number;
}

export const DIFFICULTY_SPECS: Record<DifficultyTier, DifficultySpec> = {
  TUTORIAL: {
    tier: 'TUTORIAL',
    label: '序章 · 引导',
    shortLabel: '引导',
    rank: 0,
    maxShardSpan: 0.28,
    maxShardArea: 0.042,
    minShardArea: 0.0040,
    targetMinShards: 11,
    targetMaxShards: 14,
    depthSpread: 3.1,
    toleranceDeg: 3.4,
    speedrunSec: 25,
    star3Sec: 45,
    star2Sec: 90,
  },
  NOVICE: {
    tier: 'NOVICE',
    label: '初窥 · 入门',
    shortLabel: '入门',
    rank: 1,
    maxShardSpan: 0.235,
    maxShardArea: 0.030,
    minShardArea: 0.0034,
    targetMinShards: 16,
    targetMaxShards: 22,
    depthSpread: 4.3,
    toleranceDeg: 2.35,
    speedrunSec: 28,
    star3Sec: 48,
    star2Sec: 95,
  },
  ADEPT: {
    tier: 'ADEPT',
    label: '寻幽 · 进阶',
    shortLabel: '进阶',
    rank: 2,
    maxShardSpan: 0.195,
    maxShardArea: 0.021,
    minShardArea: 0.0026,
    targetMinShards: 22,
    targetMaxShards: 28,
    depthSpread: 5.0,
    toleranceDeg: 2.05,
    speedrunSec: 38,
    star3Sec: 65,
    star2Sec: 120,
  },
  LAYERED: {
    tier: 'LAYERED',
    label: '叠影 · 双层',
    shortLabel: '双层',
    rank: 3,
    maxShardSpan: 0.180,
    maxShardArea: 0.0185,
    minShardArea: 0.0023,
    targetMinShards: 26,
    targetMaxShards: 34,
    depthSpread: 5.6,
    toleranceDeg: 1.9,
    speedrunSec: 48,
    star3Sec: 80,
    star2Sec: 140,
  },
  MASTER: {
    tier: 'MASTER',
    label: '化境 · 宗师',
    shortLabel: '宗师',
    rank: 4,
    maxShardSpan: 0.160,
    maxShardArea: 0.0150,
    minShardArea: 0.0020,
    targetMinShards: 30,
    targetMaxShards: 38,
    depthSpread: 6.2,
    toleranceDeg: 1.75,
    speedrunSec: 62,
    star3Sec: 95,
    star2Sec: 165,
  },
};

type Vec2 = [number, number];

/** 16:10 canvas aspect ratio so rock fracture angles stay geometrically crisp */
const ASPECT = 1.6;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toIso(p: Vec2): Vec2 {
  return [p[0] * ASPECT, p[1]];
}

function fromIso(p: Vec2): Vec2 {
  return [p[0] / ASPECT, p[1]];
}

function signedArea(pts: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

function sanitizeCCW(raw: Vec2[]): Vec2[] {
  const cleaned: Vec2[] = [];
  for (const p of raw) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-5) {
      cleaned.push([p[0], p[1]]);
    }
  }
  if (cleaned.length >= 2) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-5) {
      cleaned.pop();
    }
  }
  if (cleaned.length >= 3 && signedArea(cleaned) < 0) {
    cleaned.reverse();
  }
  return cleaned;
}

function getBounds(pts: Vec2[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sx += x;
    sy += y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    w: maxX - minX,
    h: maxY - minY,
    cx: sx / pts.length,
    cy: sy / pts.length,
  };
}

/** Exact proper segment-segment intersection test */
function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const eps = 1e-7;
  if (
    Math.max(a[0], b[0]) < Math.min(c[0], d[0]) - eps ||
    Math.max(c[0], d[0]) < Math.min(a[0], b[0]) - eps ||
    Math.max(a[1], b[1]) < Math.min(c[1], d[1]) - eps ||
    Math.max(c[1], d[1]) < Math.min(a[1], b[1]) - eps
  ) {
    return false;
  }

  const cross = (p: Vec2, q: Vec2, r: Vec2) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);

  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);

  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) {
    return true;
  }

  const onSeg = (p: Vec2, q: Vec2, r: Vec2) =>
    r[0] >= Math.min(p[0], q[0]) - eps &&
    r[0] <= Math.max(p[0], q[0]) + eps &&
    r[1] >= Math.min(p[1], q[1]) - eps &&
    r[1] <= Math.max(p[1], q[1]) + eps;

  if (Math.abs(d1) <= eps && onSeg(a, b, c)) return true;
  if (Math.abs(d2) <= eps && onSeg(a, b, d)) return true;
  if (Math.abs(d3) <= eps && onSeg(c, d, a)) return true;
  if (Math.abs(d4) <= eps && onSeg(c, d, b)) return true;
  return false;
}

/** Verifies a polygon is strictly simple (zero self-intersections, positive area) */
function isSimplePolygon(poly: Vec2[]): boolean {
  const n = poly.length;
  if (n < 3) return false;
  if (signedArea(poly) <= 1e-6) return false;

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = poly[j];
      const d = poly[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d)) {
        return false;
      }
    }
  }
  return true;
}

/** Minimum distance from point `p` to segment `(a, b)` in isotropic coordinates */
function distPointToSegIso(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-10) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Generates crisp angular mineral cleavage / fractured stone break vertices along the chord
 * between `p0` and `p1` (ZERO circular jigsaw knobs!). Produces 1 to 3 sharp natural stone
 * facets that interlock seamlessly at Identity rotation without ever spoiling the silhouette.
 */
function buildMineralFracturePoints(
  p0: Vec2,
  p1: Vec2,
  kinks: Array<{ t: number; offsetIso: number }>
): Vec2[] {
  const a = toIso(p0);
  const b = toIso(p1);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-5 || kinks.length === 0) return [];

  const nx = -dy / len;
  const ny = dx / len;

  const out: Vec2[] = [];
  for (const k of kinks) {
    const px = a[0] + dx * k.t + nx * k.offsetIso;
    const py = a[1] + dy * k.t + ny * k.offsetIso;
    out.push(fromIso([px, py]));
  }
  return out;
}

/**
 * Exact 2-Crossing Chord Splitter that cleaves a polygon along a crisp angular geological
 * rock-fracture polyline (sharp faceted stone edges — zero jigsaw tabs!).
 */
function splitSimplePolygonWithMineralFracture(
  poly: Vec2[],
  nx: number,
  ny: number,
  threshold: number,
  rand: () => number
): { neg: Vec2[]; pos: Vec2[]; faceted: boolean } | null {
  const n = poly.length;
  if (n < 3) return null;

  const dists = poly.map(([x, y]) => {
    const d = x * nx + y * ny - threshold;
    return Math.abs(d) < 1e-7 ? 1e-7 : d;
  });

  const crossings: Array<{ edgeIdx: number; pt: Vec2; fromNegToPos: boolean }> = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const di = dists[i];
    const dj = dists[j];
    if ((di < 0 && dj > 0) || (di > 0 && dj < 0)) {
      const t = di / (di - dj);
      const pt: Vec2 = [
        poly[i][0] + (poly[j][0] - poly[i][0]) * t,
        poly[i][1] + (poly[j][1] - poly[i][1]) * t,
      ];
      crossings.push({ edgeIdx: i, pt, fromNegToPos: di < 0 });
    }
  }

  if (crossings.length !== 2) return null;
  const [c0, c1] = crossings;
  if (c0.fromNegToPos === c1.fromNegToPos) return null;

  const outerA: Vec2[] = [];
  let idx = (c0.edgeIdx + 1) % n;
  while (true) {
    outerA.push(poly[idx]);
    if (idx === c1.edgeIdx) break;
    idx = (idx + 1) % n;
  }

  const outerB: Vec2[] = [];
  idx = (c1.edgeIdx + 1) % n;
  while (true) {
    outerB.push(poly[idx]);
    if (idx === c0.edgeIdx) break;
    idx = (idx + 1) % n;
  }

  const aIso = toIso(c0.pt);
  const bIso = toIso(c1.pt);
  const chordLen = Math.hypot(bIso[0] - aIso[0], bIso[1] - aIso[1]);

  const polyIso = poly.map(toIso);
  const midIso: Vec2 = [(aIso[0] + bIso[0]) * 0.5, (aIso[1] + bIso[1]) * 0.5];
  let minClearance = Infinity;
  for (let i = 0; i < n; i++) {
    if (i === c0.edgeIdx || i === c1.edgeIdx) continue;
    const d = distPointToSegIso(midIso, polyIso[i], polyIso[(i + 1) % n]);
    if (d < minClearance) minClearance = d;
  }

  const maxAmp = Math.min(chordLen * 0.14, 0.036, minClearance * 0.44);
  const dir: 1 | -1 = rand() < 0.5 ? 1 : -1;
  const candidateKinks: Array<Array<{ t: number; offsetIso: number }>> = [];

  if (maxAmp >= 0.007) {
    // 2-kink angular zigzag geological cleavage line (bold crystal/basalt fracture)
    candidateKinks.push([
      { t: 0.34, offsetIso: maxAmp * 0.85 * dir },
      { t: 0.68, offsetIso: -maxAmp * 0.72 * dir },
    ]);
    // 1-kink sharp angled stone wedge fracture
    candidateKinks.push([{ t: 0.48 + (rand() - 0.5) * 0.16, offsetIso: maxAmp * 0.82 * dir }]);
    candidateKinks.push([{ t: 0.5, offsetIso: -maxAmp * 0.62 * dir }]);
  }

  for (const kinks of candidateKinks) {
    const seamFwd = buildMineralFracturePoints(c0.pt, c1.pt, kinks);
    if (seamFwd.length === 0) continue;
    const seamRev = seamFwd.slice().reverse();

    const rawA = sanitizeCCW([c0.pt, ...outerA, c1.pt, ...seamRev]);
    const rawB = sanitizeCCW([c1.pt, ...outerB, c0.pt, ...seamFwd]);

    if (isSimplePolygon(rawA) && isSimplePolygon(rawB)) {
      return c0.fromNegToPos
        ? { pos: rawA, neg: rawB, faceted: true }
        : { neg: rawA, pos: rawB, faceted: true };
    }
  }

  // Crisp straight crystalline cleavage fallback
  const flatA = sanitizeCCW([c0.pt, ...outerA, c1.pt]);
  const flatB = sanitizeCCW([c1.pt, ...outerB, c0.pt]);
  if (!isSimplePolygon(flatA) || !isSimplePolygon(flatB)) return null;

  return c0.fromNegToPos
    ? { pos: flatA, neg: flatB, faceted: false }
    : { neg: flatA, pos: flatB, faceted: false };
}

/**
 * Finds an oblique diagonal geological cleavage line across a polygon so landmarks like
 * pagodas or karst peaks fracture into abstract sculptural shards (NEVER spoiler horizontal stripes!).
 */
function tryMineralFractureOnce(
  poly: Vec2[],
  spec: DifficultySpec,
  rand: () => number
): [Vec2[], Vec2[]] | null {
  const b = getBounds(poly);
  const totalArea = Math.abs(signedArea(poly));
  if (totalArea < spec.minShardArea * 1.85) return null;

  // Strongly prefer oblique crystalline diagonal fracture planes (24°..66°) to break up recognizable
  // horizontal/vertical landmark silhouettes and create dramatic abstract polyhedral rock forms!
  const baseAngle = b.w * ASPECT >= b.h ? 0 : Math.PI * 0.5;
  const flip = rand() < 0.5 ? 1 : -1;
  const candidateOffsetsDeg = [
    flip * (28 + rand() * 24),
    -flip * (32 + rand() * 24),
    flip * (54 + rand() * 16),
    -flip * (18 + rand() * 14),
    flip * 12,
    90 + flip * 34,
    90 - flip * 34,
  ];

  let bestPair: [Vec2[], Vec2[]] | null = null;
  let bestScore = -Infinity;

  for (const offsetDeg of candidateOffsetsDeg) {
    const rad = baseAngle + (offsetDeg * Math.PI) / 180;
    const nx = Math.cos(rad);
    const ny = Math.sin(rad);

    let minProj = Infinity;
    let maxProj = -Infinity;
    for (const [x, y] of poly) {
      const p = x * nx + y * ny;
      if (p < minProj) minProj = p;
      if (p > maxProj) maxProj = p;
    }
    const extent = maxProj - minProj;
    if (extent < 0.028) continue;

    const centroidProj = b.cx * nx + b.cy * ny;
    const fracOffsets = [0, 0.07, -0.07, 0.14, -0.14];

    for (const fOff of fracOffsets) {
      const threshold = Math.max(
        minProj + extent * 0.27,
        Math.min(maxProj - extent * 0.27, centroidProj + fOff * extent)
      );

      const split = splitSimplePolygonWithMineralFracture(poly, nx, ny, threshold, rand);
      if (!split) continue;

      const areaNeg = Math.abs(signedArea(split.neg));
      const areaPos = Math.abs(signedArea(split.pos));
      if (areaNeg < spec.minShardArea * 0.60 || areaPos < spec.minShardArea * 0.60) continue;

      const minRatio = Math.min(areaNeg, areaPos) / (areaNeg + areaPos);
      if (minRatio < 0.21) continue;

      const facetBonus = split.faceted ? 0.35 : 0.0;
      const obliqueBonus = Math.abs(offsetDeg % 90) > 18 ? 0.22 : 0.0;
      const score = minRatio + facetBonus + obliqueBonus;

      if (score > bestScore) {
        bestScore = score;
        bestPair = [split.neg, split.pos];
        if (split.faceted && minRatio >= 0.34 && obliqueBonus > 0) {
          return bestPair;
        }
      }
    }
  }

  return bestPair;
}

interface WorkingShard {
  srcId: string;
  material: 'slate' | 'bronze';
  thickness: number;
  bevelSize: number;
  isLayer2: boolean;
  points: Vec2[];
  splitDepth: number;
}

/**
 * Spatial-repulsion depth allocator:
 * Assigns contrasting depthFactor values across [-0.98, +0.98] so adjacent shards sit far
 * apart along the Z projection axis — scattering into an abstract sculptural constellation
 * when rotated so landmarks are NEVER spoiled prematurely!
 */
function assignDispersedDepths(shards: SilhouettePieceDef[], rand: () => number): void {
  const n = shards.length;
  if (n === 0) return;

  const slots: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    slots.push(Number((t * 0.98).toFixed(3)));
  }

  const meta = shards.map((s, idx) => {
    const b = getBounds(s.points);
    return { idx, cx: b.cx, cy: b.cy, area: Math.abs(signedArea(s.points)) };
  });

  const order = meta.slice().sort((a, b) => b.area - a.area);
  const used = new Array<boolean>(n).fill(false);
  const assigned: Array<{ cx: number; cy: number; depth: number }> = [];

  for (const item of order) {
    let bestSlotIdx = -1;
    let bestScore = -Infinity;

    for (let sIdx = 0; sIdx < n; sIdx++) {
      if (used[sIdx]) continue;
      const candDepth = slots[sIdx];

      if (assigned.length === 0) {
        const score = Math.abs(candDepth) + rand() * 0.05;
        if (score > bestScore) {
          bestScore = score;
          bestSlotIdx = sIdx;
        }
        continue;
      }

      let minWeightedSep = Infinity;
      let sumWeightedSep = 0;
      for (const other of assigned) {
        const dist2D = Math.hypot(item.cx - other.cx, item.cy - other.cy);
        const depthDiff = Math.abs(candDepth - other.depth);
        const weight = 1 / (dist2D + 0.05);
        const sep = depthDiff / (dist2D + 0.05);
        if (dist2D < 0.32 && sep < minWeightedSep) {
          minWeightedSep = sep;
        }
        sumWeightedSep += depthDiff * weight;
      }

      const combined =
        (minWeightedSep === Infinity ? 1.6 : minWeightedSep * 1.65) +
        sumWeightedSep * 0.05 +
        rand() * 0.02;
      if (combined > bestScore) {
        bestScore = combined;
        bestSlotIdx = sIdx;
      }
    }

    if (bestSlotIdx >= 0) {
      used[bestSlotIdx] = true;
      const chosenDepth = slots[bestSlotIdx];
      shards[item.idx].depthFactor = chosenDepth;
      assigned.push({ cx: item.cx, cy: item.cy, depth: chosenDepth });
    }
  }
}

export interface FracturedLevelResult {
  pieces: SilhouettePieceDef[];
  layer2Pieces?: SilhouettePieceDef[];
  totalShardCount: number;
}

/**
 * Deterministically cleaves a level's exact silhouette polygons into irregular faceted
 * mineral/basalt stone shards along oblique crystalline fracture planes (ZERO jigsaw tabs!).
 * Outer Guilin landmark silhouettes remain 100% pixel-exact at Identity rotation.
 */
export function fractureLevelPieces(
  levelId: number,
  sourcePieces: SilhouettePieceDef[],
  tier: DifficultyTier,
  layer2SourceIds?: string[]
): FracturedLevelResult {
  const spec = DIFFICULTY_SPECS[tier];
  const rand = mulberry32(9500 + levelId * 419 + spec.rank * 73);
  const layer2Set = new Set(layer2SourceIds ?? []);

  const pool: WorkingShard[] = [];
  for (const src of sourcePieces) {
    const clean = sanitizeCCW(src.points);
    if (clean.length < 3) continue;
    pool.push({
      srcId: src.id,
      material: src.material,
      thickness: src.thickness,
      bevelSize: src.bevelSize ?? 0.008,
      isLayer2: layer2Set.has(src.id),
      points: clean,
      splitDepth: 0,
    });
  }

  // Largest-First Recursive Oblique Mineral Cleavage Bisection (breaks up horizontal landmark stripes!)
  const finalized: WorkingShard[] = pool.slice();
  let safety = 115;

  while (finalized.length < spec.targetMaxShards && safety-- > 0) {
    let bestIdx = -1;
    let bestScore = -1;
    let anyOversized = false;

    for (let i = 0; i < finalized.length; i++) {
      const item = finalized[i];
      if (item.splitDepth >= 5) continue;
      const area = Math.abs(signedArea(item.points));
      if (area < spec.minShardArea * 1.85) continue;
      const b = getBounds(item.points);
      const spanRatio = Math.max(b.w, b.h) / spec.maxShardSpan;
      const areaRatio = area / spec.maxShardArea;
      const maxRatio = Math.max(spanRatio, areaRatio);

      if (maxRatio > 1.0) {
        anyOversized = true;
      }
      const score = maxRatio * 1.45 + area * 14;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx === -1 || (!anyOversized && finalized.length >= spec.targetMinShards)) {
      break;
    }

    const target = finalized[bestIdx];
    const split = tryMineralFractureOnce(target.points, spec, rand);
    if (!split) {
      target.splitDepth = 99;
      continue;
    }

    finalized.splice(
      bestIdx,
      1,
      { ...target, points: split[0], splitDepth: target.splitDepth + 1 },
      { ...target, points: split[1], splitDepth: target.splitDepth + 1 }
    );
  }

  // Materialize into SilhouettePieceDef arrays & disperse depths aggressively across Z
  const layer1Shards: SilhouettePieceDef[] = [];
  const layer2Shards: SilhouettePieceDef[] = [];
  const subCounters = new Map<string, number>();

  for (const item of finalized) {
    const count = subCounters.get(item.srcId) ?? 0;
    subCounters.set(item.srcId, count + 1);

    const roundedPts: Vec2[] = item.points.map(([x, y]) => [
      Number(x.toFixed(4)),
      Number(y.toFixed(4)),
    ]);
    const thicknessJitter = 0.85 + rand() * 0.42;

    const def: SilhouettePieceDef = {
      id: `${item.srcId}_s${count}`,
      points: roundedPts,
      depthFactor: 0,
      thickness: Number((item.thickness * thicknessJitter).toFixed(3)),
      material: 'slate',
      bevelSize: item.bevelSize,
    };

    if (item.isLayer2) {
      layer2Shards.push(def);
    } else {
      layer1Shards.push(def);
    }
  }

  assignDispersedDepths(layer1Shards, rand);
  if (layer2Shards.length > 0) {
    assignDispersedDepths(layer2Shards, rand);
  }

  return {
    pieces: layer1Shards,
    layer2Pieces: layer2Shards.length > 0 ? layer2Shards : undefined,
    totalShardCount: layer1Shards.length + layer2Shards.length,
  };
}
