import * as THREE from 'three';
import { LevelConfig, SilhouettePieceDef } from './levels';
import { renderExtendedGuilinLevel } from './proceduralPaintings';

/** Deterministic pseudo-random helper so procedural landscapes & textures stay crisp and reproducible */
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

/** Convert normalized scroll UV (x: 0..1 left->right, y: 0..1 bottom->top) to 2D Canvas pixel coords */
function uvToPx(uv: [number, number], w: number, h: number): [number, number] {
  return [uv[0] * w, (1 - uv[1]) * h];
}

function tracePiecePath(ctx: CanvasRenderingContext2D, piece: SilhouettePieceDef, w: number, h: number): void {
  if (piece.points.length < 3) return;
  const [x0, y0] = uvToPx(piece.points[0], w, h);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  for (let i = 1; i < piece.points.length; i++) {
    const [x, y] = uvToPx(piece.points[i], w, h);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** Generate organic Xuan paper (宣纸) Canvas + Three.js Texture */
export function createXuanPaperCanvas(width = 1024, height = 640): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(1088);

  // Base warm aged Xuan paper gradient
  const grad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.46,
    width * 0.08,
    width * 0.5,
    height * 0.5,
    width * 0.72
  );
  grad.addColorStop(0, '#f7f2e7');
  grad.addColorStop(0.65, '#f0e7d6');
  grad.addColorStop(1, '#e3d7c0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal laid paper screen lines (帘纹)
  ctx.strokeStyle = 'rgba(155, 136, 108, 0.045)';
  ctx.lineWidth = 1;
  for (let y = 0; y < height; y += 5) {
    ctx.beginPath();
    ctx.moveTo(0, y + (rand() - 0.5) * 0.6);
    ctx.lineTo(width, y + (rand() - 0.5) * 0.6);
    ctx.stroke();
  }

  // Fine mulberry & bark paper fibers (檀皮纤维)
  for (let i = 0; i < 2400; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const len = 4 + rand() * 18;
    const ang = rand() * Math.PI * 2;
    const alpha = 0.025 + rand() * 0.055;
    ctx.strokeStyle = rand() > 0.4 ? `rgba(166, 145, 114, ${alpha})` : `rgba(255, 252, 244, ${alpha * 1.3})`;
    ctx.lineWidth = 0.6 + rand() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(ang + 0.3) * len * 0.5,
      y + Math.sin(ang + 0.3) * len * 0.5,
      x + Math.cos(ang) * len,
      y + Math.sin(ang) * len
    );
    ctx.stroke();
  }

  // Subtle antique watercolor clouding speckles
  for (let i = 0; i < 45; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 30 + rand() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(196, 178, 148, 0.045)');
    g.addColorStop(1, 'rgba(196, 178, 148, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  return canvas;
}

/** Generate refined frosted mineral sculpture textures: moonlit jade-white, deep slate-teal, pearl jade */
export function createFragmentMaterialTextures(
  kind: 'slate' | 'bronze' | 'basalt',
  maxAnisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  const rand = mulberry32(kind === 'slate' ? 4012 : kind === 'basalt' ? 9137 : 7731);

  if (kind === 'slate') {
    // Pure Serene Frosted Celadon-White Jade (温润青白玉 #DCE5E3)
    // Ultra-clean, smooth satin jade surface with whisper-soft natural mineral translucency (zero scratches!)
    actx.fillStyle = '#dce5e3';
    actx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#6c6c6c'; // ~0.42 smooth frosted satin
    rctx.fillRect(0, 0, size, size);

    // Whisper-subtle natural translucent jade clouding
    for (let i = 0; i < 32; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 68 + rand() * 140;
      const g = actx.createRadialGradient(x, y, 0, x, y, rad);
      const bright = rand() > 0.48;
      g.addColorStop(0, bright ? 'rgba(244, 249, 248, 0.22)' : 'rgba(162, 184, 186, 0.11)');
      g.addColorStop(1, 'rgba(220, 229, 227, 0)');
      actx.fillStyle = g;
      actx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

      const rg = rctx.createRadialGradient(x, y, 0, x, y, rad);
      rg.addColorStop(0, bright ? 'rgba(96, 96, 96, 0.18)' : 'rgba(128, 128, 128, 0.16)');
      rg.addColorStop(1, 'rgba(108, 108, 108, 0)');
      rctx.fillStyle = rg;
      rctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Ultra-fine porcelain-smooth micro-frosting
    for (let i = 0; i < 900; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.8 + rand() * 1.4;
      const bright = rand() > 0.5;
      actx.fillStyle = bright ? 'rgba(248, 252, 251, 0.08)' : 'rgba(148, 168, 172, 0.05)';
      actx.fillRect(x, y, r, r);
    }
  } else if (kind === 'basalt') {
    // Refined Matte Celadon-Slate Reverse Face (青灰磨砂背玉 #485d64 -> clean front/back distinction, never black)
    actx.fillStyle = '#4a6068';
    actx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#a8a8a8';
    rctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 28; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 60 + rand() * 130;
      const g = actx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, rand() > 0.5 ? 'rgba(108, 130, 136, 0.16)' : 'rgba(46, 62, 68, 0.18)');
      g.addColorStop(1, 'rgba(74, 96, 104, 0)');
      actx.fillStyle = g;
      actx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    for (let i = 0; i < 1100; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.9 + rand() * 1.6;
      actx.fillStyle = rand() > 0.5 ? 'rgba(124, 146, 152, 0.08)' : 'rgba(36, 49, 55, 0.10)';
      actx.fillRect(x, y, r, r);
    }
  } else {
    // Translucent Pearl-Celadon Jade (温润青白玉)
    actx.fillStyle = '#dce5e3';
    actx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#686868';
    rctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 28; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 52 + rand() * 115;
      const g = actx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, rand() > 0.45 ? 'rgba(246, 250, 248, 0.24)' : 'rgba(154, 178, 182, 0.14)');
      g.addColorStop(1, 'rgba(220, 229, 227, 0)');
      actx.fillStyle = g;
      actx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, bumpMap, roughnessMap };
}

/**
 * Rasterize the exact binary silhouette mask from a level's pieces.
 * White (#ffffff) = background paper, Black (#000000) = silhouette interior.
 */
export function createSilhouetteMaskCanvas(level: LevelConfig, width = 1024, height = 640): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#000000';
  const allPieces =
    level.silhouettePieces && level.silhouettePieces.length > 0
      ? level.silhouettePieces
      : [...level.pieces, ...(level.layer2Pieces ?? [])];
  for (const piece of allPieces) {
    tracePiecePath(ctx, piece, width, height);
    ctx.fill();
  }

  return canvas;
}

/**
 * Renders the level's exact restored shadow silhouette as a refined museum Xuan-paper ink print
 * (warm paper backdrop, subtle celadon-gold halo, crisp sumi-ink silhouette, and crimson seal).
 */
