import type { SilhouettePieceDef } from './levels';

export type DifficultyTier = 'TUTORIAL' | 'NOVICE' | 'ADEPT' | 'LAYERED' | 'MASTER';

export interface DifficultySpec {
  tier: DifficultyTier;
  label: string;
  shortLabel: string;
  rank: 0 | 1 | 2 | 3 | 4;
  /** Maximum normalized bounding-box span (width or height in [0..1]) per shard */
  maxShardSpan: number;
  /** Maximum normalized polygon area (UV²) per shard */
  maxShardArea: number;
  /** Minimum area threshold below which we stop bisecting to avoid microscopic slivers */
  minShardArea: number;
  /** Target minimum shard count per level so even compact landmarks get well-fractured */
  targetMinShards: number;
  /** Target maximum shard count per level for optimal sculptural clarity & 60fps shadow performance */
  targetMaxShards: number;
  /** Subtle internal fracture seam overlap (UV units) to prevent hairline shadow cracks at 0° */
  seamOverlap: number;
  /** Optical depth spread along the light-to-scroll projection ray */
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
    maxShardSpan: 0.65,
    maxShardArea: 0.25,
    minShardArea: 0.002,
    targetMinShards: 7,
    targetMaxShards: 12,
    seamOverlap: 0.0028,
    depthSpread: 2.75,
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
    maxShardSpan: 0.23,
    maxShardArea: 0.028,
    minShardArea: 0.0022,
    targetMinShards: 22,
    targetMaxShards: 28,
    seamOverlap: 0.0032,
    depthSpread: 4.0,
    toleranceDeg: 2.3,
    speedrunSec: 28,
    star3Sec: 48,
    star2Sec: 95,
  },
  ADEPT: {
    tier: 'ADEPT',
    label: '寻幽 · 进阶',
    shortLabel: '进阶',
    rank: 2,
    maxShardSpan: 0.17,
    maxShardArea: 0.017,
    minShardArea: 0.0016,
    targetMinShards: 32,
    targetMaxShards: 42,
    seamOverlap: 0.0032,
    depthSpread: 5.0,
    toleranceDeg: 2.0,
    speedrunSec: 38,
    star3Sec: 65,
    star2Sec: 120,
  },
  LAYERED: {
    tier: 'LAYERED',
    label: '叠影 · 双层',
    shortLabel: '双层',
    rank: 3,
    maxShardSpan: 0.155,
    maxShardArea: 0.015,
    minShardArea: 0.0014,
    targetMinShards: 38,
    targetMaxShards: 48,
    seamOverlap: 0.0032,
    depthSpread: 5.6,
    toleranceDeg: 1.85,
    speedrunSec: 48,
    star3Sec: 80,
    star2Sec: 140,
  },
  MASTER: {
    tier: 'MASTER',
    label: '化境 · 宗师',
    shortLabel: '宗师',
    rank: 4,
    maxShardSpan: 0.135,
    maxShardArea: 0.0115,
    minShardArea: 0.0011,
    targetMinShards: 48,
    targetMaxShards: 60,
    seamOverlap: 0.0032,
    depthSpread: 6.4,
    toleranceDeg: 1.7,
    speedrunSec: 62,
    star3Sec: 95,
    star2Sec: 165,
  },
};

type Vec2 = [number, number];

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

/**
 * Exact 2-Crossing Chord Splitter for ANY simple polygon (convex OR concave).
 * If the straight line `dot(p, normal) = threshold` intersects the polygon boundary at
 * EXACTLY 2 edges, it partitions the polygon into two guaranteed-simple, non-self-intersecting,
 * sliver-free polygons (preserving curved arches & eave silhouettes seamlessly!).
 * Returns `null` if the line hits 0 or >2 edges so the caller can try another oblique cut angle.
 */
function splitSimplePolygonTwoCrossings(
  poly: Vec2[],
  nx: number,
  ny: number,
  threshold: number
): { neg: Vec2[]; pos: Vec2[] } | null {
  const n = poly.length;
  if (n < 3) return null;

  // Evaluate signed distance from cut line; nudge exact zeros by tiny epsilon to avoid vertex tangencies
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

  // Strictly require exactly 2 boundary crossings to guarantee two simple, disconnected-free polygons
  if (crossings.length !== 2) return null;

  const [c0, c1] = crossings;
  if (c0.fromNegToPos === c1.fromNegToPos) return null;

  // Build Chain A: from c0.pt -> vertices (c0.edgeIdx+1 .. c1.edgeIdx) -> c1.pt
  const chainA: Vec2[] = [c0.pt];
  let idx = (c0.edgeIdx + 1) % n;
  while (true) {
    chainA.push(poly[idx]);
    if (idx === c1.edgeIdx) break;
    idx = (idx + 1) % n;
  }
  chainA.push(c1.pt);

  // Build Chain B: from c1.pt -> vertices (c1.edgeIdx+1 .. c0.edgeIdx) -> c0.pt
  const chainB: Vec2[] = [c1.pt];
  idx = (c1.edgeIdx + 1) % n;
  while (true) {
    chainB.push(poly[idx]);
    if (idx === c0.edgeIdx) break;
    idx = (idx + 1) % n;
  }
  chainB.push(c0.pt);

  const cleanA = sanitizeCCW(chainA);
  const cleanB = sanitizeCCW(chainB);
  if (cleanA.length < 3 || cleanB.length < 3) return null;

  // c0.fromNegToPos === true means vertices immediately after c0.edgeIdx are on the POSITIVE side
  return c0.fromNegToPos ? { pos: cleanA, neg: cleanB } : { neg: cleanA, pos: cleanB };
}

