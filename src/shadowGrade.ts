import type { SilhouettePieceDef } from './levels';

/**
 * CPU replica of the optical shadow the floating fragments cast onto the Xuan paper.
 *
 * The 3D fragments are built by inverse-perspective slicing from LIGHT_POS toward the
 * scroll centre, so at identity rotation every vertex projects onto its authored UV.
 * This module re-projects the same polygons for an arbitrary yaw/pitch, rasterizes the
 * union into a small coverage grid, and compares it against the authored silhouette.
 *
 * Used for (a) a perceptually meaningful "契合度" readout, and (b) a measured
 * directional cue — no guessing which way the shadow needs to move.
 */

export interface ShadowSceneGeometry {
  scrollW: number;
  scrollH: number;
  scrollCenter: { x: number; y: number; z: number };
  lightPos: { x: number; y: number; z: number };
  rayT0: number;
  raySpread: number;
}

interface ProjectedPiece {
  /** Local plate coordinates (already scaled by the ray parameter k) */
  xs: Float32Array;
  ys: Float32Array;
  /** Offset that keeps the plate on the light ray (depth staggering) */
  ox: number;
  oy: number;
  oz: number;
  /** Authored UV polygon, for the target mask */
  uv: Float32Array;
}

export interface ShadowGrade {
  /** Intersection over union of cast shadow vs authored silhouette, 0..1 */
  iou: number;
  /** Fraction of the authored silhouette that received no shadow (holes) */
  missing: number;
  /** Fraction of cast ink that lands outside the authored silhouette (spill) */
  spill: number;
}

export type CueAxis = 'yaw-' | 'yaw+' | 'pitch-' | 'pitch+';

const GRID_W = 128;
const GRID_H = 80;

export class ShadowGrader {
  private readonly geo: ShadowSceneGeometry;
  /** Rotation origin of the floating sculpture: LIGHT_POS + t0 * (scroll - light) */
  private readonly origin: { x: number; y: number; z: number };
  private pieces: ProjectedPiece[] = [];
  private target = new Uint8Array(GRID_W * GRID_H);
  private targetInk = 0;
  private readonly cur = new Uint8Array(GRID_W * GRID_H);
  private readonly xsBuf: number[] = [];

  constructor(geo: ShadowSceneGeometry) {
    this.geo = geo;
    const { scrollCenter: s, lightPos: l, rayT0 } = geo;
    this.origin = {
      x: l.x + rayT0 * (s.x - l.x),
      y: l.y + rayT0 * (s.y - l.y),
      z: l.z + rayT0 * (s.z - l.z),
    };
  }

  /** Rebuild the authored target mask and per-piece plate geometry for a level. */
  setLevel(pieces: SilhouettePieceDef[], depthSpread: number): void {
    const { scrollW, scrollH, rayT0, raySpread } = this.geo;
    const spreadScale = Math.min(1.15, Math.max(0.85, depthSpread / 3.8));

    this.pieces = [];
    for (const piece of pieces) {
      if (piece.points.length < 3) continue;
      const k = Math.min(0.38, Math.max(0.19, rayT0 + (piece.depthFactor || 0) * raySpread * spreadScale));
      const n = piece.points.length;
      const xs = new Float32Array(n);
      const ys = new Float32Array(n);
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const [u, v] = piece.points[i];
        xs[i] = k * (u - 0.5) * scrollW;
        ys[i] = k * (v - 0.5) * scrollH;
        uv[i * 2] = u;
        uv[i * 2 + 1] = v;
      }
      const dt = k - rayT0;
      this.pieces.push({
        xs,
        ys,
        ox: (this.geo.scrollCenter.x - this.geo.lightPos.x) * dt,
        oy: (this.geo.scrollCenter.y - this.geo.lightPos.y) * dt,
        oz: (this.geo.scrollCenter.z - this.geo.lightPos.z) * dt,
        uv,
      });
    }