export function createStyledSilhouetteCanvas(
  level: LevelConfig,
  width = 1024,
  height = 640
): HTMLCanvasElement {
  const canvas = createXuanPaperCanvas(width, height);
  const ctx = canvas.getContext('2d')!;

  // Soft warm celadon-gold radial illumination behind the shadow projection
  const halo = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    width * 0.06,
    width * 0.5,
    height * 0.5,
    width * 0.56
  );
  halo.addColorStop(0, 'rgba(218, 198, 152, 0.24)');
  halo.addColorStop(0.55, 'rgba(92, 134, 122, 0.08)');
  halo.addColorStop(1, 'rgba(30, 38, 40, 0.14)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  // Compute lowest Y (highest screen y) of the silhouette to draw a delicate horizontal mist ground line
  const allPieces =
    level.silhouettePieces && level.silhouettePieces.length > 0
      ? level.silhouettePieces
      : [...level.pieces, ...(level.layer2Pieces ?? [])];
  let minUvY = 0.24;
  for (const piece of allPieces) {
    for (const [, v] of piece.points) {
      if (v < minUvY) minUvY = v;
    }
  }
  const baseLineY = (1 - Math.max(0.16, minUvY)) * height;

  // Delicate pale sumi-ink reflection wash beneath the baseline
  const washGrad = ctx.createLinearGradient(0, baseLineY, 0, height);
  washGrad.addColorStop(0, 'rgba(36, 48, 50, 0.10)');
  washGrad.addColorStop(0.4, 'rgba(36, 48, 50, 0.04)');
  washGrad.addColorStop(1, 'rgba(36, 48, 50, 0)');
  ctx.fillStyle = washGrad;
  ctx.fillRect(0, baseLineY, width, height - baseLineY);

  // Subtle horizontal ink horizon brush stroke
  ctx.strokeStyle = 'rgba(32, 42, 44, 0.16)';
  ctx.lineWidth = Math.max(1, width * 0.0014);
  ctx.beginPath();
  ctx.moveTo(width * 0.05, baseLineY);
  ctx.lineTo(width * 0.95, baseLineY);
  ctx.stroke();

  // Crisp deep sumi-ink shadow silhouette with delicate golden-celadon edge luminescence
  ctx.save();
  ctx.shadowColor = 'rgba(120, 158, 144, 0.34)';
  ctx.shadowBlur = Math.max(8, width * 0.014);
  ctx.fillStyle = '#182022';
  for (const piece of allPieces) {
    tracePiecePath(ctx, piece, width, height);
    ctx.fill();
  }
  ctx.restore();

  // Second crisp unblurred sumi-ink pass for razor-sharp contour edges
  ctx.fillStyle = '#161d1f';
  for (const piece of allPieces) {
    tracePiecePath(ctx, piece, width, height);
    ctx.fill();
  }

  // Fine gallery inner rule & miniature crimson seal
  const pad = Math.round(width * 0.022);
  ctx.strokeStyle = 'rgba(54, 58, 52, 0.16)';
  ctx.lineWidth = Math.max(1, width * 0.0012);
  ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

  const sealSize = Math.round(width * 0.04);
  drawSealStamp(ctx, width - pad - sealSize - 10, pad + 10, sealSize, '寻影');

  return canvas;
}