/**
 * Finds an organic oblique 2-crossing fracture line across a polygon (convex or concave)
 * and splits it cleanly with microscopic internal seam overlap (`seamOverlap`) so 3D cast
 * shadows merge airtight at 0° while outer silhouette contours stay 100% pixel-exact.
 */
function tryFractureOnce(
  poly: Vec2[],
  spec: DifficultySpec,
  rand: () => number
): [Vec2[], Vec2[]] | null {
  const b = getBounds(poly);
  const totalArea = Math.abs(signedArea(poly));
  if (totalArea < spec.minShardArea * 1.9) return null;

  // Primary cut normal cuts across the longest dimension (horizontal span -> vertical-ish cut)
  const primaryNormalAngle = b.w >= b.h ? 0 : Math.PI * 0.5;
  const flip = rand() < 0.5 ? 1 : -1;

  // Try organic oblique angles first (±22°, ±34°, ±12°, 0°), then cross-axis fallback if concave arch blocks
  const candidateOffsetsDeg = [
    flip * (18 + rand() * 14),
    -flip * (20 + rand() * 14),
    flip * 8,
    0,
    flip * 42,
    -flip * 42,
    90 + flip * 18,
    90 - flip * 18,
    90,
  ];

  let bestPair: [Vec2[], Vec2[]] | null = null;
  let bestBalance = -Infinity;

  for (const offsetDeg of candidateOffsetsDeg) {
    const rad = primaryNormalAngle + (offsetDeg * Math.PI) / 180;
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
    if (extent < 0.025) continue;

    // Try center projection + slight offsets to find a clean balanced 2-crossing chord
    const centroidProj = b.cx * nx + b.cy * ny;
    const fracOffsets = [0, 0.07, -0.07, 0.14, -0.14];

    for (const fOff of fracOffsets) {
      const threshold = Math.max(
        minProj + extent * 0.28,
        Math.min(maxProj - extent * 0.28, centroidProj + fOff * extent)
      );

      // Compute exact non-overlapping split first to validate balance
      const exact = splitSimplePolygonTwoCrossings(poly, nx, ny, threshold);
      if (!exact) continue;

      const areaNeg = Math.abs(signedArea(exact.neg));
      const areaPos = Math.abs(signedArea(exact.pos));
      if (areaNeg < spec.minShardArea * 0.65 || areaPos < spec.minShardArea * 0.65) continue;

      const minRatio = Math.min(areaNeg, areaPos) / (areaNeg + areaPos);
      if (minRatio < 0.18) continue;

      // Apply subtle internal overlap along the cut line only (keeps perimeter 100% exact!)
      const halfOverlap = Math.min(spec.seamOverlap * 0.5, extent * 0.08);
      const negSplit = splitSimplePolygonTwoCrossings(poly, nx, ny, threshold + halfOverlap);
      const posSplit = splitSimplePolygonTwoCrossings(poly, nx, ny, threshold - halfOverlap);

      const shardA = negSplit ? negSplit.neg : exact.neg;
      const shardB = posSplit ? posSplit.pos : exact.pos;

      // Prefer well-balanced cuts aligned with the primary oblique angle
      const anglePenalty = Math.abs(offsetDeg) > 65 ? 0.18 : 0;
      const score = minRatio - anglePenalty;
      if (score > bestBalance) {
        bestBalance = score;
        bestPair = [shardA, shardB];
        // Early accept any great oblique cut on the longest axis
        if (minRatio >= 0.34 && anglePenalty === 0) {
          return bestPair;
        }
      }
    }
  }

  return bestPair;
}

