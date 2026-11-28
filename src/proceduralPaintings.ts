import { LevelConfig, SilhouettePieceDef } from './levels';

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

function uvToPx(uv: [number, number], w: number, h: number): [number, number] {
  return [uv[0] * w, (1 - uv[1]) * h];
}

function clipPieces(
  ctx: CanvasRenderingContext2D,
  pieces: SilhouettePieceDef[],
  w: number,
  h: number
): void {
  ctx.beginPath();
  for (const piece of pieces) {
    if (piece.points.length < 3) continue;
    const [x0, y0] = uvToPx(piece.points[0], w, h);
    ctx.moveTo(x0, y0);
    for (let i = 1; i < piece.points.length; i++) {
      const [x, y] = uvToPx(piece.points[i], w, h);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.clip();
}

function fillPieces(
  ctx: CanvasRenderingContext2D,
  pieces: SilhouettePieceDef[],
  w: number,
  h: number,
  fill: string | CanvasGradient
): void {
  ctx.fillStyle = fill;
  for (const piece of pieces) {
    if (piece.points.length < 3) continue;
    const [x0, y0] = uvToPx(piece.points[0], w, h);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (let i = 1; i < piece.points.length; i++) {
      const [x, y] = uvToPx(piece.points[i], w, h);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
}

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

function drawMistRibbon(
  ctx: CanvasRenderingContext2D,
  w: number,
  yCenter: number,
  bandHeight: number,
  alpha: number,
  seed: number,
  tint = '246, 242, 232'
): void {
  const rand = mulberry32(seed);
  ctx.save();
  for (let i = 0; i < 16; i++) {
    const cx = (i / 15) * w + (rand() - 0.5) * 140;
    const cy = yCenter + (rand() - 0.5) * bandHeight * 0.55;
    const rx = 140 + rand() * 210;
    const ry = bandHeight * (0.45 + rand() * 0.45);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
    g.addColorStop(0, `rgba(${tint}, ${alpha})`);
    g.addColorStop(0.6, `rgba(${tint}, ${alpha * 0.42})`);
    g.addColorStop(1, `rgba(${tint}, 0)`);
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

function drawWaterReflection(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  w: number,
  h: number,
  waterY: number,
  alpha = 0.45,
  scaleY = 0.82
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, waterY, w, h - waterY);
  ctx.clip();
  ctx.translate(0, waterY * 2);
  ctx.scale(1, -scaleY);
  ctx.globalAlpha = alpha;
  ctx.drawImage(canvas, 0, 0, w, waterY, 0, 0, w, waterY);
  ctx.restore();
}

function drawWaterRipples(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  waterY: number,
  rand: () => number,
  lightColor: string,
  darkColor: string,
  count = 95
): void {
  for (let i = 0; i < count; i++) {
    const ry = waterY + 5 + rand() * (h - waterY - 10);
    const rx = rand() * w;
    const rw = 32 + rand() * 140;
    ctx.fillStyle = rand() > 0.5 ? lightColor : darkColor;
    ctx.fillRect(rx, ry, rw, 1.5 + rand() * 1.9);
  }
}

function drawGlowingLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  coreW = 8,
  coreH = 12
): void {
  const g = ctx.createRadialGradient(x, y, 2, x, y, radius);
  g.addColorStop(0, 'rgba(255, 236, 178, 0.96)');
  g.addColorStop(0.24, 'rgba(244, 138, 62, 0.68)');
  g.addColorStop(0.6, 'rgba(210, 74, 38, 0.20)');
  g.addColorStop(1, 'rgba(210, 74, 38, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffe5ab';
  ctx.beginPath();
  ctx.ellipse(x, y, coreW, coreH, 0, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Renders procedural paintings for Levels 4–10 (Levels 1–3 remain in proceduralArt.ts).
 * Every painting aligns pixel-for-pixel with its level's exact silhouette polygons.
 */
export function renderExtendedGuilinLevel(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  level: LevelConfig,
  width: number,
  height: number
): void {
  const rand = mulberry32(level.id * 9137);

  if (level.id === 4) {
    // =========================================================================
    // LEVEL 4: 《日月双辉》 杉湖 · 日月双塔 (Golden & Silver Twilight Reflections)
    // =========================================================================
    const waterY = height * (1 - 0.24);

    // Deep sapphire-jade evening twilight sky with warm dusk horizon
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#132230');
    sky.addColorStop(0.42, '#223a4a');
    sky.addColorStop(0.78, '#4a6068');
    sky.addColorStop(1, '#9d876d');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, waterY + 6);

    // Luminous full moon glowing behind the silver Moon Pagoda
    const moonX = width * 0.78;
    const moonY = height * 0.22;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, 12, moonX, moonY, 240);
    moonGlow.addColorStop(0, 'rgba(248, 250, 255, 0.94)');
    moonGlow.addColorStop(0.2, 'rgba(204, 224, 244, 0.42)');
    moonGlow.addColorStop(1, 'rgba(204, 224, 244, 0)');
    ctx.fillStyle = moonGlow;
    ctx.fillRect(0, 0, width, waterY);
    ctx.fillStyle = 'rgba(250, 252, 255, 0.92)';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 28, 0, Math.PI * 2);
    ctx.fill();

    // Distant twilight Guilin hills ringing Shan Lake
    ctx.fillStyle = 'rgba(20, 36, 44, 0.65)';
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    ctx.lineTo(width * 0.14, waterY - height * 0.20);
    ctx.lineTo(width * 0.28, waterY - height * 0.12);
    ctx.lineTo(width * 0.52, waterY - height * 0.18);
    ctx.lineTo(width * 0.74, waterY - height * 0.14);
    ctx.lineTo(width * 0.90, waterY - height * 0.22);
    ctx.lineTo(width, waterY - height * 0.12);
    ctx.lineTo(width, waterY);
    ctx.closePath();
    ctx.fill();

    // Soft golden & silver halo behind the Twin Pagodas
    const sunAura = ctx.createRadialGradient(width * 0.37, height * 0.48, 20, width * 0.37, height * 0.48, 290);
    sunAura.addColorStop(0, 'rgba(248, 196, 98, 0.42)');
    sunAura.addColorStop(1, 'rgba(248, 196, 98, 0)');
    ctx.fillStyle = sunAura;
    ctx.fillRect(0, 0, width, waterY);

    const moonAura = ctx.createRadialGradient(width * 0.67, height * 0.52, 20, width * 0.67, height * 0.52, 240);
    moonAura.addColorStop(0, 'rgba(182, 218, 242, 0.36)');
    moonAura.addColorStop(1, 'rgba(182, 218, 242, 0)');
    ctx.fillStyle = moonAura;
    ctx.fillRect(0, 0, width, waterY);

    // Sun Pagoda (Left — Warm Illuminated Bronze Gold)
    const sunPieces = level.pieces.filter((p) => p.id.startsWith('l4_sun'));
    ctx.save();
    clipPieces(ctx, sunPieces, width, height);
    const goldGrad = ctx.createLinearGradient(width * 0.27, height * 0.15, width * 0.47, waterY);
    goldGrad.addColorStop(0, '#f7d88a');
    goldGrad.addColorStop(0.35, '#d59f47');
    goldGrad.addColorStop(0.75, '#9d6b27');
    goldGrad.addColorStop(1, '#5d3e18');
    ctx.fillStyle = goldGrad;
    ctx.fillRect(0, 0, width, waterY + 20);
    // Illuminated warm pagoda tier windows & golden eave rims
    for (let y = height * 0.26; y < waterY - 25; y += 54) {
      ctx.fillStyle = 'rgba(255, 242, 186, 0.68)';
      ctx.fillRect(width * 0.325, y, width * 0.09, 10);
      ctx.fillStyle = 'rgba(72, 42, 14, 0.45)';
      ctx.fillRect(width * 0.28, y + 18, width * 0.18, 7);
    }
    ctx.restore();

    // Moon Pagoda (Right — Luminous Silver-Blue Glazed Ceramic)
    const moonPieces = level.pieces.filter((p) => p.id.startsWith('l4_moon'));
    ctx.save();
    clipPieces(ctx, moonPieces, width, height);
    const silverGrad = ctx.createLinearGradient(width * 0.59, height * 0.24, width * 0.75, waterY);
    silverGrad.addColorStop(0, '#edf5fc');
    silverGrad.addColorStop(0.38, '#a6c4db');
    silverGrad.addColorStop(0.78, '#6687a4');
    silverGrad.addColorStop(1, '#39526a');
    ctx.fillStyle = silverGrad;
    ctx.fillRect(0, 0, width, waterY + 20);
    for (let y = height * 0.37; y < waterY - 22; y += 52) {
      ctx.fillStyle = 'rgba(232, 248, 255, 0.72)';
      ctx.fillRect(width * 0.635, y, width * 0.07, 9);
      ctx.fillStyle = 'rgba(34, 54, 74, 0.42)';
      ctx.fillRect(width * 0.59, y + 17, width * 0.16, 6);
    }
    ctx.restore();

    // Mirror-calm Shan Lake reflecting gold & silver pagoda trails
    const lake = ctx.createLinearGradient(0, waterY, 0, height);
    lake.addColorStop(0, '#2a3c48');
    lake.addColorStop(0.45, '#192a36');
    lake.addColorStop(1, '#0e1922');
    ctx.fillStyle = lake;
    ctx.fillRect(0, waterY, width, height - waterY);

    drawWaterReflection(ctx, canvas, width, height, waterY, 0.58, 0.85);

    // Shimmering gold & silver vertical reflection streaks
    for (let i = 0; i < 24; i++) {
      const fy = waterY + 8 + i * 10;
      ctx.fillStyle = `rgba(248, 206, 114, ${0.34 - i * 0.012})`;
      ctx.fillRect(width * 0.37 - 48 + Math.sin(i * 1.3) * 8, fy, 96 - i * 2.2, 2.8);
      ctx.fillStyle = `rgba(196, 228, 248, ${0.30 - i * 0.011})`;
      ctx.fillRect(width * 0.67 - 38 + Math.cos(i * 1.4) * 7, fy, 76 - i * 1.8, 2.6);
    }
    drawWaterRipples(
      ctx,
      width,
      height,
      waterY,
      rand,
      'rgba(232, 226, 204, 0.11)',
      'rgba(10, 18, 26, 0.22)',
      85
    );
  } else if (level.id === 5) {
    // =========================================================================
    // LEVEL 5: 《登楼望江》 漓江 · 逍遥楼 (Tang Dynasty Crimson & Gold Sunset)
    // =========================================================================
    const waterY = height * (1 - 0.23);

    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#44626f');
    sky.addColorStop(0.36, '#879892');
    sky.addColorStop(0.72, '#e4ba88');
    sky.addColorStop(1, '#f4d9a6');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, waterY + 6);

    // Radiant evening glow behind Xiaoyao Tower
    const glow = ctx.createRadialGradient(width * 0.5, height * 0.45, 30, width * 0.5, height * 0.45, 520);
    glow.addColorStop(0, 'rgba(255, 244, 212, 0.78)');
    glow.addColorStop(0.5, 'rgba(238, 178, 114, 0.24)');
    glow.addColorStop(1, 'rgba(238, 178, 114, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, waterY);

    // Distant Guilin karst skyline flanking the Tang Tower
    ctx.fillStyle = 'rgba(72, 98, 98, 0.44)';
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    ctx.lineTo(width * 0.09, waterY - height * 0.28);
    ctx.lineTo(width * 0.21, waterY - height * 0.18);
    ctx.lineTo(width * 0.34, waterY - height * 0.24);
    ctx.lineTo(width * 0.72, waterY - height * 0.25);
    ctx.lineTo(width * 0.86, waterY - height * 0.31);
    ctx.lineTo(width, waterY - height * 0.16);
    ctx.lineTo(width, waterY);
    ctx.closePath();
    ctx.fill();

    drawMistRibbon(ctx, width, waterY - 60, 95, 0.32, 505);

    // Exact Silhouette-Aligned Xiaoyao Tower painted in authentic Tang Architecture colors
    ctx.save();
    clipPieces(ctx, level.pieces, width, height);

    // Stone terrace base
    const stoneGrad = ctx.createLinearGradient(0, height * 0.64, 0, waterY);
    stoneGrad.addColorStop(0, '#c8bca6');
    stoneGrad.addColorStop(1, '#7a7265');
    ctx.fillStyle = stoneGrad;
    ctx.fillRect(0, height * 0.64, width, waterY - height * 0.64 + 12);

    // Vermilion Tang timber columns & bracket halls (唐风朱红梁柱)
    const hallGrad = ctx.createLinearGradient(width * 0.2, height * 0.34, width * 0.8, height * 0.66);
    hallGrad.addColorStop(0, '#782d22');
    hallGrad.addColorStop(0.5, '#9d3d2c');
    hallGrad.addColorStop(1, '#6a261c');
    ctx.fillStyle = hallGrad;
    ctx.fillRect(0, height * 0.32, width, height * 0.35);

    // Warm golden lantern interior light glowing between timber columns
    for (let cx = width * 0.26; cx <= width * 0.74; cx += width * 0.055) {
      ctx.fillStyle = 'rgba(255, 224, 152, 0.56)';
      ctx.fillRect(cx - 10, height * 0.55, 20, height * 0.09);
      if (cx > width * 0.33 && cx < width * 0.67) {
        ctx.fillRect(cx - 9, height * 0.365, 18, height * 0.085);
      }
    }

    // Sweeping dark bronze-glazed Tang roofs (黛瓦鎏金屋檐)
    const roofGrad = ctx.createLinearGradient(0, height * 0.14, 0, height * 0.55);
    roofGrad.addColorStop(0, '#2a373b');
    roofGrad.addColorStop(0.6, '#394648');
    roofGrad.addColorStop(1, '#232e32');
    ctx.fillStyle = roofGrad;
    ctx.fillRect(0, height * 0.14, width, height * 0.24);
    ctx.fillRect(0, height * 0.45, width, height * 0.10);

    // Golden ridge trim & Yan Zhenqing plaque ("逍遥楼") glow
    ctx.fillStyle = '#e5bd6e';
    ctx.fillRect(width * 0.36, height * 0.19, width * 0.28, 8);
    ctx.fillStyle = '#251a14';
    ctx.fillRect(width * 0.455, height * 0.375, width * 0.09, height * 0.042);
    ctx.strokeStyle = '#e6c278';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(width * 0.455, height * 0.375, width * 0.09, height * 0.042);
    ctx.restore();

    // Li River foreground with warm reflection
    const river = ctx.createLinearGradient(0, waterY, 0, height);
    river.addColorStop(0, '#9c9884');
    river.addColorStop(0.35, '#466866');
    river.addColorStop(1, '#1c3336');
    ctx.fillStyle = river;
    ctx.fillRect(0, waterY, width, height - waterY);

    drawWaterReflection(ctx, canvas, width, height, waterY, 0.44, 0.8);
    drawWaterRipples(
      ctx,
      width,
      height,
      waterY,
      rand,
      'rgba(250, 224, 174, 0.14)',
      'rgba(22, 42, 46, 0.16)',
      90
    );
    drawInkBirds(ctx, [
      { x: width * 0.18, y: height * 0.22, s: 12 },
      { x: width * 0.22, y: height * 0.19, s: 9 },
      { x: width * 0.78, y: height * 0.20, s: 11 },
      { x: width * 0.82, y: height * 0.24, s: 8 },
    ]);
  } else if (level.id === 6) {
    // =========================================================================
    // LEVEL 6: 《巷陌古韵》 桂林 · 东西巷 (Ming-Qing White Walls, Dark Tiles & Lanterns)
    // =========================================================================
    const groundY = height * (1 - 0.22);

    // Misty morning-to-dusk warm parchment sky behind the lane
    const sky = ctx.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, '#8ba1a3');
    sky.addColorStop(0.45, '#d6d8ce');
    sky.addColorStop(0.85, '#eedfc7');
    sky.addColorStop(1, '#f3d8b0');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, groundY + 4);

    // Distant Guilin karst peak glimpsed above the stepped horse-head walls
    ctx.fillStyle = 'rgba(104, 128, 126, 0.36)';
    ctx.beginPath();
    ctx.moveTo(width * 0.2, groundY);
    ctx.lineTo(width * 0.44, height * 0.14);
    ctx.lineTo(width * 0.58, height * 0.24);
    ctx.lineTo(width * 0.72, height * 0.16);
    ctx.lineTo(width * 0.88, groundY);
    ctx.closePath();
    ctx.fill();

    // Warm alleyway perspective visible THROUGH the arched Dongxi Lane gateway!
    const archGlow = ctx.createRadialGradient(width * 0.5, groundY - 60, 10, width * 0.5, groundY - 60, 210);
    archGlow.addColorStop(0, 'rgba(255, 224, 158, 0.92)');
    archGlow.addColorStop(0.55, 'rgba(224, 174, 114, 0.45)');
    archGlow.addColorStop(1, 'rgba(224, 174, 114, 0)');
    ctx.fillStyle = archGlow;
    ctx.fillRect(width * 0.36, height * 0.52, width * 0.28, groundY - height * 0.52);

    // Exact Silhouette-Aligned Dongxi Alley Ming-Qing Residences
    ctx.save();
    clipPieces(ctx, level.pieces, width, height);

    // Weathered whitewashed lime walls (粉墙)
    const wallGrad = ctx.createLinearGradient(0, height * 0.20, 0, groundY);
    wallGrad.addColorStop(0, '#ece5d6');
    wallGrad.addColorStop(0.55, '#d8d0c0');
    wallGrad.addColorStop(1, '#8c8a84');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, width, groundY + 10);

    // Blue-brick lower dado masonry (青砖墙基)
    ctx.fillStyle = '#4c5458';
    ctx.fillRect(0, height * 0.62, width, groundY - height * 0.62 + 10);

    // Dark ink-slate tile copings along every stepped horse-head wall & eave (黛瓦马头墙)
    ctx.fillStyle = '#252e33';
    for (const p of level.pieces) {
      if (p.id.includes('matou') || p.id.includes('eave') || p.id.includes('roof')) {
        const minY = Math.min(...p.points.map((pt) => (1 - pt[1]) * height));
        const minX = Math.min(...p.points.map((pt) => pt[0] * width));
        const maxX = Math.max(...p.points.map((pt) => pt[0] * width));
        ctx.fillRect(minX, minY, maxX - minX, 26);
      }
    }

    // Intricate carved lattice windows (花格窗) glowing with warm amber shop light
    const winPositions = [
      [0.14, 0.49], [0.21, 0.49], [0.33, 0.46], [0.65, 0.46], [0.78, 0.48], [0.85, 0.48],
    ];
    for (const [wx, wy] of winPositions) {
      const px = wx * width;
      const py = wy * height;
      ctx.fillStyle = '#3b281c';
      ctx.fillRect(px - 22, py - 28, 44, 56);
      ctx.fillStyle = 'rgba(248, 198, 114, 0.78)';
      ctx.fillRect(px - 16, py - 22, 32, 44);
      ctx.strokeStyle = '#4a3121';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, py - 22);
      ctx.lineTo(px, py + 22);
      ctx.moveTo(px - 16, py);
      ctx.lineTo(px + 16, py);
      ctx.stroke();
    }

    // Subtle aged ink-wash plaster weathering
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = `rgba(74, 82, 82, ${0.04 + rand() * 0.08})`;
      ctx.fillRect(rand() * width, height * 0.22 + rand() * height * 0.52, 8 + rand() * 28, 40 + rand() * 110);
    }
    ctx.restore();

    // Warm crimson street lanterns hanging beside the arched alley entrance
    drawGlowingLantern(ctx, width * 0.415, height * 0.625, 68, 8, 11);
    drawGlowingLantern(ctx, width * 0.585, height * 0.625, 68, 8, 11);
    drawGlowingLantern(ctx, width * 0.50, height * 0.655, 58, 6, 9);

    // Rain-damp flagstone alley paving (青石板路) reflecting lantern warmth
    const stoneFloor = ctx.createLinearGradient(0, groundY, 0, height);
    stoneFloor.addColorStop(0, '#5a6062');
    stoneFloor.addColorStop(0.45, '#3b4246');
    stoneFloor.addColorStop(1, '#23292d');
    ctx.fillStyle = stoneFloor;
    ctx.fillRect(0, groundY, width, height - groundY);

    // Perspective stone paving lines & wet lantern sheen
    ctx.strokeStyle = 'rgba(24, 30, 34, 0.42)';
    ctx.lineWidth = 2;
    for (let row = 0; row < 7; row++) {
      const y = groundY + Math.pow(row / 6, 1.45) * (height - groundY);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    const wetSheen = ctx.createRadialGradient(width * 0.5, groundY + 45, 10, width * 0.5, groundY + 75, 220);
    wetSheen.addColorStop(0, 'rgba(248, 186, 104, 0.34)');
    wetSheen.addColorStop(1, 'rgba(248, 186, 104, 0)');
    ctx.fillStyle = wetSheen;
    ctx.fillRect(0, groundY, width, height - groundY);
  } else if (level.id === 7) {
    // =========================================================================
    // LEVEL 7: 《榕门系舟》 榕湖 · 古南门 (Tang City Gate, Banyan Shade & Banyan Lake)
    // =========================================================================
    const waterY = height * (1 - 0.23);

    // "树头初日红酣" — Crimson-apricot morning sunrise sky!
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#96b1ad');
    sky.addColorStop(0.42, '#dfd9c9');
    sky.addColorStop(0.76, '#f2cdb0');
    sky.addColorStop(1, '#f4ba8c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, waterY + 6);

    // Morning sun glowing through the banyan branches & arched gate opening
    const sunGrad = ctx.createRadialGradient(width * 0.5, waterY - 60, 12, width * 0.5, waterY - 60, 340);
    sunGrad.addColorStop(0, 'rgba(255, 244, 214, 0.94)');
    sunGrad.addColorStop(0.32, 'rgba(248, 184, 124, 0.44)');
    sunGrad.addColorStop(1, 'rgba(248, 184, 124, 0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, width, waterY);

    // Stone City Wall & Gatehouse pieces
    const wallPieces = level.pieces.filter((p) => p.id.startsWith('l7_wall') || p.id.startsWith('l7_gate'));
    ctx.save();
    clipPieces(ctx, wallPieces, width, height);
    const masonryGrad = ctx.createLinearGradient(0, height * 0.26, 0, waterY);
    masonryGrad.addColorStop(0, '#5a615e');
    masonryGrad.addColorStop(0.45, '#72756c');
    masonryGrad.addColorStop(1, '#434a48');
    ctx.fillStyle = masonryGrad;
    ctx.fillRect(0, 0, width, waterY + 12);

    // Stone ashlar courses & moss patina
    ctx.strokeStyle = 'rgba(34, 40, 38, 0.34)';
    ctx.lineWidth = 1.5;
    for (let y = height * 0.42; y < waterY; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    // Warm roof tiles on the gate pavilion
    ctx.fillStyle = '#334040';
    ctx.fillRect(width * 0.34, height * 0.25, width * 0.32, height * 0.14);
    ctx.fillStyle = '#8b3e2d';
    ctx.fillRect(width * 0.37, height * 0.37, width * 0.26, height * 0.06);
    // Stone plaque above arch
    ctx.fillStyle = '#e7ddc7';
    ctx.fillRect(width * 0.455, height * 0.47, width * 0.09, height * 0.044);
    ctx.restore();

    // Lush emerald ancient Banyan tree gripping the rampart
    const banyanPieces = level.pieces.filter((p) => p.id.startsWith('l7_banyan'));
    ctx.save();
    clipPieces(ctx, banyanPieces, width, height);
    const foliageGrad = ctx.createLinearGradient(width * 0.10, height * 0.14, width * 0.55, height * 0.45);
    foliageGrad.addColorStop(0, '#447656');
    foliageGrad.addColorStop(0.5, '#2b5844');
    foliageGrad.addColorStop(1, '#1d3b32');
    ctx.fillStyle = foliageGrad;
    ctx.fillRect(0, 0, width, height * 0.5);
    // Sun-kissed morning leaf clusters
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle =
        rand() > 0.4
          ? `rgba(116, 158, 92, ${0.22 + rand() * 0.24})`
          : `rgba(28, 66, 48, ${0.24 + rand() * 0.26})`;
      ctx.beginPath();
      ctx.arc(width * (0.10 + rand() * 0.46), height * (0.14 + rand() * 0.28), 8 + rand() * 18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Banyan Lake (榕湖) with mirror reflection & Huang Tingjian's moored boat
    const lake = ctx.createLinearGradient(0, waterY, 0, height);
    lake.addColorStop(0, '#789688');
    lake.addColorStop(0.4, '#3d6962');
    lake.addColorStop(1, '#1d3a3a');
    ctx.fillStyle = lake;
    ctx.fillRect(0, waterY, width, height - waterY);

    drawWaterReflection(ctx, canvas, width, height, waterY, 0.46, 0.8);
    drawWaterRipples(
      ctx,
      width,
      height,
      waterY,
      rand,
      'rgba(250, 230, 194, 0.14)',
      'rgba(20, 42, 42, 0.16)',
      90
    );

    // Moored scholar skiff (黄庭坚系舟处)
    const boatPieces = level.pieces.filter((p) => p.id === 'l7_moored_boat');
    fillPieces(ctx, boatPieces, width, height, '#26231e');
    drawGlowingLantern(ctx, width * 0.795, height * (1 - 0.205), 42, 4, 6);
  } else if (level.id === 8) {
    // =========================================================================
    // LEVEL 8: 《千年古榕》 阳朔 · 大榕树 (Emerald Pastoral Canopy & Sunbeams)
    // =========================================================================
    const waterY = height * (1 - 0.23);

    // Warm sunlit Yangshuo pastoral sky
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#9fc4c1');
    sky.addColorStop(0.48, '#d9e5d6');
    sky.addColorStop(0.84, '#f2e8cc');
    sky.addColorStop(1, '#f4ddb2');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, waterY + 6);

    // Distant Yangshuo karst peaks along the Ten-Mile Gallery
    ctx.fillStyle = 'rgba(116, 150, 142, 0.36)';
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    ctx.lineTo(width * 0.14, height * 0.46);
    ctx.lineTo(width * 0.28, height * 0.56);
    ctx.lineTo(width * 0.42, height * 0.48);
    ctx.lineTo(width * 0.68, height * 0.44);
    ctx.lineTo(width * 0.84, height * 0.52);
    ctx.lineTo(width * 0.94, height * 0.42);
    ctx.lineTo(width, waterY);
    ctx.closePath();
    ctx.fill();

    // Golden sunbeams filtering diagonally through the banyan tree
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const sx = width * (0.28 + i * 0.11);
      const beam = ctx.createLinearGradient(sx, height * 0.28, sx - 120, waterY);
      beam.addColorStop(0, 'rgba(255, 246, 206, 0.22)');
      beam.addColorStop(1, 'rgba(255, 246, 206, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(sx, height * 0.36);
      ctx.lineTo(sx + 65, height * 0.36);
      ctx.lineTo(sx - 65, waterY);
      ctx.lineTo(sx - 135, waterY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Distant far-left karst silhouette piece
    const farPeak = level.pieces.filter((p) => p.id === 'l8_far_peak');
    fillPieces(ctx, farPeak, width, height, '#527c74');

    // Gnarled ancient banyan trunk, aerial roots & mossy knoll
    const woodPieces = level.pieces.filter(
      (p) => p.id === 'l8_trunk_core' || p.id.startsWith('l8_aerial') || p.id === 'l8_earth_mound'
    );
    ctx.save();
    clipPieces(ctx, woodPieces, width, height);
    const barkGrad = ctx.createLinearGradient(width * 0.35, height * 0.45, width * 0.65, waterY);
    barkGrad.addColorStop(0, '#5a4a38');
    barkGrad.addColorStop(0.5, '#46392c');
    barkGrad.addColorStop(1, '#2f3d30');
    ctx.fillStyle = barkGrad;
    ctx.fillRect(0, height * 0.44, width, waterY - height * 0.44 + 14);
    // Vertical fibrous aerial root lines
    ctx.strokeStyle = 'rgba(138, 114, 82, 0.38)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      const rx = width * (0.27 + rand() * 0.45);
      ctx.beginPath();
      ctx.moveTo(rx, height * 0.45);
      ctx.quadraticCurveTo(rx + (rand() - 0.5) * 18, height * 0.62, rx + (rand() - 0.5) * 12, waterY);
      ctx.stroke();
    }
    ctx.restore();

    // Towering lush emerald umbrella canopy (千年巨伞树冠)
    const canopyPieces = level.pieces.filter((p) => p.id.startsWith('l8_canopy'));
    ctx.save();
    clipPieces(ctx, canopyPieces, width, height);
    const canGrad = ctx.createLinearGradient(0, height * 0.12, 0, height * 0.54);
    canGrad.addColorStop(0, '#568d5c');
    canGrad.addColorStop(0.45, '#2f6b4b');
    canGrad.addColorStop(1, '#1c4435');
    ctx.fillStyle = canGrad;
    ctx.fillRect(0, height * 0.10, width, height * 0.46);
    for (let i = 0; i < 520; i++) {
      const lx = width * (0.10 + rand() * 0.81);
      const ly = height * (0.13 + rand() * 0.40);
      ctx.fillStyle =
        rand() > 0.38
          ? `rgba(128, 174, 96, ${0.20 + rand() * 0.28})`
          : `rgba(22, 62, 44, ${0.22 + rand() * 0.26})`;
      ctx.beginPath();
      ctx.arc(lx, ly, 7 + rand() * 19, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Jinbao River (金宝河) reflecting the vast green canopy
    const river = ctx.createLinearGradient(0, waterY, 0, height);
    river.addColorStop(0, '#6a9680');
    river.addColorStop(0.45, '#3b6d5d');
    river.addColorStop(1, '#1d3c36');
    ctx.fillStyle = river;
    ctx.fillRect(0, waterY, width, height - waterY);

    drawWaterReflection(ctx, canvas, width, height, waterY, 0.42, 0.78);
    drawWaterRipples(
      ctx,
      width,
      height,
      waterY,
      rand,
      'rgba(248, 240, 206, 0.14)',
      'rgba(18, 46, 38, 0.16)',
      95
    );
    drawInkBirds(ctx, [
      { x: width * 0.18, y: height * 0.19, s: 11 },
      { x: width * 0.22, y: height * 0.22, s: 9 },
      { x: width * 0.82, y: height * 0.18, s: 12 },
    ]);
  } else if (level.id === 9) {
    // =========================================================================
    // LEVEL 9: 《孤峰甲秀》 王城 · 独秀峰 (Solitary Peak + Ming Royal Crimson & Gold)
    // =========================================================================
    const groundY = height * (1 - 0.22);

    // Clear jade-gold morning sky behind Solitary Beauty Peak
    const sky = ctx.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, '#8fb2b2');
    sky.addColorStop(0.45, '#d5ded5');
    sky.addColorStop(0.84, '#efe4cc');
    sky.addColorStop(1, '#f4d9ab');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, groundY + 4);

    // Radiant halo framing the towering sheer peak
    const halo = ctx.createRadialGradient(width * 0.5, height * 0.34, 40, width * 0.5, height * 0.34, 460);
    halo.addColorStop(0, 'rgba(255, 250, 232, 0.86)');
    halo.addColorStop(1, 'rgba(255, 250, 232, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, width, groundY);

    // Sheer vertical Solitary Beauty Peak (独秀峰 — 玉碧罗青)
    const peakPieces = level.pieces.filter((p) => p.id.startsWith('l9_peak'));
    ctx.save();
    clipPieces(ctx, peakPieces, width, height);
    const rockGrad = ctx.createLinearGradient(width * 0.35, height * 0.16, width * 0.65, height * 0.55);
    rockGrad.addColorStop(0, '#2a554f');
    rockGrad.addColorStop(0.5, '#3b5c52');
    rockGrad.addColorStop(1, '#263f3d');
    ctx.fillStyle = rockGrad;
    ctx.fillRect(0, 0, width, groundY);
    // Vertical limestone striations & cliff inscriptions texture
    for (let i = 0; i < 85; i++) {
      const sx = width * (0.35 + rand() * 0.30);
      const sy = height * (0.18 + rand() * 0.36);
      ctx.fillStyle =
        rand() > 0.45
          ? `rgba(186, 166, 126, ${0.14 + rand() * 0.18})`
          : `rgba(24, 48, 44, ${0.18 + rand() * 0.22})`;
      ctx.fillRect(sx, sy, 8 + rand() * 24, 45 + rand() * 140);
    }
    ctx.restore();

    // Summit Pavilion (独秀亭)
    const pavPieces = level.pieces.filter((p) => p.id === 'l9_summit_pavilion');
    fillPieces(ctx, pavPieces, width, height, '#c8883c');

    drawMistRibbon(ctx, width, height * 0.48, 72, 0.34, 909);

    // Ming Dynasty Jingjiang Prince City Palace (红墙黄瓦)
    const palacePieces = level.pieces.filter((p) => p.id.startsWith('l9_palace'));
    ctx.save();
    clipPieces(ctx, palacePieces, width, height);
    // Imperial crimson palace walls
    const wallGrad = ctx.createLinearGradient(0, height * 0.55, 0, groundY);
    wallGrad.addColorStop(0, '#a6382b');
    wallGrad.addColorStop(0.65, '#862b22');
    wallGrad.addColorStop(1, '#581c17');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, height * 0.50, width, groundY - height * 0.50 + 10);

    // Imperial golden-glazed tile roofs (琉璃黄瓦)
    const goldRoof = ctx.createLinearGradient(0, height * 0.48, 0, height * 0.66);
    goldRoof.addColorStop(0, '#e8bc5c');
    goldRoof.addColorStop(0.55, '#c48d34');
    goldRoof.addColorStop(1, '#8c5e1f');
    ctx.fillStyle = goldRoof;
    ctx.fillRect(width * 0.28, height * 0.48, width * 0.44, height * 0.085);
    ctx.fillRect(width * 0.08, height * 0.565, width * 0.84, height * 0.08);

    // Central arched palace doorway
    ctx.fillStyle = '#2d1512';
    ctx.beginPath();
    ctx.arc(width * 0.5, groundY, 44, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#e8c474';
    ctx.fillRect(width * 0.46, height * 0.62, width * 0.08, height * 0.038);
    ctx.restore();

    // Stone imperial courtyard plaza
    const plaza = ctx.createLinearGradient(0, groundY, 0, height);
    plaza.addColorStop(0, '#b5a992');
    plaza.addColorStop(0.45, '#7e7566');
    plaza.addColorStop(1, '#4b463e');
    ctx.fillStyle = plaza;
    ctx.fillRect(0, groundY, width, height - groundY);

    drawInkBirds(ctx, [
      { x: width * 0.22, y: height * 0.24, s: 12 },
      { x: width * 0.26, y: height * 0.20, s: 9 },
      { x: width * 0.74, y: height * 0.21, s: 11 },
      { x: width * 0.79, y: height * 0.25, s: 8 },
    ]);
  } else {
    // =========================================================================
    // LEVEL 10: 《满月浮桥》 遇龙河 · 富里桥 (Ming Arch Bridge + Moon Hill Finale)
    // =========================================================================
    const waterY = height * (1 - 0.26);

    // Serene golden-celadon Yangshuo twilight sky
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#729498');
    sky.addColorStop(0.38, '#bccbc0');
    sky.addColorStop(0.75, '#eed7b0');
    sky.addColorStop(1, '#f6e0b4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, waterY + 6);

    // Warm glow behind the bridge arch & Moon Hill sky window
    const archSun = ctx.createRadialGradient(width * 0.5, waterY - 85, 16, width * 0.5, waterY - 85, 360);
    archSun.addColorStop(0, 'rgba(255, 250, 224, 0.94)');
    archSun.addColorStop(0.35, 'rgba(248, 214, 152, 0.42)');
    archSun.addColorStop(1, 'rgba(248, 214, 152, 0)');
    ctx.fillStyle = archSun;
    ctx.fillRect(0, 0, width, waterY);

    // Distant Yangshuo karst peaks & Moon Hill
    const peakPieces = level.pieces.filter(
      (p) => p.id.startsWith('l10_peak') || p.id.startsWith('l10_moonhill')
    );
    ctx.save();
    clipPieces(ctx, peakPieces, width, height);
    const peakGrad = ctx.createLinearGradient(0, height * 0.22, 0, waterY);
    peakGrad.addColorStop(0, '#3a6864');
    peakGrad.addColorStop(0.55, '#4c796c');
    peakGrad.addColorStop(1, '#2f534f');
    ctx.fillStyle = peakGrad;
    ctx.fillRect(0, 0, width, waterY + 12);
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = `rgba(28, 58, 54, ${0.14 + rand() * 0.18})`;
      ctx.beginPath();
      ctx.arc(rand() * width, height * (0.24 + rand() * 0.44), 8 + rand() * 20, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    drawMistRibbon(ctx, width, waterY - 120, 86, 0.34, 1010);

    // 500-Year-Old Ming Stone Fuli Bridge (富里桥)
    const bridgePieces = level.pieces.filter((p) => p.id.startsWith('l10_bridge'));
    ctx.save();
    clipPieces(ctx, bridgePieces, width, height);
    const bridgeGrad = ctx.createLinearGradient(0, height * 0.45, 0, waterY);
    bridgeGrad.addColorStop(0, '#8d8674');
    bridgeGrad.addColorStop(0.45, '#6c6a5c');
    bridgeGrad.addColorStop(1, '#444b44');
    ctx.fillStyle = bridgeGrad;
    ctx.fillRect(0, height * 0.44, width, waterY - height * 0.44 + 14);
    // Mossy stone vines clinging to the 500-year-old bridge masonry
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle =
        rand() > 0.4
          ? `rgba(62, 102, 68, ${0.22 + rand() * 0.28})`
          : `rgba(178, 166, 134, ${0.16 + rand() * 0.20})`;
      ctx.beginPath();
      ctx.arc(width * (0.10 + rand() * 0.80), height * (0.46 + rand() * 0.28), 5 + rand() * 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Riverside emerald bamboo tufts
    const bambooPieces = level.pieces.filter((p) => p.id.startsWith('l10_bamboo'));
    fillPieces(ctx, bambooPieces, width, height, '#2b5842');

    // Mirror-calm Yulong River completing the FULL MOON reflection of Fuli Bridge!
    const river = ctx.createLinearGradient(0, waterY, 0, height);
    river.addColorStop(0, '#8ea99a');
    river.addColorStop(0.35, '#4b7a72');
    river.addColorStop(1, '#1e3e3d');
    ctx.fillStyle = river;
    ctx.fillRect(0, waterY, width, height - waterY);

    drawWaterReflection(ctx, canvas, width, height, waterY, 0.56, 0.86);

    // Luminous full-moon water glow inside the bridge arch reflection
    const moonWater = ctx.createRadialGradient(width * 0.5, waterY + 45, 12, width * 0.5, waterY + 45, 190);
    moonWater.addColorStop(0, 'rgba(255, 246, 212, 0.65)');
    moonWater.addColorStop(0.55, 'rgba(238, 208, 152, 0.22)');
    moonWater.addColorStop(1, 'rgba(238, 208, 152, 0)');
    ctx.fillStyle = moonWater;
    ctx.fillRect(width * 0.32, waterY, width * 0.36, height - waterY);

    drawWaterRipples(
      ctx,
      width,
      height,
      waterY,
      rand,
      'rgba(252, 238, 206, 0.12)',
      'rgba(20, 44, 42, 0.14)',
      85
    );

    // Serene Yulong River bamboo raft gliding beneath the arch
    const raftPieces = level.pieces.filter((p) => p.id === 'l10_yulong_raft');
    fillPieces(ctx, raftPieces, width, height, '#1e2828');

    drawInkBirds(ctx, [
      { x: width * 0.34, y: height * 0.21, s: 11 },
      { x: width * 0.38, y: height * 0.18, s: 9 },
      { x: width * 0.62, y: height * 0.22, s: 10 },
    ]);
  }
}