/** Paint a flock of distant delicate ink birds (白鹭/归雁) */
function drawInkBirds(
  ctx: CanvasRenderingContext2D,
  birds: Array<{ x: number; y: number; s: number }>,
  color = 'rgba(34, 48, 52, 0.65)'
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (const b of birds) {
    ctx.lineWidth = Math.max(1.2, b.s * 0.14);
    ctx.beginPath();
    ctx.moveTo(b.x - b.s, b.y + b.s * 0.15);
    ctx.quadraticCurveTo(b.x - b.s * 0.45, b.y - b.s * 0.45, b.x, b.y);
    ctx.quadraticCurveTo(b.x + b.s * 0.45, b.y - b.s * 0.45, b.x + b.s, b.y + b.s * 0.2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Paint layered translucent drifting valley mist bands */
function drawMistRibbon(
  ctx: CanvasRenderingContext2D,
  w: number,
  yCenter: number,
  bandHeight: number,
  alpha: number,
  seed: number
): void {
  const rand = mulberry32(seed);
  ctx.save();
  for (let i = 0; i < 16; i++) {
    const cx = (i / 15) * w + (rand() - 0.5) * 140;
    const cy = yCenter + (rand() - 0.5) * bandHeight * 0.55;
    const rx = 140 + rand() * 210;
    const ry = bandHeight * (0.45 + rand() * 0.45);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
    g.addColorStop(0, `rgba(246, 242, 232, ${alpha})`);
    g.addColorStop(0.6, `rgba(242, 238, 228, ${alpha * 0.42})`);
    g.addColorStop(1, 'rgba(242, 238, 228, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** Paint traditional Chinese crimson seal stamp (朱文印章) on the canvas */
function drawSealStamp(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, text = '桂林'): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(176, 48, 38, 0.86)';
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, 3);
  ctx.fill();

  ctx.strokeStyle = 'rgba(246, 239, 226, 0.88)';
  ctx.lineWidth = Math.max(1.5, size * 0.055);
  ctx.strokeRect(size * 0.1, size * 0.1, size * 0.8, size * 0.8);

  ctx.fillStyle = '#f7efe0';
  ctx.font = `600 ${Math.floor(size * 0.42)}px "Noto Serif SC", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = text.split('');
  if (chars.length === 2) {
    ctx.fillText(chars[0], size * 0.5, size * 0.32);
    ctx.fillText(chars[1], size * 0.5, size * 0.70);
  } else {
    ctx.fillText(text, size * 0.5, size * 0.52);
  }
  ctx.restore();
}

/**
 * High-Resolution Procedural Guilin Landscape Painting (1600×1000).
 * Strictly aligned pixel-for-pixel with each level's silhouette polygons!
 */
export function createProceduralGuilinCanvas(level: LevelConfig, width = 1600, height = 1000): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(level.id * 9137);

  if (level.id === 1) {
    // =========================================================================
    // LEVEL 1: 《水月洞天》 桂林 · 象鼻山 (Dawn Qinglü Shanshui)
    // =========================================================================
    const waterY = height * (1 - 0.25); // Matches silhouette waterline y=0.25!

    // 1. Luminous dawn sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#c8d9d4');
    sky.addColorStop(0.42, '#e6e4d5');
    sky.addColorStop(0.78, '#f3e1c4');
    sky.addColorStop(1, '#f4d4a6');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, waterY + 4);

    // Morning sun & luminous halo glowing softly behind the Water Moon Cave
    const caveCx = width * 0.585;
    const sunGrad = ctx.createRadialGradient(caveCx, waterY - 40, 12, caveCx, waterY - 40, 320);
    sunGrad.addColorStop(0, 'rgba(255, 248, 224, 0.92)');
    sunGrad.addColorStop(0.25, 'rgba(252, 224, 168, 0.52)');
    sunGrad.addColorStop(0.65, 'rgba(242, 200, 146, 0.16)');
    sunGrad.addColorStop(1, 'rgba(242, 200, 146, 0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, width, waterY);

    // 2. Distant hazy Guilin karst silhouettes (far background layers)
    const drawFarPeaks = (peaks: [number, number][], fill: string) => {
      ctx.beginPath();
      ctx.moveTo(0, waterY);
      for (const [px, py] of peaks) {
        ctx.lineTo(px * width, waterY - py * height);
      }
      ctx.lineTo(width, waterY);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    drawFarPeaks(
      [
        [0, 0.16], [0.08, 0.29], [0.16, 0.21], [0.25, 0.34], [0.34, 0.24],
        [0.44, 0.30], [0.56, 0.22], [0.68, 0.33], [0.78, 0.25], [0.88, 0.36], [1.0, 0.22],
      ],
      'rgba(136, 164, 158, 0.38)'
    );
    drawFarPeaks(
      [
        [0, 0.10], [0.11, 0.22], [0.22, 0.15], [0.36, 0.21], [0.51, 0.14],
        [0.64, 0.20], [0.77, 0.16], [0.89, 0.27], [0.96, 0.18], [1.0, 0.14],
      ],
      'rgba(96, 134, 128, 0.44)'
    );

    drawMistRibbon(ctx, width, waterY - 85, 110, 0.34, 101);

    // 3. Exact Silhouette-Aligned Elephant Trunk Hill painted in rich Qinglü Shanshui
    ctx.save();
    // Clip to exact Level 1 silhouette so it matches 100% with the cast shadow
    ctx.beginPath();
    for (const piece of level.pieces) {
      const [x0, y0] = uvToPx(piece.points[0], width, height);
      ctx.moveTo(x0, y0);
      for (let i = 1; i < piece.points.length; i++) {
        const [x, y] = uvToPx(piece.points[i], width, height);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.clip();

    // Rich mineral green & ochre karst cliff base fill
    const hillGrad = ctx.createLinearGradient(width * 0.15, height * 0.18, width * 0.82, waterY);
    hillGrad.addColorStop(0, '#2c584e');
    hillGrad.addColorStop(0.35, '#244b44');
    hillGrad.addColorStop(0.68, '#385748');
    hillGrad.addColorStop(1, '#1d3633');
    ctx.fillStyle = hillGrad;
    ctx.fillRect(0, 0, width, waterY + 20);

    // Warm sunlit ochre limestone cliff facets (喀斯特裸岩质感)
    for (let i = 0; i < 65; i++) {
      const rx = width * (0.12 + rand() * 0.72);
      const ry = height * (0.28 + rand() * 0.46);
      const rw = 22 + rand() * 64;
      const rh = 18 + rand() * 48;
      const g = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
      g.addColorStop(0, 'rgba(182, 152, 104, 0.28)');
      g.addColorStop(1, 'rgba(54, 72, 62, 0.08)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + rw * 0.8, ry - rh * 0.2);
      ctx.lineTo(rx + rw, ry + rh);
      ctx.lineTo(rx - rw * 0.1, ry + rh * 0.7);
      ctx.closePath();
      ctx.fill();
    }

    // Lush malachite foliage stippling across elephant back & crown
    for (let i = 0; i < 420; i++) {
      const fx = width * (0.14 + rand() * 0.68);
      const fy = height * (0.24 + rand() * 0.42);
      const fr = 6 + rand() * 18;
      ctx.fillStyle =
        rand() > 0.35
          ? `rgba(42, 102, 82, ${0.22 + rand() * 0.28})`
          : `rgba(116, 152, 92, ${0.18 + rand() * 0.22})`;
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Warm crimson-ochre highlight on Puxian Pagoda (普贤塔) at summit (0.453, 0.74..0.855)
    const pagGrad = ctx.createLinearGradient(width * 0.43, height * 0.14, width * 0.48, height * 0.27);
    pagGrad.addColorStop(0, '#c97848');
    pagGrad.addColorStop(0.55, '#9d4a34');
    pagGrad.addColorStop(1, '#5d3a2c');
    ctx.fillStyle = pagGrad;
    ctx.fillRect(width * 0.42, height * 0.12, width * 0.065, height * 0.155);

    // Subtle sunlit rim glow on the elephant trunk & cave arch
    const rimGrad = ctx.createRadialGradient(caveCx, waterY - 25, 110, caveCx, waterY - 25, 290);
    rimGrad.addColorStop(0, 'rgba(244, 212, 146, 0.28)');
    rimGrad.addColorStop(1, 'rgba(244, 212, 146, 0)');
    ctx.fillStyle = rimGrad;
    ctx.fillRect(0, 0, width, waterY);
    ctx.restore();

    // 4. Emerald Li River + Mirror Reflection of Elephant Trunk Hill & Full Moon Cave!
    const riverGrad = ctx.createLinearGradient(0, waterY, 0, height);
    riverGrad.addColorStop(0, '#5d8a7e');
    riverGrad.addColorStop(0.35, '#3b6d66');
    riverGrad.addColorStop(0.75, '#254c4a');
    riverGrad.addColorStop(1, '#193436');
    ctx.fillStyle = riverGrad;
    ctx.fillRect(0, waterY, width, height - waterY);

    // Draw soft inverted reflection of the hill in the Li River
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, waterY, width, height - waterY);
    ctx.clip();
    ctx.translate(0, waterY * 2);
    ctx.scale(1, -0.82);
    ctx.globalAlpha = 0.42;
    ctx.drawImage(canvas, 0, 0, width, waterY, 0, 0, width, waterY);
    ctx.restore();

    // Luminous Moon-in-Water circular glow completing the semicircular Water Moon Cave!
    const moonR = width * 0.102;
    const moonGrad = ctx.createRadialGradient(caveCx, waterY + 12, 8, caveCx, waterY + 24, moonR * 1.15);
    moonGrad.addColorStop(0, 'rgba(255, 245, 212, 0.78)');
    moonGrad.addColorStop(0.5, 'rgba(240, 212, 150, 0.34)');
    moonGrad.addColorStop(1, 'rgba(240, 212, 150, 0)');
    ctx.fillStyle = moonGrad;
    ctx.fillRect(caveCx - moonR * 1.3, waterY, moonR * 2.6, moonR * 1.4);

    // Delicate horizontal water ripples
    for (let i = 0; i < 95; i++) {
      const ry = waterY + 4 + rand() * (height - waterY - 8);
      const rx = rand() * width;
      const rw = 35 + rand() * 140;
      ctx.fillStyle =
        rand() > 0.5
          ? `rgba(245, 232, 198, ${0.07 + rand() * 0.12})`
          : `rgba(18, 42, 44, ${0.12 + rand() * 0.15})`;
      ctx.fillRect(rx, ry, rw, 1.5 + rand() * 1.8);
    }

    drawInkBirds(ctx, [
      { x: width * 0.24, y: height * 0.22, s: 13 },
      { x: width * 0.28, y: height * 0.19, s: 10 },
      { x: width * 0.31, y: height * 0.24, s: 8 },
      { x: width * 0.76, y: height * 0.17, s: 11 },
      { x: width * 0.80, y: height * 0.20, s: 9 },
    ]);
  } else if (level.id === 2) {
    // =========================================================================
    // LEVEL 2: 《渔舟唱晚》 漓江 · 兴坪佳境 (20-RMB Golden Hour Sunset)
    // =========================================================================
    const waterY = height * (1 - 0.33); // Matches shoreline y=0.33

    // 1. Twilight amber-gold to celadon-indigo sunset sky
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#3a5865');
    sky.addColorStop(0.32, '#7d8e87');
    sky.addColorStop(0.68, '#dfa874');
    sky.addColorStop(0.90, '#f3c681');
    sky.addColorStop(1, '#fae0a8');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, waterY + 6);

    // Low setting sun glowing in the central Xingping karst valley saddle
    const sunX = width * 0.475;
    const sunY = waterY - height * 0.16;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, 14, sunX, sunY, 360);
    sunHalo.addColorStop(0, 'rgba(255, 250, 224, 0.96)');
    sunHalo.addColorStop(0.2, 'rgba(255, 212, 132, 0.65)');
    sunHalo.addColorStop(0.55, 'rgba(234, 148, 86, 0.22)');
    sunHalo.addColorStop(1, 'rgba(234, 148, 86, 0)');
    ctx.fillStyle = sunHalo;
    ctx.fillRect(0, 0, width, waterY);

    // Glowing solar disc
    ctx.fillStyle = 'rgba(255, 246, 214, 0.85)';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
    ctx.fill();

    // Distant hazy blue-violet peaks behind the main silhouette
    ctx.fillStyle = 'rgba(84, 102, 108, 0.42)';
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    ctx.lineTo(width * 0.16, waterY - height * 0.30);
    ctx.lineTo(width * 0.38, waterY - height * 0.22);
    ctx.lineTo(width * 0.48, waterY - height * 0.29);
    ctx.lineTo(width * 0.60, waterY - height * 0.24);
    ctx.lineTo(width * 0.86, waterY - height * 0.34);
    ctx.lineTo(width, waterY - height * 0.18);
    ctx.lineTo(width, waterY);
    ctx.closePath();
    ctx.fill();

    // 2. Exact Silhouette-Aligned Xingping Karst Peaks
    const isFishermanPiece = (id: string) =>
      id === 'l2_raft' || id === 'l2_fisherman' || id === 'l2_cormorant_lantern';
    const peakPieces = level.pieces.filter((p) => !isFishermanPiece(p.id));
    ctx.save();
    ctx.beginPath();
    for (const piece of peakPieces) {
      const [x0, y0] = uvToPx(piece.points[0], width, height);
      ctx.moveTo(x0, y0);
      for (let i = 1; i < piece.points.length; i++) {
        const [x, y] = uvToPx(piece.points[i], width, height);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.clip();

    const peakGrad = ctx.createLinearGradient(0, height * 0.16, 0, waterY);
    peakGrad.addColorStop(0, '#224449');
    peakGrad.addColorStop(0.5, '#2b5552');
    peakGrad.addColorStop(0.85, '#3b5c50');
    peakGrad.addColorStop(1, '#1d3234');
    ctx.fillStyle = peakGrad;
    ctx.fillRect(0, 0, width, waterY + 25);

    // Warm sunset rim-light bathing the valley-facing slopes of the karst spires
    const rimSun = ctx.createRadialGradient(sunX, sunY + 30, 40, sunX, sunY + 30, width * 0.52);
    rimSun.addColorStop(0, 'rgba(248, 194, 114, 0.42)');
    rimSun.addColorStop(0.5, 'rgba(182, 138, 86, 0.16)');
    rimSun.addColorStop(1, 'rgba(30, 52, 56, 0.12)');
    ctx.fillStyle = rimSun;
    ctx.fillRect(0, 0, width, waterY + 20);

    // Rich vertical karst cliff shading & bamboo foliage texture
    for (let i = 0; i < 300; i++) {
      const px = rand() * width;
      const py = height * (0.20 + rand() * 0.48);
      ctx.fillStyle =
        rand() > 0.5
          ? `rgba(24, 52, 54, ${0.18 + rand() * 0.2})`
          : `rgba(110, 138, 102, ${0.14 + rand() * 0.18})`;
      ctx.beginPath();
      ctx.ellipse(px, py, 8 + rand() * 18, 14 + rand() * 34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Soft golden valley mist hugging the river shoreline
    drawMistRibbon(ctx, width, waterY - 12, 72, 0.32, 202);

    // 3. Flowing Golden-Emerald Li River & Mountain Reflections
    const riverGrad = ctx.createLinearGradient(0, waterY, 0, height);
    riverGrad.addColorStop(0, '#c8a878');
    riverGrad.addColorStop(0.22, '#6d8378');
    riverGrad.addColorStop(0.62, '#2d4f52');
    riverGrad.addColorStop(1, '#192f34');
    ctx.fillStyle = riverGrad;
    ctx.fillRect(0, waterY, width, height - waterY);

    // Reflected karst mountain silhouettes in the water
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, waterY, width, height - waterY);
    ctx.clip();
    ctx.translate(0, waterY * 2);
    ctx.scale(1, -0.78);
    ctx.globalAlpha = 0.46;
    ctx.drawImage(canvas, 0, 0, width, waterY, 0, 0, width, waterY);
    ctx.restore();

    // Shimmering sunset water trail
    for (let i = 0; i < 120; i++) {
      const ry = waterY + 6 + rand() * (height - waterY - 14);
      const distFromSun = Math.abs((rand() * width - sunX) / width);
      const rx = sunX + (rand() - 0.5) * width * (0.35 + (ry - waterY) / height);
      const rw = 28 + rand() * 110;
      ctx.fillStyle =
        distFromSun < 0.28 && rand() > 0.35
          ? `rgba(255, 224, 152, ${0.12 + rand() * 0.22})`
          : `rgba(24, 46, 52, ${0.12 + rand() * 0.14})`;
      ctx.fillRect(rx, ry, rw, 1.6 + rand() * 2.0);
    }

    // 4. Foreground Fisherman, Bamboo Raft, Cormorant & Glowing Lantern (渔火)
    const fishermanPieces = [
      ...level.pieces.filter((p) => isFishermanPiece(p.id)),
      ...(level.layer2Pieces ?? []),
    ];
    ctx.save();
    for (const piece of fishermanPieces) {
      tracePiecePath(ctx, piece, width, height);
      ctx.fillStyle = '#1b2224';
      ctx.fill();
    }
    // Warm sunlit bamboo highlight on conical hat & raft rim
    ctx.strokeStyle = 'rgba(240, 190, 114, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(width * 0.528, height * (1 - 0.270));
    ctx.lineTo(width * 0.568, height * (1 - 0.308));
    ctx.lineTo(width * 0.608, height * (1 - 0.270));
    ctx.stroke();

    // Glowing Vermilion-Gold Fishing Lantern (渔火) at (0.745, 0.242)
    const lx = width * 0.745;
    const ly = height * (1 - 0.242);
    const lanternHalo = ctx.createRadialGradient(lx, ly, 4, lx, ly, 92);
    lanternHalo.addColorStop(0, 'rgba(255, 232, 162, 0.98)');
    lanternHalo.addColorStop(0.22, 'rgba(242, 126, 56, 0.72)');
    lanternHalo.addColorStop(0.55, 'rgba(218, 76, 38, 0.22)');
    lanternHalo.addColorStop(1, 'rgba(218, 76, 38, 0)');
    ctx.fillStyle = lanternHalo;
    ctx.beginPath();
    ctx.arc(lx, ly, 92, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffdf9e';
    ctx.beginPath();
    ctx.ellipse(lx, ly, 8, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shimmering lantern fire reflection on the dark jade water right below
    for (let i = 0; i < 16; i++) {
      const fy = height * (1 - 0.185) + i * 9;
      const fw = Math.max(8, 44 - i * 2.1);
      ctx.fillStyle = `rgba(255, 168, 86, ${0.42 - i * 0.024})`;
      ctx.fillRect(lx - fw * 0.5 + Math.sin(i * 1.4) * 5, fy, fw, 2.6);
    }
    ctx.restore();

    drawInkBirds(ctx, [
      { x: width * 0.36, y: height * 0.20, s: 12 },
      { x: width * 0.40, y: height * 0.17, s: 9 },
      { x: width * 0.43, y: height * 0.22, s: 10 },
      { x: width * 0.55, y: height * 0.18, s: 8 },
    ]);
  } else if (level.id === 3) {
    // =========================================================================
    // LEVEL 3: 《画山神骏》 漓江 · 九马画山 (Monumental Fresco Cliff & Galloping Steeds)
    // =========================================================================
    const waterY = height * (1 - 0.22);

    // 1. High-altitude misty morning sky over the sheer canyon
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#b5c7c4');
    sky.addColorStop(0.45, '#dde3da');
    sky.addColorStop(0.82, '#ede6d6');
    sky.addColorStop(1, '#f2e8d4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, waterY + 6);

    // Subtle morning radiance behind the central rearing stallion crest
    const glow = ctx.createRadialGradient(width * 0.52, height * 0.28, 30, width * 0.52, height * 0.30, 480);
    glow.addColorStop(0, 'rgba(255, 250, 234, 0.85)');
    glow.addColorStop(0.5, 'rgba(235, 224, 198, 0.28)');
    glow.addColorStop(1, 'rgba(235, 224, 198, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, waterY);

    // 2. Exact Silhouette-Aligned Nine Horses Fresco Cliff (14 pieces)
    ctx.save();
    ctx.beginPath();
    for (const piece of level.pieces) {
      const [x0, y0] = uvToPx(piece.points[0], width, height);
      ctx.moveTo(x0, y0);
      for (let i = 1; i < piece.points.length; i++) {
        const [x, y] = uvToPx(piece.points[i], width, height);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.clip();

    // Base mineral slate & warm travertine fresco limestone cliff
    const cliffGrad = ctx.createLinearGradient(0, height * 0.14, 0, waterY);
    cliffGrad.addColorStop(0, '#364b4b');
    cliffGrad.addColorStop(0.35, '#4b5a52');
    cliffGrad.addColorStop(0.68, '#6e6552');
    cliffGrad.addColorStop(1, '#263738');
    ctx.fillStyle = cliffGrad;
    ctx.fillRect(0, 0, width, waterY + 20);

    // Five-color mineral striations (五色斑驳: ochre, mineral teal, chalk limestone, ink charcoal)
    const frescoPalette = [
      'rgba(218, 198, 162, 0.32)',
      'rgba(166, 128, 86, 0.28)',
      'rgba(52, 92, 84, 0.34)',
      'rgba(32, 46, 52, 0.36)',
      'rgba(114, 134, 118, 0.26)',
    ];
    for (let i = 0; i < 140; i++) {
      const sx = width * (0.08 + rand() * 0.86);
      const sy = height * (0.14 + rand() * 0.62);
      const sw = 24 + rand() * 88;
      const sh = 65 + rand() * 190;
      ctx.fillStyle = frescoPalette[Math.floor(rand() * frescoPalette.length)];
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + sw * 0.65, sy - 16);
      ctx.lineTo(sx + sw, sy + sh);
      ctx.lineTo(sx + sw * 0.2, sy + sh * 0.9);
      ctx.closePath();
      ctx.fill();
    }

    // Painterly ink-and-chalk brushwork highlighting the galloping steeds sculpted into the rock!
    const drawRockSteedHighlight = (cx: number, cy: number, scale: number, flip = 1) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(flip * scale, scale);
      ctx.strokeStyle = 'rgba(246, 236, 214, 0.44)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      // Expressive flowing mane & arched stallion neck brush stroke
      ctx.moveTo(-45, 30);
      ctx.quadraticCurveTo(-18, -32, 16, -42);
      ctx.quadraticCurveTo(42, -46, 56, -24);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(24, 34, 38, 0.52)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-36, 42);
      ctx.quadraticCurveTo(0, -10, 44, -14);
      ctx.stroke();
      ctx.restore();
    };

    // Highlight the three crest horses + subtle mid-cliff fresco horses
    drawRockSteedHighlight(width * 0.51, height * 0.29, 1.35, 1);
    drawRockSteedHighlight(width * 0.26, height * 0.36, 1.05, -1);
    drawRockSteedHighlight(width * 0.72, height * 0.34, 1.08, 1);
    drawRockSteedHighlight(width * 0.42, height * 0.50, 0.92, 1);
    drawRockSteedHighlight(width * 0.62, height * 0.52, 0.88, -1);

    // Mossy green karst pines clinging to upper crags
    for (let i = 0; i < 260; i++) {
      const fx = width * (0.11 + rand() * 0.80);
      const fy = height * (0.20 + rand() * 0.52);
      ctx.fillStyle = `rgba(34, 78, 64, ${0.16 + rand() * 0.22})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 5 + rand() * 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3. Swirling mountain clouds (云海) across the lower precipice
    drawMistRibbon(ctx, width, waterY - 46, 96, 0.42, 303);

    // 4. Deep emerald-jade Li River & crisp cliff reflection
    const riverGrad = ctx.createLinearGradient(0, waterY, 0, height);
    riverGrad.addColorStop(0, '#5a7e78');
    riverGrad.addColorStop(0.45, '#2e5554');
    riverGrad.addColorStop(1, '#182e32');
    ctx.fillStyle = riverGrad;
    ctx.fillRect(0, waterY, width, height - waterY);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, waterY, width, height - waterY);
    ctx.clip();
    ctx.translate(0, waterY * 2);
    ctx.scale(1, -0.75);
    ctx.globalAlpha = 0.45;
    ctx.drawImage(canvas, 0, 0, width, waterY, 0, 0, width, waterY);
    ctx.restore();

    for (let i = 0; i < 85; i++) {
      const ry = waterY + 5 + rand() * (height - waterY - 10);
      const rx = rand() * width;
      const rw = 36 + rand() * 130;
      ctx.fillStyle =
        rand() > 0.5
          ? `rgba(240, 236, 224, ${0.08 + rand() * 0.12})`
          : `rgba(18, 36, 40, ${0.14 + rand() * 0.14})`;
      ctx.fillRect(rx, ry, rw, 1.5 + rand() * 1.8);
    }

    drawInkBirds(ctx, [
      { x: width * 0.16, y: height * 0.20, s: 12 },
      { x: width * 0.20, y: height * 0.17, s: 9 },
      { x: width * 0.80, y: height * 0.19, s: 11 },
      { x: width * 0.84, y: height * 0.22, s: 8 },
    ]);
  } else {
    renderExtendedGuilinLevel(ctx, canvas, level, width, height);
  }

  // Subtle Xuan paper warm overlay across all 3 paintings for cohesive art-scroll print texture
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(247, 242, 230, 0.22)';
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // Traditional crimson seal in the upper-right margin of the painting
  drawSealStamp(ctx, width - 86, 42, 42, '桂林');

  return canvas;
}

/** Draw an image or canvas into a target box using object-fit: cover semantics (zero stretching) */
function drawImageCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement | HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return;

  const srcAspect = sw / sh;
  const dstAspect = dw / dh;
  let sx = 0;
  let sy = 0;
  let sWidth = sw;
  let sHeight = sh;

  if (srcAspect > dstAspect) {
    sWidth = sh * dstAspect;
    sx = (sw - sWidth) * 0.5;
  } else {
    sHeight = sw / dstAspect;
    sy = (sh - sHeight) * 0.5;
  }
  ctx.drawImage(source, sx, sy, sWidth, sHeight, dx, dy, dw, dh);
}

/**
 * Center-crops any image or canvas to exact target dimensions (default 16:10 = 1600x1000)
 * so the 3D Xuan-paper scroll texture matches the Postcard UI and silhouette UV coordinates pixel-for-pixel.
 */
export function createCroppedCoverCanvas(
  source: HTMLCanvasElement | HTMLImageElement,
  width = 1600,
  height = 1000
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  drawImageCover(ctx, source, 0, 0, width, height);
  return canvas;
}

/**
 * Transforms any real Guilin landmark photograph (or custom uploaded photo) into a
 * full-bleed dark moody Chinese sumi-ink wash painting (暗调水墨山水画背景) matching
 * the brooding charcoal-celadon ink atmosphere of the stage reference.
 *
 * Uses soft multi-scale ink diffusion, sumi-ink tonal S-curve remapping, subtle
 * ink-contour edge washes, painterly corner ink clouds, and quiet moonlit mist so
 * the 3D interlocking jigsaw pieces float with dramatic clarity over the painting.
 */
export function createInkWashBackdropCanvas(
  source: HTMLCanvasElement | HTMLImageElement,
  seedId = 1,
  width = 1024,
  height = 640
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const octx = out.getContext('2d')!;

  // Work at half-res (512x320) for fast organic ink-wash pixel stylization (<12ms)
  const w = Math.max(256, Math.round(width * 0.5));
  const h = Math.max(160, Math.round(height * 0.5));

  // Step 1: Soft painterly ink-diffusion pass via multi-stage smooth downscale/upscale
  const tiny = document.createElement('canvas');
  tiny.width = Math.round(w * 0.36);
  tiny.height = Math.round(h * 0.36);
  const tctx = tiny.getContext('2d')!;
  tctx.imageSmoothingEnabled = true;
  tctx.imageSmoothingQuality = 'high';
  drawImageCover(tctx, source, 0, 0, tiny.width, tiny.height);

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const wctx = work.getContext('2d')!;
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = 'high';
  // Blend 55% soft diffused wash + 45% sharper mid-scale detail for authentic wet-on-wet ink feel
  wctx.drawImage(tiny, 0, 0, w, h);
  wctx.globalAlpha = 0.42;
  drawImageCover(wctx, source, 0, 0, w, h);
  wctx.globalAlpha = 1.0;

  // Step 2: Sumi-ink tonal remapping + subtle ink-brush edge accent
  const rand = mulberry32(8201 + seedId * 317);
  try {
    const imgData = wctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const lum = new Float32Array(w * h);

    // Compute normalized luminance with gentle local contrast
    let minL = 1;
    let maxL = 0;
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      const l = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
      lum[i] = l;
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
    }
    const rangeL = Math.max(0.22, maxL - minL);

    // 4-stop dark sumi-ink celadon palette matching the reference atmosphere
    // 0.0 -> deep velvety sumi ink, 0.45 -> mountain slate ink, 0.80 -> misty teal-grey, 1.0 -> pale moonlit mist
    for (let y = 0; y < h; y++) {
      const ny = y / h;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const lNorm = Math.max(0, Math.min(1, (lum[i] - minL) / rangeL));

        // Subtle Sobel-like gradient magnitude for delicate wet-ink mountain ridge stroke accents
        const xL = x > 0 ? x - 1 : x;
        const xR = x < w - 1 ? x + 1 : x;
        const yU = y > 0 ? y - 1 : y;
        const yD = y < h - 1 ? y + 1 : y;
        const gx = lum[y * w + xR] - lum[y * w + xL];
        const gy = lum[yD * w + x] - lum[yU * w + x];
        const edge = Math.min(1, Math.hypot(gx, gy) * 3.8);

        // Smooth S-curve compressing highlights into serene misty grey-teal & deepening ink shadows
        let t = lNorm * lNorm * (3 - 2 * lNorm);
        // Darken edges slightly like sumi ink pooling along damp brush boundaries
        t = Math.max(0, t - edge * 0.14);
        // Soften bright upper sky slightly so top HUD stays effortless to read
        const topSkyDamp = ny < 0.25 ? 0.72 + (ny / 0.25) * 0.28 : 1.0;
        t *= topSkyDamp;

        // Paper & mineral ink granulation
        const grain = (rand() - 0.5) * 0.03;
        const g = Math.max(0, Math.min(1, t + grain));

        // Interpolate dark ink-wash RGB stops
        let r: number;
        let gr: number;
        let b: number;
        if (g < 0.45) {
          const k = g / 0.45;
          r = 9 + k * (24 - 9);
          gr = 14 + k * (36 - 14);
          b = 17 + k * (40 - 17);
        } else if (g < 0.82) {
          const k = (g - 0.45) / 0.37;
          r = 24 + k * (56 - 24);
          gr = 36 + k * (73 - 36);
          b = 40 + k * (77 - 40);
        } else {
          const k = (g - 0.82) / 0.18;
          r = 56 + k * (86 - 56);
          gr = 73 + k * (106 - 73);
          b = 77 + k * (110 - 77);
        }

        const idx = i * 4;
        data[idx] = Math.round(r);
        data[idx + 1] = Math.round(gr);
        data[idx + 2] = Math.round(b);
        data[idx + 3] = 255;
      }
    }
    wctx.putImageData(imgData, 0, 0);
  } catch {
    // Fallback if external image taints canvas
    wctx.fillStyle = '#141e22';
    wctx.fillRect(0, 0, w, h);
  }

  // Step 3: Upscale stylized ink wash onto full output canvas & layer painterly sumi-ink clouds + mist
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(work, 0, 0, width, height);

  // Subtle central moonlit mist glow so floating 3D jigsaw pieces stand out with gallery contrast
  const centerMist = octx.createRadialGradient(
    width * 0.5,
    height * 0.47,
    width * 0.05,
    width * 0.5,
    height * 0.48,
    width * 0.48
  );
  centerMist.addColorStop(0, 'rgba(68, 92, 96, 0.24)');
  centerMist.addColorStop(0.55, 'rgba(34, 48, 52, 0.08)');
  centerMist.addColorStop(1, 'rgba(8, 12, 15, 0)');
  octx.fillStyle = centerMist;
  octx.fillRect(0, 0, width, height);

  // Painterly dark sumi-ink cloud blots framing the outer corners & top edge (matching reference aesthetic)
  for (let i = 0; i < 24; i++) {
    const corner = i % 4;
    let cx = 0;
    let cy = 0;
    if (corner === 0) {
      cx = rand() * width * 0.28;
      cy = rand() * height * 0.32;
    } else if (corner === 1) {
      cx = width * (0.72 + rand() * 0.28);
      cy = rand() * height * 0.34;
    } else if (corner === 2) {
      cx = rand() * width * 0.18;
      cy = height * (0.35 + rand() * 0.65);
    } else {
      cx = width * (0.82 + rand() * 0.18);
      cy = height * (0.35 + rand() * 0.65);
    }
    const rad = 110 + rand() * 190;
    const g = octx.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
    g.addColorStop(0, `rgba(6, 10, 13, ${0.26 + rand() * 0.22})`);
    g.addColorStop(0.65, `rgba(9, 14, 17, ${0.12 + rand() * 0.12})`);
    g.addColorStop(1, 'rgba(9, 14, 17, 0)');
    octx.fillStyle = g;
    octx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }

  // Soft outer framing vignette keeping center bright and edges deeply atmospheric
  const vig = octx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    width * 0.24,
    width * 0.5,
    height * 0.5,
    width * 0.72
  );
  vig.addColorStop(0, 'rgba(8, 12, 15, 0)');
  vig.addColorStop(0.68, 'rgba(8, 12, 15, 0.28)');
  vig.addColorStop(1, 'rgba(5, 8, 10, 0.74)');
  octx.fillStyle = vig;
  octx.fillRect(0, 0, width, height);

  // Subtle silvery river mist & quiet horizontal ripple glints across the lower third
  const waterTop = height * 0.70;
  const mistBand = octx.createLinearGradient(0, waterTop - 44, 0, waterTop + 44);
  mistBand.addColorStop(0, 'rgba(72, 94, 98, 0)');
  mistBand.addColorStop(0.5, 'rgba(82, 104, 108, 0.18)');
  mistBand.addColorStop(1, 'rgba(72, 94, 98, 0)');
  octx.fillStyle = mistBand;
  octx.fillRect(0, waterTop - 44, width, 88);

  for (let i = 0; i < 65; i++) {
    const ry = waterTop + 6 + rand() * (height - waterTop - 16);
    const distCenter = (rand() - 0.5) * width * 0.78;
    const rx = width * 0.5 + distCenter;
    const rw = 26 + rand() * 115;
    const alpha = (0.04 + rand() * 0.08) * (1 - Math.abs(distCenter) / (width * 0.52));
    if (alpha > 0.01) {
      octx.fillStyle = `rgba(176, 198, 200, ${alpha})`;
      octx.fillRect(rx - rw * 0.5, ry, rw, 1.2 + rand() * 1.4);
    }
  }

  return out;
}