/**
 * Spatial-repulsion depth allocator:
 * Assigns depthFactor values across [-0.98, +0.98] so any two shards that are neighbors in
 * the target silhouette are pushed to strongly contrasting depths along the light ray.
 * When rotated off-angle, adjacent fragments scatter dramatically in parallax, hiding the contour!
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

  // Assign largest shards first so major shapes get maximum depth separation from their neighbors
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
        if (dist2D < 0.30 && sep < minWeightedSep) {
          minWeightedSep = sep;
        }
        sumWeightedSep += depthDiff * weight;
      }

      const combined =
        (minWeightedSep === Infinity ? 1.5 : minWeightedSep * 1.55) +
        sumWeightedSep * 0.04 +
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

interface WorkingShard {
  srcId: string;
  material: 'slate' | 'bronze';
  thickness: number;
  bevelSize: number;
  isLayer2: boolean;
  isAnchor: boolean;
  points: Vec2[];
  splitDepth: number;
}

/**
 * Deterministically fractures a level's exact silhouette polygons into finely sized,
 * sliver-free, depth-dispersed 3D puzzle shards according to its DifficultyTier.
 * Preserves designated landmark anchor pieces (max 1 gentle split) so players always
 * have recognizable visual footholds even on high-difficulty stages.
 */
export function fractureLevelPieces(
  levelId: number,
  sourcePieces: SilhouettePieceDef[],
  tier: DifficultyTier,
  layer2SourceIds?: string[],
  anchorSourceIds?: string[]
): FracturedLevelResult {
  const spec = DIFFICULTY_SPECS[tier];
  const rand = mulberry32(9300 + levelId * 389 + spec.rank * 71);

  // Tutorial prologue keeps the original clean, recognizable pieces intact with gentle depth separation
  // so brand-new players immediately grasp how 3D fragments converge into a silhouette shadow.
  if (tier === 'TUTORIAL') {
    const cleanPieces = sourcePieces.map((src) => ({
      ...src,
      points: src.points.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))] as Vec2),
    }));
    return {
      pieces: cleanPieces,
      totalShardCount: cleanPieces.length,
    };
  }

  const layer2Set = new Set(layer2SourceIds ?? []);
  const anchorSet = new Set(anchorSourceIds ?? []);
  const isDualLayer = layer2Set.size > 0;

  // Seed working pool with cleaned source polygons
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
      isAnchor: anchorSet.has(src.id),
      points: clean,
      splitDepth: 0,
    });
  }

  // Unified Largest-First Priority Fracture Loop:
  // Breaks large non-anchor regions first while protecting signature landmark anchor pieces
  // so every level retains readable silhouette clues rather than turning into pure noise.
  const finalized: WorkingShard[] = pool.slice();
  let safety = 120;

  while (finalized.length < spec.targetMaxShards && safety-- > 0) {
    let bestIdx = -1;
    let bestScore = -1;
    let anyOversized = false;

    for (let i = 0; i < finalized.length; i++) {
      const item = finalized[i];
      const maxDepth = item.isAnchor ? 1 : 6;
      if (item.splitDepth >= maxDepth) continue;
      const area = Math.abs(signedArea(item.points));
      if (area < spec.minShardArea * 2.0) continue;
      const b = getBounds(item.points);
      const spanRatio = Math.max(b.w, b.h) / spec.maxShardSpan;
      const areaRatio = area / spec.maxShardArea;
      const maxRatio = Math.max(spanRatio, areaRatio);

      if (maxRatio > 1.0 && !item.isAnchor) {
        anyOversized = true;
      }
      // Prioritize oversized non-anchor shapes first; anchor pieces only split if huge
      const anchorWeight = item.isAnchor ? 0.35 : 1.0;
      const score = (maxRatio * 1.4 + area * 12) * anchorWeight;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    // Stop once all non-anchor shards are under size/area caps AND we met targetMinShards
    if (bestIdx === -1 || (!anyOversized && finalized.length >= spec.targetMinShards)) {
      break;
    }

    const target = finalized[bestIdx];
    const split = tryFractureOnce(target.points, spec, rand);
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

  // Phase 3: Materialize into SilhouettePieceDef arrays & disperse depths aggressively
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
    const thicknessJitter = 0.84 + rand() * 0.34;
    // On dual-layer levels, distinguish Layer 2 visually with warm antique bronze vs Layer 1 karst slate
    const material: 'slate' | 'bronze' = isDualLayer
      ? item.isLayer2
        ? 'bronze'
        : 'slate'
      : item.isAnchor
        ? 'bronze'
        : item.material === 'bronze'
          ? rand() < 0.78
            ? 'bronze'
            : 'slate'
          : rand() < 0.14
            ? 'bronze'
            : 'slate';

    const def: SilhouettePieceDef = {
      id: `${item.srcId}_s${count}`,
      points: roundedPts,
      depthFactor: 0,
      thickness: Number((item.thickness * thicknessJitter).toFixed(3)),
      material,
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