    this.target.fill(0);
    for (const p of this.pieces) this.fillPolygon(this.target, p.uv);
    let ink = 0;
    for (let i = 0; i < this.target.length; i++) ink += this.target[i];
    this.targetInk = Math.max(1, ink);
  }

  /** Grade the shadow produced by the given yaw/pitch (radians, YXZ order like the engine). */
  grade(yawRad: number, pitchRad: number): ShadowGrade {
    const m = this.cur;
    m.fill(0);
    const cy = Math.cos(yawRad), sy = Math.sin(yawRad);
    const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
    const g = this.geo;
    const o = this.origin;

    const projX: number[] = new Array(64);
    const projY: number[] = new Array(64);

    for (const p of this.pieces) {
      const n = p.xs.length;
      for (let i = 0; i < n; i++) {
        // plate vertex in the sculpture frame (rotation is about the sculpture centre)
        let vx = p.xs[i] + p.ox;
        let vy = p.ys[i] + p.oy;
        let vz = p.oz;
        // Rx(pitch) then Ry(yaw)
        const y1 = vy * cp - vz * sp;
        const z1 = vy * sp + vz * cp;
        const x2 = vx * cy + z1 * sy;
        const z2 = -vx * sy + z1 * cy;
        const wx = o.x + x2;
        const wy = o.y + y1;
        const wz = o.z + z2;
        // project along the lamp ray onto the scroll plane
        const t = (g.scrollCenter.z - g.lightPos.z) / (wz - g.lightPos.z);
        projX[i] = 0.5 + (g.lightPos.x + t * (wx - g.lightPos.x) - g.scrollCenter.x) / g.scrollW;
        projY[i] = 0.5 + (g.lightPos.y + t * (wy - g.lightPos.y) - g.scrollCenter.y) / g.scrollH;
      }
      this.fillProjected(m, projX, projY, n);
    }

    let inter = 0;
    let union = 0;
    let shadowInk = 0;
    for (let i = 0; i < m.length; i++) {
      const a = this.target[i];
      const b = m[i];
      if (a && b) inter++;
      if (a || b) union++;
      shadowInk += b;
    }
    const t = this.targetInk;
    return {
      iou: union > 0 ? inter / union : 0,
      missing: (t - inter) / t,
      spill: Math.max(0, shadowInk - inter) / t,
    };
  }

  private fillProjected(dst: Uint8Array, xs: number[], ys: number[], n: number): void {
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      if (ys[i] < minY) minY = ys[i];
      if (ys[i] > maxY) maxY = ys[i];
    }
    if (minY > 1 || maxY < 0) return;
    const y0 = Math.max(0, Math.floor((1 - Math.min(1, maxY)) * GRID_H));
    const y1 = Math.min(GRID_H - 1, Math.ceil((1 - Math.max(0, minY)) * GRID_H));
    for (let gy = y0; gy <= y1; gy++) {
      const yc = 1 - (gy + 0.5) / GRID_H;
      const rows = this.xsBuf;
      rows.length = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if ((ys[i] <= yc && ys[j] > yc) || (ys[j] <= yc && ys[i] > yc)) {
          rows.push(xs[i] + ((yc - ys[i]) / (ys[j] - ys[i])) * (xs[j] - xs[i]));
        }
      }
      if (rows.length < 2) continue;
      rows.sort((a, b) => a - b);
      for (let i = 0; i + 1 < rows.length; i += 2) {
        const xa = Math.max(0, Math.round(rows[i] * GRID_W));
        const xb = Math.min(GRID_W - 1, Math.round(rows[i + 1] * GRID_W));
        const row = gy * GRID_W;
        for (let x = xa; x <= xb; x++) dst[row + x] = 1;
      }
    }
  }

  private fillPolygon(dst: Uint8Array, uv: Float32Array): void {
    const n = uv.length / 2;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const v = uv[i * 2 + 1];
      if (v < minY) minY = v;
      if (v > maxY) maxY = v;
    }
    const y0 = Math.max(0, Math.floor((1 - Math.min(1, maxY)) * GRID_H));
    const y1 = Math.min(GRID_H - 1, Math.ceil((1 - Math.max(0, minY)) * GRID_H));
    for (let gy = y0; gy <= y1; gy++) {
      const yc = 1 - (gy + 0.5) / GRID_H;
      const rows = this.xsBuf;
      rows.length = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ay = uv[i * 2 + 1];
        const by = uv[j * 2 + 1];
        if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) {
          const ax = uv[i * 2];
          const bx = uv[j * 2];
          rows.push(ax + ((yc - ay) / (by - ay)) * (bx - ax));
        }
      }
      if (rows.length < 2) continue;
      rows.sort((a, b) => a - b);
      for (let i = 0; i + 1 < rows.length; i += 2) {
        const xa = Math.max(0, Math.round(rows[i] * GRID_W));
        const xb = Math.min(GRID_W - 1, Math.round(rows[i + 1] * GRID_W));
        const row = gy * GRID_W;
        for (let x = xa; x <= xb; x++) dst[row + x] = 1;
      }
    }
  }
}