/** Smoothstep helper for clean tonal & contour transitions */
function smoothstepRange(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Convert RGB [0..1] to HSL [0..1] */
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

/** Convert HSL [0..1] to RGB [0..1] */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s <= 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [hue2rgb(h + 1 / 3), hue2rgb(h), hue2rgb(h - 1 / 3)];
}

/**
 * O(1)-per-pixel Integral-Image (Summed Area Table) 4-Quadrant Kuwahara Filter.
 * Flattens photographic micro-noise (foliage speckles, ripples, stone grain) into
 * clean hand-painted picture-book gouache planes while keeping EVERY landmark contour,
 * pagoda eave, mountain arch, boat, and roofline razor-sharp and 100% photo-faithful.
 */
function runKuwaharaPass(
  src: Float32Array,
  dst: Float32Array,
  w: number,
  h: number,
  radius: number
): void {
  const sW = w + 1;
  const satSize = sW * (h + 1);
  const satR = new Float64Array(satSize);
  const satG = new Float64Array(satSize);
  const satB = new Float64Array(satSize);
  const satL = new Float64Array(satSize);
  const satL2 = new Float64Array(satSize);

  for (let y = 0; y < h; y++) {
    let rowR = 0;
    let rowG = 0;
    let rowB = 0;
    let rowL = 0;
    let rowL2 = 0;
    const prevRow = y * sW;
    const currRow = (y + 1) * sW;
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3;
      const r = src[idx];
      const g = src[idx + 1];
      const b = src[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      rowR += r;
      rowG += g;
      rowB += b;
      rowL += lum;
      rowL2 += lum * lum;
      const col = x + 1;
      satR[currRow + col] = satR[prevRow + col] + rowR;
      satG[currRow + col] = satG[prevRow + col] + rowG;
      satB[currRow + col] = satB[prevRow + col] + rowB;
      satL[currRow + col] = satL[prevRow + col] + rowL;
      satL2[currRow + col] = satL2[prevRow + col] + rowL2;
    }
  }

  const evalQuad = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    out: [number, number, number, number]
  ) => {
    const cnt = Math.max(1, (x1 - x0) * (y1 - y0));
    const a = y0 * sW + x0;
    const b = y0 * sW + x1;
    const c = y1 * sW + x0;
    const d = y1 * sW + x1;
    const sumR = satR[d] - satR[b] - satR[c] + satR[a];
    const sumG = satG[d] - satG[b] - satG[c] + satG[a];
    const sumB = satB[d] - satB[b] - satB[c] + satB[a];
    const sumL = satL[d] - satL[b] - satL[c] + satL[a];
    const sumL2 = satL2[d] - satL2[b] - satL2[c] + satL2[a];
    const meanL = sumL / cnt;
    const variance = Math.max(0, sumL2 / cnt - meanL * meanL);
    out[0] = variance;
    out[1] = sumR / cnt;
    out[2] = sumG / cnt;
    out[3] = sumB / cnt;
  };

  const q: [number, number, number, number] = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    const yMin = Math.max(0, y - radius);
    const yMax = Math.min(h, y + radius + 1);
    const yMid1 = y + 1;
    for (let x = 0; x < w; x++) {
      const xMin = Math.max(0, x - radius);
      const xMax = Math.min(w, x + radius + 1);
      const xMid1 = x + 1;

      let bestVar = 1e9;
      let bestR = 0;
      let bestG = 0;
      let bestB = 0;

      // 4 overlapping quadrants around (x, y)
      evalQuad(xMin, yMin, xMid1, yMid1, q);
      if (q[0] < bestVar) {
        bestVar = q[0];
        bestR = q[1];
        bestG = q[2];
        bestB = q[3];
      }
      evalQuad(x, yMin, xMax, yMid1, q);
      if (q[0] < bestVar) {
        bestVar = q[0];
        bestR = q[1];
        bestG = q[2];
        bestB = q[3];
      }
      evalQuad(xMin, y, xMid1, yMax, q);
      if (q[0] < bestVar) {
        bestVar = q[0];
        bestR = q[1];
        bestG = q[2];
        bestB = q[3];
      }
      evalQuad(x, y, xMax, yMax, q);
      if (q[0] < bestVar) {
        bestVar = q[0];
        bestR = q[1];
        bestG = q[2];
        bestB = q[3];
      }

      const idx = (y * w + x) * 3;
      dst[idx] = bestR;
      dst[idx + 1] = bestG;
      dst[idx + 2] = bestB;
    }
  }
}

/**
 * Transforms ANY real Guilin landmark photograph (or user-uploaded photo) into a
 * charming, photo-faithful hand-drawn storybook watercolor & sepia ink-line illustration
 * ("绘本手绘 · 丹青简画").
 *
 * Preserves 100% of the real photo's landmarks, architectural geometry, mountain contours,
 * trees, boats, and clouds pixel-for-pixel while rendering them in flat hand-painted
 * gouache washes, warm picture-book hues, expressive fountain-pen line art, and textured
 * watercolor cotton paper.
 */
export function createStorybookIllustrationCanvas(
  source: HTMLCanvasElement | HTMLImageElement,
  seedId = 1,
  width = 1280,
  height = 800
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const octx = out.getContext('2d')!;

  const w = 512;
  const h = Math.max(160, Math.round((w * height) / Math.max(1, width)));
  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const wctx = work.getContext('2d')!;
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = 'high';
  drawImageCover(wctx, source, 0, 0, w, h);

  const rand = mulberry32(5413 + seedId * 719);

  try {
    const imgData = wctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const pxCount = w * h;

    const bufA = new Float32Array(pxCount * 3);
    const bufB = new Float32Array(pxCount * 3);
    for (let i = 0; i < pxCount; i++) {
      const i4 = i * 4;
      const i3 = i * 3;
      bufA[i3] = data[i4] / 255;
      bufA[i3 + 1] = data[i4 + 1] / 255;
      bufA[i3 + 2] = data[i4 + 2] / 255;
    }

    // 1. Two-pass O(1) Kuwahara painterly abstraction -> crisp picture-book gouache planes
    runKuwaharaPass(bufA, bufB, w, h, 4);
    runKuwaharaPass(bufB, bufA, w, h, 2);

    // 2. Compute structural Sobel contour map directly on the Kuwahara-cleaned gouache image
    //    (traces real roofs, arches, peaks, trees & boats without noisy photo leaf clutter!)
    const edgeBuf = new Float32Array(pxCount);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        let maxGrad = 0;
        for (let c = 0; c < 3; c++) {
          const tl = bufA[((y - 1) * w + (x - 1)) * 3 + c];
          const tc = bufA[((y - 1) * w + x) * 3 + c];
          const tr = bufA[((y - 1) * w + (x + 1)) * 3 + c];
          const ml = bufA[(y * w + (x - 1)) * 3 + c];
          const mr = bufA[(y * w + (x + 1)) * 3 + c];
          const bl = bufA[((y + 1) * w + (x - 1)) * 3 + c];
          const bc = bufA[((y + 1) * w + x) * 3 + c];
          const br = bufA[((y + 1) * w + (x + 1)) * 3 + c];

          const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
          const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
          const mag = Math.hypot(gx, gy) * 0.28;
          if (mag > maxGrad) maxGrad = mag;
        }
        edgeBuf[idx] = maxGrad;
      }
    }

    // 3. Storybook picture-book color grading + soft gouache stepping + hand-inked sepia lines
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const i3 = i * 3;
        const [hue, sat, lum] = rgbToHsl(bufA[i3], bufA[i3 + 1], bufA[i3 + 2]);

        // Lift harsh photographic darks into soft storybook teal-slate & warm pastel mids
        let nextL = 0.11 + Math.pow(lum, 0.88) * 0.86;
        // Soft painterly gouache quantization (smoothly blends 8 tonal wash levels)
        const steppedL = Math.round(nextL * 8.0) / 8.0;
        nextL = nextL * 0.56 + steppedL * 0.44;
        nextL = Math.max(0.09, Math.min(0.96, nextL));

        // Cheerful storybook watercolor saturation (keeps overcast skies & clouds natural)
        const nextS = sat < 0.05 ? sat * 1.15 : Math.min(0.80, sat * 1.32 + 0.055);
        let [r, g, b] = hslToRgb(hue, nextS, nextL);

        // Warm cream watercolor paper wash tint + gentle ink-indigo shadow harmony
        r = Math.min(1, r * 1.035 + 0.014);
        g = Math.min(1, g * 1.015 + 0.010);
        b = Math.min(1, b * 0.955 + 0.008);

        // Subtle organic paper-tooth grain
        const tooth = (rand() - 0.5) * 0.026;
        r = Math.max(0, Math.min(1, r + tooth));
        g = Math.max(0, Math.min(1, g + tooth));
        b = Math.max(0, Math.min(1, b + tooth));

        // Expressive hand-drawn sepia/charcoal fineliner outline along real landmark contours
        const penWobble = 0.82 + 0.18 * Math.sin(x * 0.55 + y * 0.37);
        const inkStrength = smoothstepRange(0.085, 0.28, edgeBuf[i]) * 0.78 * penWobble;
        const inkR = 0.155;
        const inkG = 0.145;
        const inkB = 0.135;

        const outR = r * (1 - inkStrength) + inkR * inkStrength;
        const outG = g * (1 - inkStrength) + inkG * inkStrength;
        const outB = b * (1 - inkStrength) + inkB * inkStrength;

        const i4 = i * 4;
        data[i4] = Math.round(outR * 255);
        data[i4 + 1] = Math.round(outG * 255);
        data[i4 + 2] = Math.round(outB * 255);
        data[i4 + 3] = 255;
      }
    }

    wctx.putImageData(imgData, 0, 0);
  } catch {
    // Fallback if canvas tainted
  }

  // 4. Upscale smoothly onto full-resolution illustration canvas
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(work, 0, 0, width, height);

  // 5. Subtle warm cotton watercolor paper fiber overlay (multiply) so it feels genuinely hand-painted
  octx.save();
  octx.globalCompositeOperation = 'multiply';
  octx.fillStyle = 'rgba(248, 243, 232, 0.24)';
  octx.fillRect(0, 0, width, height);

  // Delicate horizontal laid watercolor-paper tooth
  octx.strokeStyle = 'rgba(154, 138, 114, 0.045)';
  octx.lineWidth = 1;
  for (let y = 0; y < height; y += 6) {
    octx.beginPath();
    octx.moveTo(0, y);
    octx.lineTo(width, y);
    octx.stroke();
  }
  octx.restore();

  // Gentle soft hand-painted book edge vignette
  const edgeVig = octx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    width * 0.34,
    width * 0.5,
    height * 0.5,
    width * 0.68
  );
  edgeVig.addColorStop(0, 'rgba(248, 243, 232, 0)');
  edgeVig.addColorStop(1, 'rgba(84, 72, 56, 0.14)');
  octx.fillStyle = edgeVig;
  octx.fillRect(0, 0, width, height);

  // Traditional miniature crimson seal stamp in upper-right corner
  drawSealStamp(octx, width - 82, 38, 40, '桂林');

  return out;
}

/**
 * Generates a downloadable museum-grade art postcard PNG (`1200×1560`)
 * showcasing BOTH the real-scene Guilin photograph AND the restored ink silhouette,
 * framed on Xuan paper with classical poetry, elapsed time, stars, crimson seal, and watermark stamp.
 */
export function generatePostcardDataUrl(options: {
  level: LevelConfig;
  artworkSource: HTMLCanvasElement | HTMLImageElement;
  silhouetteSource?: HTMLCanvasElement | HTMLImageElement | null;
  elapsedSeconds: number;
  stars: number;
}): string {
  const { level, artworkSource, silhouetteSource, elapsedSeconds, stars } = options;
  const W = 1200;
  const H = 1560;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // 1. Xuan paper postcard background
  const paper = createXuanPaperCanvas(W, H);
  ctx.drawImage(paper, 0, 0);

  // Outer fine gallery hairline frame
  ctx.strokeStyle = 'rgba(72, 66, 56, 0.24)';
  ctx.lineWidth = 2;
  ctx.strokeRect(44, 44, W - 88, H - 88);

  // 2. Main Real-Scene Guilin Photograph Hero Frame (16:10 center-cropped)
  const artX = 88;
  const artY = 92;
  const artW = W - 176; // 1024
  const artH = 610;

  ctx.save();
  ctx.shadowColor = 'rgba(20, 24, 24, 0.14)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(artX - 8, artY - 8, artW + 16, artH + 16);
  ctx.restore();

  drawImageCover(ctx, artworkSource, artX, artY, artW, artH);
  ctx.strokeStyle = 'rgba(54, 52, 46, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(artX, artY, artW, artH);

  // Quiet caption beneath hero illustration
  ctx.fillStyle = '#6c7571';
  ctx.font = '400 18px "Noto Sans SC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`绘本丹青 · ${level.location}`, artX, artY + artH + 34);

  // 3. Editorial Typography + Companion Restored Silhouette Plate
  const bodyTop = artY + artH + 86;

  // Companion Restored Silhouette Plate on right column (376 × 235)
  const silSource = silhouetteSource ?? createStyledSilhouetteCanvas(level, 768, 480);
  const silW = 376;
  const silH = 235;
  const silX = W - artX - silW;
  const silY = bodyTop + 12;

  ctx.save();
  ctx.shadowColor = 'rgba(20, 24, 24, 0.10)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(silX - 6, silY - 6, silW + 12, silH + 12);
  ctx.restore();

  drawImageCover(ctx, silSource, silX, silY, silW, silH);
  ctx.strokeStyle = 'rgba(54, 52, 46, 0.22)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(silX, silY, silW, silH);

  ctx.fillStyle = '#6c7571';
  ctx.font = '400 18px "Noto Sans SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('光影剪影 · 投影还原', silX + silW * 0.5, silY + silH + 30);

  // Left Editorial Column: Chapter, Title, Seal, Poem & Description
  ctx.textAlign = 'left';
  ctx.fillStyle = '#5c6b66';
  ctx.font = '500 22px "Noto Sans SC", sans-serif';
  ctx.fillText(`${level.chapter}  ·  ${level.location}`, artX, bodyTop + 26);

  // Main Title
  ctx.fillStyle = '#1b2426';
  ctx.font = '700 60px "Noto Serif SC", serif';
  ctx.fillText(level.title, artX, bodyTop + 100);

  // Crimson Seal next to Title
  drawSealStamp(ctx, artX + 278, bodyTop + 48, 52, '寻影');

  // Hairline rule under title (left column)
  ctx.strokeStyle = 'rgba(68, 76, 72, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(artX, bodyTop + 136);
  ctx.lineTo(silX - 42, bodyTop + 136);
  ctx.stroke();

  // Classical Poem (cleanly wrapped for left column if needed)
  ctx.fillStyle = '#243133';
  ctx.font = '400 30px "Noto Serif SC", serif';
  const poemMax = 18;
  if (level.poem.length > poemMax) {
    const splitIdx = level.poem.indexOf('。') > 0 && level.poem.indexOf('。') < level.poem.length - 1
      ? level.poem.indexOf('。') + 1
      : poemMax;
    ctx.fillText(level.poem.slice(0, splitIdx), artX, bodyTop + 190);
    ctx.fillText(level.poem.slice(splitIdx), artX, bodyTop + 234);
    ctx.fillStyle = '#6f7874';
    ctx.font = '400 21px "Noto Serif SC", serif';
    ctx.fillText(`—— ${level.poemAuthor}`, artX, bodyTop + 278);
  } else {
    ctx.fillText(level.poem, artX, bodyTop + 198);
    ctx.fillStyle = '#6f7874';
    ctx.font = '400 21px "Noto Serif SC", serif';
    ctx.fillText(`—— ${level.poemAuthor}`, artX, bodyTop + 244);
  }

  // Scenic description across full width beneath the twin columns
  ctx.fillStyle = '#4e5856';
  ctx.font = '300 23px "Noto Sans SC", sans-serif';
  const desc = level.description;
  const maxChars = 36;
  const descY = bodyTop + 344;
  if (desc.length > maxChars) {
    ctx.fillText(desc.slice(0, maxChars), artX, descY);
    ctx.fillText(desc.slice(maxChars), artX, descY + 38);
  } else {
    ctx.fillText(desc, artX, descY);
  }

  // 4. Footer: Stats + Geometric QR Watermark Stamp
  const footerY = H - 186;
  ctx.strokeStyle = 'rgba(68, 76, 72, 0.16)';
  ctx.beginPath();
  ctx.moveTo(artX, footerY - 34);
  ctx.lineTo(W - artX, footerY - 34);
  ctx.stroke();

  const mins = Math.floor(elapsedSeconds / 60);
  const secs = Math.floor(elapsedSeconds % 60);
  const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  ctx.fillStyle = '#5c6662';
  ctx.font = '400 20px "Noto Sans SC", sans-serif';
  ctx.fillText('寻影耗时', artX, footerY + 12);
  ctx.fillStyle = '#1e282a';
  ctx.font = '500 32px "JetBrains Mono", monospace';
  ctx.fillText(timeStr, artX, footerY + 56);

  ctx.fillStyle = '#5c6662';
  ctx.font = '400 20px "Noto Sans SC", sans-serif';
  ctx.fillText('心境评定', artX + 190, footerY + 12);

  // Clean geometric stars
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < stars ? '#b38945' : 'rgba(92, 102, 98, 0.22)';
    ctx.font = '400 32px serif';
    ctx.fillText('★', artX + 190 + i * 38, footerY + 56);
  }

  // Brand mark + stylized geometric QR / seal watermark on bottom right
  const qrSize = 86;
  const qrX = W - artX - qrSize;
  const qrY = footerY - 12;
  ctx.fillStyle = '#f9f5ec';
  ctx.fillRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
  ctx.strokeStyle = 'rgba(42, 54, 54, 0.3)';
  ctx.strokeRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);

  const qrRand = mulberry32(level.id * 4421);
  const cells = 9;
  const cellW = qrSize / cells;
  ctx.fillStyle = '#243133';
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const isCorner =
        (r < 3 && c < 3) || (r < 3 && c >= cells - 3) || (r >= cells - 3 && c < 3);
      if (isCorner) {
        const isBorder =
          r === 0 || r === 2 || r === cells - 1 || r === cells - 3 ||
          c === 0 || c === 2 || c === cells - 1 || c === cells - 3;
        const isCenter =
          (r === 1 && c === 1) || (r === 1 && c === cells - 2) || (r === cells - 2 && c === 1);
        if (isBorder || isCenter) {
          ctx.fillRect(qrX + c * cellW + 0.5, qrY + r * cellW + 0.5, cellW - 1, cellW - 1);
        }
      } else if (qrRand() > 0.45) {
        ctx.fillRect(qrX + c * cellW + 0.5, qrY + r * cellW + 0.5, cellW - 1, cellW - 1);
      }
    }
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#243133';
  ctx.font = '600 24px "Noto Serif SC", serif';
  ctx.fillText('寻影 · 桂林', qrX - 24, footerY + 26);
  ctx.fillStyle = '#6f7874';
  ctx.font = '400 18px "Cormorant Garamond", serif';
  ctx.fillText('Shadow of Guilin', qrX - 24, footerY + 54);

  return canvas.toDataURL('image/png');
}
