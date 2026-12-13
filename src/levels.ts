// Raw reference photos remain on disk under ./assets/photos/ & ./assets/images/ solely as
// offline AI-illustration reference material and are intentionally never imported into the client bundle.
import inkBg00 from './assets/images/ink_bg_00_1796190171940.jpg';
import inkBg01 from './assets/images/ink_bg_01_1796190172660.jpg';
import inkBg02 from './assets/images/ink_bg_02_1796190174691.jpg';
import inkBg03 from './assets/images/ink_bg_03_1796190176570.jpg';
import inkBg04 from './assets/images/ink_bg_04_1796190179602.jpg';
import inkBg05 from './assets/images/ink_bg_05_1796190178297.jpg';
import inkBg06 from './assets/images/ink_bg_06_1796190499488.jpg';
import inkBg07 from './assets/images/ink_bg_07_1796190500525.jpg';
import inkBg08 from './assets/images/ink_bg_camel_hill_1796752816465.jpg';
import inkBg09 from './assets/images/ink_bg_09_1796190505665.jpg';
import inkBg10 from './assets/images/ink_bg_10_1796190506097.jpg';
import illus00 from './assets/images/illus_00_prologue_1796755729805.jpg';
import illus01 from './assets/images/illus_01_elephant_1796755005121.jpg';
import illus02 from './assets/images/illus_02_xingping_1796755007425.jpg';
import illus03 from './assets/images/illus_03_moon_hill_1796755009807.jpg';
import illus04 from './assets/images/illus_04_pagodas_1796755006847.jpg';
import illus05 from './assets/images/illus_05_xiaoyao_1796755011095.jpg';
import illus06 from './assets/images/illus_06_alley_1796755012284.jpg';
import illus07 from './assets/images/illus_07_south_gate_1796755731347.jpg';
import illus08 from './assets/images/illus_08_camel_hill_1796755732551.jpg';
import illus09 from './assets/images/illus_09_prince_city_1796755733338.jpg';
import illus10 from './assets/images/illus_10_fuli_bridge_1796755732491.jpg';
import { DIFFICULTY_SPECS, DifficultyTier, fractureLevelPieces } from './fragmentDifficulty';

export type ControlMode = 'SINGLE_2DOF' | 'DUAL_LAYER' | 'FULL_3DOF';
export type { DifficultyTier } from './fragmentDifficulty';

export interface SilhouettePieceDef {
  id: string;
  /** Polygon vertices in normalized 16:10 scroll UV space: x in [0,1] left->right, y in [0,1] bottom->top */
  points: [number, number][];
  /** Smooth depth offset factor in [-1, 1] multiplied by level.depthSpread * 0.5 */
  depthFactor: number;
  /** Extrusion thickness in world units */
  thickness: number;
  /** Material tone: 'slate' (matte karst stone) or 'bronze' (patina antique bronze) */
  material: 'slate' | 'bronze';
  /** Subtle bevel size to keep concave openings crisp */
  bevelSize?: number;
}

export interface LightTiltRule {
  enabled: boolean;
  /** Initial lantern elevation offset in [-0.75, 0.75] */
  initialTiltY: number;
  /** Target lantern elevation offset in [-0.75, 0.75] where perspective rays converge 1:1 */
  targetTiltY: number;
  /** Angular error equivalent (deg) per 1.0 unit of |lightTiltY - targetTiltY| */
  scaleDeg: number;
  /** Atmospheric beam mood */
  mood?: 'moonlit' | 'dusk';
}

export interface DualLayerRule {
  /** Target secondary layer rotation angle (deg) */
  targetLayer2Deg: number;
  /** Simultaneous lock ("同帧合契"): forbid permanent single-layer lock until both layers converge */
  requireSimultaneousLock: boolean;
}

export interface HintRule {
  /** Per-run 灵犀 trigger quota (3 early, 2 mid, 1 late/master) */
  hintLimit: number;
  /** Duration in seconds for the 「剥离显影」 visual focus cue */
  revealDurationSec: number;
  /** Primary angular error threshold (deg) required before 「破冰拨向」 activates */
  icebreakerThresholdDeg: number;
  /** Maximum degrees moved in a single icebreaker trigger */
  maxIcebreakerNudgeDeg: number;
  /** Safety floor above toleranceDeg: icebreaker never reduces error below toleranceDeg + floorMarginDeg */
  floorMarginDeg: number;
}

export interface LevelConfig {
  id: number;
  chapter: string;
  title: string;
  location: string;
  poem: string;
  poemAuthor: string;
  description: string;
  controlMode: ControlMode;
  difficultyTier: DifficultyTier;
  difficultyLabel: string;
  difficultyShortLabel: string;
  difficultyRank: 0 | 1 | 2 | 3 | 4;
  /** Base tier tolerance before multi-variable compensation */
  baseToleranceDeg: number;
  /** Final judgment tolerance = baseToleranceDeg + min(1.2, extraDimCount * 0.5) */
  toleranceDeg: number;
  /** Participating judgment variables listed explicitly for HUD & rules transparency */
  judgmentVariables: string[];
  /** Number of extra dimensions beyond primary 2DOF orientation */
  extraDimCount: number;
  /** Short mechanic tag for gallery & HUD */
  mechanicTag: string;
  pieceCount: number;
  depthSpread: number;
  speedrunSec: number;
  star3Sec: number;
  star2Sec: number;
  initialEulerDeg: [number, number, number];
  /** Optional secondary layer offset for dual-layer levels */
  initialLayer2Deg?: number;
  /** Level-driven lantern vertical tilt rule */
  lightRule?: LightTiltRule;
  /** Level-driven dual-layer simultaneous lock rule */
  dualLayerRule?: DualLayerRule;
  /** Level-driven 灵犀 hint quota & icebreaker parameters */
  hintRule: HintRule;
  /** Bespoke AI-generated hand-drawn Guilin storybook illustration (16:9 bundled asset) */
  illustrationAsset: string;
  /** Optional bespoke dark Chinese sumi-ink wash painting backdrop */
  inkBackdropAsset?: string;
  hintText: string;
  /** Finely fractured, depth-dispersed 3D gameplay shards */
  pieces: SilhouettePieceDef[];
  /** Optional independent secondary shadow-layer shards for DUAL_LAYER levels */
  layer2Pieces?: SilhouettePieceDef[];
  /** Exact unfractured target silhouette polygons for pixel-perfect reveal mask & postcard */
  silhouettePieces: SilhouettePieceDef[];
}

/**
 * Helper to generate elliptical/semicircular arch points in normalized 16:10 UV space.
 */
function arcPoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startDeg: number,
  endDeg: number,
  steps: number
): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rad = ((startDeg + (endDeg - startDeg) * t) * Math.PI) / 180;
    pts.push([
      Number((cx + Math.cos(rad) * rx).toFixed(4)),
      Number((cy + Math.sin(rad) * ry).toFixed(4)),
    ]);
  }
  return pts;
}

/** Helper to generate a Chinese pagoda tier with upturned corner eaves */
function pagodaTier(
  cx: number,
  yBottom: number,
  yTop: number,
  halfWallW: number,
  halfEaveW: number,
  eaveTipLift = 0.012
): [number, number][] {
  const eaveBaseY = yBottom + (yTop - yBottom) * 0.36;
  return [
    [Number((cx - halfWallW).toFixed(4)), Number(yBottom.toFixed(4))],
    [Number((cx - halfWallW).toFixed(4)), Number(eaveBaseY.toFixed(4))],
    [Number((cx - halfEaveW).toFixed(4)), Number((eaveBaseY + eaveTipLift).toFixed(4))],
    [Number((cx - halfWallW * 0.88).toFixed(4)), Number(yTop.toFixed(4))],
    [Number((cx + halfWallW * 0.88).toFixed(4)), Number(yTop.toFixed(4))],
    [Number((cx + halfEaveW).toFixed(4)), Number((eaveBaseY + eaveTipLift).toFixed(4))],
    [Number((cx + halfWallW).toFixed(4)), Number(eaveBaseY.toFixed(4))],
    [Number((cx + halfWallW).toFixed(4)), Number(yBottom.toFixed(4))],
  ];
}

// ============================================================================
// LEVEL 0 (PROLOGUE TUTORIAL): 《漓江初影》 漓江 · 兴坪渔火
// Photo: Wikimedia Commons "Cormorant Fisherman on the Li River.jpg" (CC BY-SA 2.0)
// 7 clean, iconic, beginner-friendly pieces: triple left karst peaks, distant
// river-gap spires, right twin karst peaks, bamboo raft with cormorants, and
// standing Li River fisherman with woven basket.
// ============================================================================
const LEVEL_0_PIECES: SilhouettePieceDef[] = [
  // Left riverbank treeline & steep karst spire
  {
    id: 'l0_left_peak',
    depthFactor: -0.78,
    thickness: 0.22,
    material: 'slate',
    points: [
      [0.000, 0.352],
      [0.000, 0.555],
      [0.022, 0.535],
      [0.048, 0.625],
      [0.086, 0.672],
      [0.118, 0.635],
      [0.136, 0.562],
      [0.154, 0.562],
      [0.154, 0.352],
    ],
  },
  // Iconic grand left-center rounded Guilin karst dome
  {
    id: 'l0_main_dome',
    depthFactor: 0.66,
    thickness: 0.25,
    material: 'slate',
    points: [
      [0.144, 0.352],
      [0.144, 0.585],
      [0.172, 0.725],
      [0.214, 0.774],
      [0.256, 0.776],
      [0.296, 0.742],
      [0.336, 0.658],
      [0.336, 0.352],
    ],
  },
  // Mid-left twin karst hump sloping toward central sky gap
  {
    id: 'l0_mid_peak',
    depthFactor: -0.42,
    thickness: 0.23,
    material: 'slate',
    points: [
      [0.326, 0.352],
      [0.326, 0.665],
      [0.358, 0.702],
      [0.394, 0.692],
      [0.436, 0.608],
      [0.464, 0.455],
      [0.478, 0.352],
    ],
  },
  // Soft distant karst cones peeking across the river gap
  {
    id: 'l0_distant_spires',
    depthFactor: 0.32,
    thickness: 0.18,
    material: 'slate',
    points: [
      [0.465, 0.352],
      [0.478, 0.505],
      [0.498, 0.515],
      [0.528, 0.468],
      [0.558, 0.462],
      [0.594, 0.442],
      [0.614, 0.452],
      [0.638, 0.410],
      [0.638, 0.352],
    ],
  },
  // Right iconic twin karst domes & lakeside bamboo forest
  {
    id: 'l0_right_peaks',
    depthFactor: -0.64,
    thickness: 0.22,
    material: 'slate',
    points: [
      [0.628, 0.352],
      [0.642, 0.498],
      [0.666, 0.565],
      [0.696, 0.562],
      [0.728, 0.500],
      [0.768, 0.532],
      [0.790, 0.604],
      [0.822, 0.598],
      [0.858, 0.558],
      [0.896, 0.495],
      [0.938, 0.552],
      [0.974, 0.568],
      [1.000, 0.562],
      [1.000, 0.352],
    ],
  },
  // Foreground Li River bamboo raft with perched cormorants at prow & stern
  {
    id: 'l0_bamboo_raft',
    depthFactor: 0.88,
    thickness: 0.19,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.174, 0.175],
      [0.198, 0.218],
      [0.214, 0.216],
      [0.222, 0.198],
      [0.236, 0.242],
      [0.252, 0.242],
      [0.258, 0.198],
      [0.718, 0.192],
      [0.735, 0.285],
      [0.762, 0.295],
      [0.752, 0.262],
      [0.736, 0.196],
      [0.736, 0.145],
      [0.178, 0.160],
    ],
  },
  // Woven cormorant bamboo basket on the raft
  {
    id: 'l0_raft_basket',
    depthFactor: -0.90,
    thickness: 0.18,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.366, 0.185],
      [0.362, 0.275],
      [0.372, 0.315],
      [0.395, 0.258],
      [0.432, 0.254],
      [0.438, 0.185],
    ],
  },
  // Standing Li River fisherman casting his net in the center of the raft
  {
    id: 'l0_fisherman',
    depthFactor: 0.48,
    thickness: 0.19,
    material: 'bronze',
    bevelSize: 0.007,
    points: [
      [0.486, 0.180],
      [0.482, 0.268],
      [0.476, 0.322],
      [0.492, 0.348],
      [0.492, 0.368],
      [0.508, 0.368],
      [0.512, 0.346],
      [0.542, 0.312],
      [0.532, 0.296],
      [0.512, 0.312],
      [0.508, 0.238],
      [0.514, 0.180],
    ],
  },
];

// ============================================================================
// LEVEL 1: 《水月洞天》 桂林 · 象鼻山
// Photo: Wikimedia Commons "Xiangshan Scenic Area 89468-Guilin (31130832628).jpg"
// Elephant Trunk Hill spanning u=0.21..1.00 with crisp Water Moon Cave opening
// at cx=0.444, cy=0.235, rx=0.058, ry=0.180, plus left riverbank & boat.
// ============================================================================
const L1_CAVE_CX = 0.444;
const L1_CAVE_CY = 0.235;
const L1_CAVE_RX = 0.058;
const L1_CAVE_RY = 0.180;

const LEVEL_1_PIECES: SilhouettePieceDef[] = [
  // Distant left riverside trees & Li River cruise boat
  {
    id: 'l1_left_bank_trees',
    depthFactor: 0.72,
    thickness: 0.20,
    material: 'slate',
    points: [
      [0.000, 0.195],
      [0.000, 0.365],
      [0.036, 0.372],
      [0.068, 0.358],
      [0.105, 0.375],
      [0.150, 0.355],
      [0.188, 0.382],
      [0.228, 0.375],
      [0.245, 0.335],
      [0.245, 0.195],
    ],
  },
  // Elephant trunk rock pillar (left of Water Moon Cave)
  {
    id: 'l1_trunk_pillar',
    depthFactor: -0.88,
    thickness: 0.26,
    material: 'bronze',
    bevelSize: 0.01,
    points: [
      [0.246, 0.128],
      [0.236, 0.365],
      [0.216, 0.485],
      [0.212, 0.585],
      [0.258, 0.635],
      [0.278, 0.708],
      [0.398, 0.708],
      [0.398, 0.335],
      ...arcPoints(L1_CAVE_CX, L1_CAVE_CY, L1_CAVE_RX, L1_CAVE_RY, 142, 180, 5),
      [0.385, 0.130],
    ],
  },
  // Water Moon Cave upper limestone bridge arch
  {
    id: 'l1_cave_arch',
    depthFactor: 0.90,
    thickness: 0.25,
    material: 'bronze',
    bevelSize: 0.01,
    points: [
      [0.388, 0.330],
      [0.388, 0.725],
      [0.515, 0.725],
      [0.515, 0.330],
      ...arcPoints(L1_CAVE_CX, L1_CAVE_CY, L1_CAVE_RX, L1_CAVE_RY, 32, 148, 12),
    ],
  },
  // Upper-left lush forested elephant crest
  {
    id: 'l1_crown_left',
    depthFactor: -0.45,
    thickness: 0.26,
    material: 'slate',
    points: [
      [0.270, 0.690],
      [0.335, 0.768],
      [0.398, 0.818],
      [0.448, 0.905],
      [0.502, 0.955],
      [0.525, 1.000],
      [0.565, 1.000],
      [0.565, 0.690],
    ],
  },
  // Right pier of Water Moon Cave & lower sheer limestone wall
  {
    id: 'l1_cave_right_pier',
    depthFactor: -0.68,
    thickness: 0.27,
    material: 'slate',
    bevelSize: 0.01,
    points: [
      [0.495, 0.335],
      [0.505, 0.725],
      [0.665, 0.725],
      [0.665, 0.122],
      [0.502, 0.125],
      [0.502, 0.235],
      ...arcPoints(L1_CAVE_CX, L1_CAVE_CY, L1_CAVE_RX, L1_CAVE_RY, 0, 38, 5),
    ],
  },
  // Mid-right cliff body
  {
    id: 'l1_cliff_mid_right',
    depthFactor: 0.44,
    thickness: 0.28,
    material: 'slate',
    points: [
      [0.652, 0.120],
      [0.652, 0.730],
      [0.832, 0.730],
      [0.832, 0.125],
    ],
  },
  // Upper-right lush forested elephant back
  {
    id: 'l1_crown_right',
    depthFactor: 0.82,
    thickness: 0.26,
    material: 'slate',
    points: [
      [0.550, 0.700],
      [0.550, 1.000],
      [0.840, 1.000],
      [0.840, 0.700],
    ],
  },
  // Far-right cliff massif & forest wall
  {
    id: 'l1_far_right_massif',
    depthFactor: -0.34,
    thickness: 0.28,
    material: 'slate',
    points: [
      [0.822, 0.125],
      [0.822, 1.000],
      [1.000, 1.000],
      [1.000, 0.125],
    ],
  },
];

// ============================================================================
// LEVEL 2: 《渔舟唱晚》 漓江 · 兴坪佳境
// Photo: Wikimedia Commons "Li River at Xingping 1.jpg"
// Iconic 20-RMB Xingping karst peaks with dramatic notch gap at u=0.545,
// narrow rock pillar at u=0.585, soaring right peak at u=0.830, & Li River boats.
// ============================================================================
const LEVEL_2_PIECES: SilhouettePieceDef[] = [
  // Far-left distant hazy karst peaks
  {
    id: 'l2_far_left_peaks',
    depthFactor: 0.76,
    thickness: 0.20,
    material: 'slate',
    points: [
      [0.000, 0.215],
      [0.000, 0.468],
      [0.015, 0.470],
      [0.038, 0.418],
      [0.052, 0.422],
      [0.068, 0.405],
      [0.088, 0.375],
      [0.106, 0.420],
      [0.130, 0.412],
      [0.145, 0.385],
      [0.162, 0.436],
      [0.178, 0.432],
      [0.195, 0.395],
      [0.195, 0.215],
    ],
  },
  // Steep left karst spire & shoulder peak
  {
    id: 'l2_left_spire',
    depthFactor: -0.82,
    thickness: 0.26,
    material: 'slate',
    points: [
      [0.168, 0.212],
      [0.195, 0.455],
      [0.202, 0.578],
      [0.224, 0.592],
      [0.242, 0.575],
      [0.265, 0.655],
      [0.286, 0.690],
      [0.305, 0.665],
      [0.315, 0.210],
    ],
  },
  // Iconic grand Xingping central karst dome (20-RMB centerpiece)
  {
    id: 'l2_center_dome_left',
    depthFactor: 0.52,
    thickness: 0.30,
    material: 'bronze',
    points: [
      [0.302, 0.210],
      [0.302, 0.672],
      [0.335, 0.728],
      [0.372, 0.762],
      [0.428, 0.762],
      [0.428, 0.210],
    ],
  },
  // Right overhang face of central dome carving out the signature valley gap
  {
    id: 'l2_center_dome_right',
    depthFactor: -0.46,
    thickness: 0.28,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.418, 0.208],
      [0.418, 0.762],
      [0.474, 0.742],
      [0.506, 0.695],
      [0.530, 0.665],
      [0.518, 0.622],
      [0.528, 0.562],
      [0.548, 0.550],
      [0.556, 0.208],
    ],
  },
  // Iconic standalone narrow karst pillar (right of gap)
  {
    id: 'l2_standing_pillar',
    depthFactor: 0.88,
    thickness: 0.25,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.542, 0.206],
      [0.542, 0.552],
      [0.562, 0.554],
      [0.556, 0.668],
      [0.568, 0.702],
      [0.592, 0.708],
      [0.610, 0.684],
      [0.630, 0.625],
      [0.654, 0.585],
      [0.658, 0.206],
    ],
  },
  // Sweeping left slope of the towering right peak
  {
    id: 'l2_right_peak_lower',
    depthFactor: -0.72,
    thickness: 0.27,
    material: 'slate',
    points: [
      [0.646, 0.204],
      [0.646, 0.590],
      [0.686, 0.632],
      [0.718, 0.698],
      [0.746, 0.742],
      [0.778, 0.838],
      [0.788, 0.200],
    ],
  },
  // Towering Xingping right karst apex (reaching v=0.950!)
  {
    id: 'l2_right_peak_apex',
    depthFactor: 0.36,
    thickness: 0.29,
    material: 'bronze',
    points: [
      [0.774, 0.198],
      [0.774, 0.838],
      [0.805, 0.924],
      [0.830, 0.950],
      [0.858, 0.920],
      [0.885, 0.836],
      [0.896, 0.805],
      [0.902, 0.198],
    ],
  },
  // Far-right steep forested cliff
  {
    id: 'l2_far_right_cliff',
    depthFactor: -0.32,
    thickness: 0.28,
    material: 'slate',
    points: [
      [0.890, 0.198],
      [0.890, 0.812],
      [0.935, 0.865],
      [0.975, 0.968],
      [1.000, 1.000],
      [1.000, 0.195],
    ],
  },
  // Foreground Li River moored wooden bamboo boats (lower right & center)
  {
    id: 'l2_river_boats_right',
    depthFactor: 0.94,
    thickness: 0.17,
    material: 'bronze',
    bevelSize: 0.006,
    points: [
      [0.824, 0.105],
      [1.000, 0.105],
      [1.000, 0.165],
      [0.908, 0.165],
      [0.900, 0.152],
      [0.848, 0.152],
      [0.842, 0.118],
      [0.824, 0.118],
    ],
  },
  {
    id: 'l2_river_boats_center',
    depthFactor: -0.92,
    thickness: 0.16,
    material: 'bronze',
    bevelSize: 0.006,
    points: [
      [0.504, 0.164],
      [0.585, 0.164],
      [0.585, 0.194],
      [0.508, 0.194],
    ],
  },
];

// ============================================================================
// ============================================================================
// LEVEL 3: 《明月穿峰》 阳朔 · 月亮山 (Moon Hill — Iconic Circular Mountain Arch)
// Pure 3D volumetric silhouette: towering karst peak pierced cleanly by a crisp
// circular natural stone moon arch at (0.504, 0.578), flanked by Yangshuo peaks.
// ============================================================================
const L3_MOON_CX = 0.504;
const L3_MOON_CY = 0.578;
const L3_MOON_RX = 0.036;
const L3_MOON_RY = 0.048;

const LEVEL_3_PIECES: SilhouettePieceDef[] = [
  // Far-left Yangshuo valley karst peaks
  {
    id: 'l3_far_left_peaks',
    depthFactor: -0.82,
    thickness: 0.22,
    material: 'slate',
    points: [
      [0.000, 0.422],
      [0.000, 0.625],
      [0.042, 0.635],
      [0.072, 0.580],
      [0.104, 0.628],
      [0.146, 0.618],
      [0.185, 0.542],
      [0.214, 0.422],
    ],
  },
  // Moon Hill — Upper-Left Summit Arch (frames upper-left quarter of circular Moon Hole)
  {
    id: 'l3_moon_crown_left',
    depthFactor: 0.84,
    thickness: 0.28,
    material: 'bronze',
    points: [
      [0.392, L3_MOON_CY - 0.004],
      [0.410, 0.688],
      [0.448, 0.768],
      [0.482, 0.820],
      [L3_MOON_CX + 0.004, 0.824],
      [L3_MOON_CX + 0.004, L3_MOON_CY + L3_MOON_RY],
      ...arcPoints(L3_MOON_CX, L3_MOON_CY, L3_MOON_RX, L3_MOON_RY, 90, 180, 10),
      [L3_MOON_CX - L3_MOON_RX, L3_MOON_CY - 0.004],
    ],
  },
  // Moon Hill — Upper-Right Summit Arch (frames upper-right quarter of circular Moon Hole)
  {
    id: 'l3_moon_crown_right',
    depthFactor: -0.64,
    thickness: 0.28,
    material: 'slate',
    points: [
      [L3_MOON_CX - 0.004, L3_MOON_CY + L3_MOON_RY],
      [L3_MOON_CX - 0.004, 0.824],
      [0.538, 0.812],
      [0.588, 0.728],
      [0.642, 0.642],
      [0.668, L3_MOON_CY - 0.004],
      [L3_MOON_CX + L3_MOON_RX, L3_MOON_CY - 0.004],
      ...arcPoints(L3_MOON_CX, L3_MOON_CY, L3_MOON_RX, L3_MOON_RY, 0, 90, 10),
    ],
  },
  // Moon Hill — Left Shoulder Peak & Lower-Left Cliff (frames lower-left quarter of Moon Hole)
  {
    id: 'l3_moon_flank_left',
    depthFactor: -0.46,
    thickness: 0.27,
    material: 'slate',
    points: [
      [0.264, 0.345],
      [0.304, 0.498],
      [0.338, 0.642],
      [0.368, 0.676],
      [0.402, 0.658],
      [0.402, L3_MOON_CY + 0.004],
      [L3_MOON_CX - L3_MOON_RX, L3_MOON_CY + 0.004],
      ...arcPoints(L3_MOON_CX, L3_MOON_CY, L3_MOON_RX, L3_MOON_RY, 180, 270, 10),
      [L3_MOON_CX + 0.004, 0.286],
      [0.345, 0.295],
    ],
  },
  // Moon Hill — Right Lower Precipice & Base (frames lower-right quarter of Moon Hole)
  {
    id: 'l3_moon_flank_right',
    depthFactor: 0.68,
    thickness: 0.27,
    material: 'bronze',
    points: [
      [L3_MOON_CX - 0.004, 0.286],
      [L3_MOON_CX - 0.004, L3_MOON_CY - L3_MOON_RY],
      ...arcPoints(L3_MOON_CX, L3_MOON_CY, L3_MOON_RX, L3_MOON_RY, 270, 360, 10),
      [L3_MOON_CX + L3_MOON_RX, L3_MOON_CY + 0.004],
      [0.668, L3_MOON_CY + 0.004],
      [0.696, 0.495],
      [0.734, 0.352],
      [0.652, 0.302],
    ],
  },
  // Far-right Yangshuo karst peaks
  {
    id: 'l3_far_right_peaks',
    depthFactor: 0.48,
    thickness: 0.21,
    material: 'slate',
    points: [
      [0.835, 0.422],
      [0.862, 0.562],
      [0.902, 0.598],
      [0.946, 0.654],
      [1.000, 0.678],
      [1.000, 0.422],
    ],
  },
];

// ============================================================================
// LEVEL 4: 《日月双辉》 杉湖 · 日月双塔
// Photo: Wikimedia Commons "89185-Guilin (49041005217).jpg"
// Crisp sunny blue-sky twin pagodas: 9-tier Sun Pagoda at cx=0.342 (v=0.095..0.968)
// and 7-tier Moon Pagoda at cx=0.752 (v=0.105..0.778), flanked by lakeside cypresses.
// ============================================================================
const LEVEL_4_PIECES: SilhouettePieceDef[] = [
  // Sun Pagoda lotus stone base & 1st grand pavilion eave (cx = 0.342)
  {
    id: 'l4_sun_base',
    depthFactor: -0.84,
    thickness: 0.26,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.236, 0.095],
      [0.236, 0.195],
      [0.220, 0.212],
      [0.268, 0.244],
      [0.416, 0.244],
      [0.464, 0.212],
      [0.448, 0.195],
      [0.448, 0.095],
    ],
  },
  // Sun Pagoda tiers 2–3
  {
    id: 'l4_sun_t2',
    depthFactor: 0.64,
    thickness: 0.23,
    material: 'bronze',
    bevelSize: 0.008,
    points: pagodaTier(0.342, 0.238, 0.308, 0.068, 0.104, 0.015),
  },
  {
    id: 'l4_sun_t3',
    depthFactor: -0.46,
    thickness: 0.23,
    material: 'slate',
    bevelSize: 0.008,
    points: pagodaTier(0.342, 0.300, 0.370, 0.065, 0.098, 0.015),
  },
  // Sun Pagoda tiers 4–5
  {
    id: 'l4_sun_t4',
    depthFactor: 0.86,
    thickness: 0.22,
    material: 'bronze',
    bevelSize: 0.008,
    points: pagodaTier(0.342, 0.362, 0.432, 0.062, 0.092, 0.014),
  },
  {
    id: 'l4_sun_t5',
    depthFactor: -0.72,
    thickness: 0.21,
    material: 'slate',
    bevelSize: 0.008,
    points: pagodaTier(0.342, 0.424, 0.494, 0.058, 0.086, 0.014),
  },
  // Sun Pagoda tiers 6–7
  {
    id: 'l4_sun_t6',
    depthFactor: 0.42,
    thickness: 0.21,
    material: 'bronze',
    bevelSize: 0.008,
    points: pagodaTier(0.342, 0.486, 0.556, 0.055, 0.081, 0.014),
  },
  {
    id: 'l4_sun_t7',
    depthFactor: -0.32,
    thickness: 0.20,
    material: 'slate',
    bevelSize: 0.008,
    points: pagodaTier(0.342, 0.548, 0.618, 0.052, 0.076, 0.014),
  },
  // Sun Pagoda tiers 8–9
  {
    id: 'l4_sun_t8',
    depthFactor: 0.74,
    thickness: 0.20,
    material: 'bronze',
    bevelSize: 0.008,
    points: pagodaTier(0.342, 0.610, 0.684, 0.049, 0.072, 0.014),
  },
  {
    id: 'l4_sun_t9',
    depthFactor: -0.60,
    thickness: 0.19,
    material: 'slate',
    bevelSize: 0.008,
    points: pagodaTier(0.342, 0.676, 0.752, 0.045, 0.067, 0.014),
  },
  // Sun Pagoda crown roof & soaring golden spire (v = 0.745..0.968)
  {
    id: 'l4_sun_crown',
    depthFactor: 0.52,
    thickness: 0.18,
    material: 'bronze',
    bevelSize: 0.007,
    points: [
      [0.298, 0.745],
      [0.280, 0.785],
      [0.326, 0.808],
      [0.336, 0.835],
      [0.342, 0.968],
      [0.348, 0.835],
      [0.358, 0.808],
      [0.404, 0.785],
      [0.386, 0.745],
    ],
  },
  // Moon Pagoda lakeside foliage base & tiers 1–2 (cx = 0.752)
  {
    id: 'l4_moon_base_trees',
    depthFactor: 0.48,
    thickness: 0.19,
    material: 'slate',
    points: [
      [0.686, 0.105],
      [0.686, 0.265],
      [0.822, 0.265],
      [0.822, 0.105],
    ],
  },
  {
    id: 'l4_moon_t1',
    depthFactor: -0.58,
    thickness: 0.23,
    material: 'slate',
    bevelSize: 0.008,
    points: pagodaTier(0.752, 0.255, 0.345, 0.056, 0.084, 0.014),
  },
  {
    id: 'l4_moon_t2',
    depthFactor: 0.80,
    thickness: 0.22,
    material: 'bronze',
    bevelSize: 0.008,
    points: pagodaTier(0.752, 0.338, 0.415, 0.053, 0.080, 0.014),
  },
  // Moon Pagoda tiers 3–4
  {
    id: 'l4_moon_t3',
    depthFactor: -0.36,
    thickness: 0.21,
    material: 'slate',
    bevelSize: 0.008,
    points: pagodaTier(0.752, 0.408, 0.482, 0.050, 0.076, 0.014),
  },
  {
    id: 'l4_moon_t4',
    depthFactor: 0.30,
    thickness: 0.20,
    material: 'bronze',
    bevelSize: 0.008,
    points: pagodaTier(0.752, 0.475, 0.548, 0.048, 0.073, 0.014),
  },
  // Moon Pagoda tiers 5–6 & crown spire (v = 0.540..0.778)
  {
    id: 'l4_moon_t5',
    depthFactor: -0.90,
    thickness: 0.19,
    material: 'slate',
    bevelSize: 0.008,
    points: pagodaTier(0.752, 0.540, 0.614, 0.046, 0.070, 0.014),
  },
  {
    id: 'l4_moon_crown',
    depthFactor: 0.90,
    thickness: 0.18,
    material: 'bronze',
    bevelSize: 0.007,
    points: [
      [0.708, 0.606],
      [0.684, 0.638],
      [0.735, 0.668],
      [0.746, 0.692],
      [0.752, 0.778],
      [0.758, 0.692],
      [0.769, 0.668],
      [0.820, 0.638],
      [0.796, 0.606],
    ],
  },
  // Lakeside cypress treeline between & beside the pagodas
  {
    id: 'l4_cypress_mid',
    depthFactor: -0.94,
    thickness: 0.18,
    material: 'slate',
    points: [
      [0.455, 0.105],
      [0.460, 0.310],
      [0.485, 0.375],
      [0.505, 0.335],
      [0.540, 0.395],
      [0.575, 0.405],
      [0.592, 0.445],
      [0.612, 0.375],
      [0.638, 0.432],
      [0.668, 0.415],
      [0.692, 0.280],
      [0.692, 0.105],
    ],
  },
  {
    id: 'l4_trees_right',
    depthFactor: 0.56,
    thickness: 0.18,
    material: 'slate',
    points: [
      [0.818, 0.105],
      [0.822, 0.425],
      [0.835, 0.495],
      [0.860, 0.425],
      [0.885, 0.488],
      [0.916, 0.465],
      [0.948, 0.518],
      [0.970, 0.445],
      [1.000, 0.455],
      [1.000, 0.105],
    ],
  },
];

// ============================================================================
// LEVEL 5: 《登楼望江》 漓江 · 逍遥楼
// Photo: Wikimedia Commons "桂林逍遥楼.jpg" (CC0)
// Majestic centered 3-tier Tang flying-eave Xiaoyao Tower (cx=0.475) rising
// above the stone city rampart wall (v=0.06..0.335) up to spire v=0.928.
// ============================================================================
const LEVEL_5_PIECES: SilhouettePieceDef[] = [
  // Left stone city rampart & bonsai garden edge
  {
    id: 'l5_wall_left',
    depthFactor: -0.84,
    thickness: 0.28,
    material: 'slate',
    points: [
      [0.042, 0.055],
      [0.050, 0.352],
      [0.348, 0.352],
      [0.348, 0.055],
    ],
  },
  // Center stone city rampart wall beneath Xiaoyao Tower
  {
    id: 'l5_wall_center',
    depthFactor: 0.58,
    thickness: 0.28,
    material: 'slate',
    points: [
      [0.338, 0.055],
      [0.338, 0.355],
      [0.648, 0.355],
      [0.648, 0.055],
    ],
  },
  // Right stone city wall & sculpted garden trees
  {
    id: 'l5_wall_right',
    depthFactor: -0.66,
    thickness: 0.26,
    material: 'slate',
    points: [
      [0.638, 0.055],
      [0.638, 0.335],
      [0.795, 0.335],
      [0.818, 0.398],
      [0.870, 0.402],
      [0.925, 0.392],
      [1.000, 0.392],
      [1.000, 0.055],
    ],
  },
  // 1st floor Tang timber hall
  {
    id: 'l5_hall_tier1',
    depthFactor: 0.80,
    thickness: 0.25,
    material: 'bronze',
    points: [
      [0.258, 0.345],
      [0.258, 0.468],
      [0.678, 0.468],
      [0.678, 0.345],
    ],
  },
  // 1st grand sweeping Tang flying eave + central porch gable (下层重檐抱厦)
  {
    id: 'l5_eave_tier1',
    depthFactor: -0.44,
    thickness: 0.23,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.205, 0.512],
      [0.245, 0.432],
      [0.686, 0.432],
      [0.716, 0.478],
      [0.702, 0.526],
      [0.635, 0.506],
      [0.578, 0.542],
      [0.540, 0.522],
      [0.456, 0.562],
      [0.376, 0.522],
      [0.335, 0.542],
      [0.278, 0.505],
    ],
  },
  // 2nd floor viewing gallery hall
  {
    id: 'l5_hall_tier2',
    depthFactor: 0.42,
    thickness: 0.24,
    material: 'bronze',
    points: [
      [0.322, 0.532],
      [0.322, 0.658],
      [0.625, 0.658],
      [0.625, 0.532],
    ],
  },
  // 2nd grand sweeping flying eave (中层重檐)
  {
    id: 'l5_eave_tier2',
    depthFactor: -0.90,
    thickness: 0.22,
    material: 'slate',
    bevelSize: 0.009,
    points: [
      [0.268, 0.748],
      [0.312, 0.648],
      [0.630, 0.648],
      [0.656, 0.752],
      [0.605, 0.734],
      [0.326, 0.734],
    ],
  },
  // 3rd floor top hall & sweeping upper eave
  {
    id: 'l5_eave_tier3',
    depthFactor: 0.92,
    thickness: 0.22,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.305, 0.838],
      [0.332, 0.728],
      [0.614, 0.728],
      [0.626, 0.842],
      [0.568, 0.816],
      [0.365, 0.816],
    ],
  },
  // Top Tang hip-and-gable roof crest, twin Chiwen & spire (v=0.805..0.928)
  {
    id: 'l5_roof_crown',
    depthFactor: -0.28,
    thickness: 0.20,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.375, 0.808],
      [0.415, 0.835],
      [0.424, 0.860],
      [0.436, 0.855],
      [0.474, 0.908],
      [0.476, 0.930],
      [0.480, 0.908],
      [0.518, 0.852],
      [0.530, 0.862],
      [0.542, 0.835],
      [0.572, 0.808],
    ],
  },
  // Left adjacent antique building silhouette
  {
    id: 'l5_left_building',
    depthFactor: 0.68,
    thickness: 0.20,
    material: 'slate',
    points: [
      [0.025, 0.345],
      [0.032, 0.455],
      [0.155, 0.455],
      [0.242, 0.392],
      [0.242, 0.345],
    ],
  },
];

// ============================================================================
// LEVEL 6: 《巷陌古韵》 桂林 · 东西巷
// Photo: Wikimedia Commons "桂林东西巷.jpg" (CC0)
// Iconic 4-pillar grand "東西巷" stone Paifang archway with wide open central
// portal (u=0.275..0.628, v=0.02..0.635), side portals, beams & central plaque.
// ============================================================================
const LEVEL_6_PIECES: SilhouettePieceDef[] = [
  // Far-left historic overhanging eave wall
  {
    id: 'l6_left_alley_wall',
    depthFactor: 0.82,
    thickness: 0.22,
    material: 'slate',
    points: [
      [0.000, 0.020],
      [0.000, 0.715],
      [0.056, 0.695],
      [0.060, 0.020],
    ],
  },
  // Outer Left Paifang Stone Pillar & Carved Plinth
  {
    id: 'l6_pillar_outer_left',
    depthFactor: -0.86,
    thickness: 0.24,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.005, 0.020],
      [0.005, 0.125],
      [0.035, 0.145],
      [0.062, 0.285],
      [0.072, 0.778],
      [0.132, 0.778],
      [0.132, 0.285],
      [0.145, 0.135],
      [0.150, 0.020],
    ],
  },
  // Inner Left Tall Main Paifang Pillar & Plinth (rises to v=0.978!)
  {
    id: 'l6_pillar_inner_left',
    depthFactor: 0.56,
    thickness: 0.26,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.158, 0.020],
      [0.158, 0.142],
      [0.192, 0.165],
      [0.214, 0.305],
      [0.216, 0.978],
      [0.272, 0.978],
      [0.270, 0.148],
      [0.288, 0.135],
      [0.288, 0.020],
    ],
  },
  // Inner Right Tall Main Paifang Pillar & Plinth (rises to v=0.985!)
  {
    id: 'l6_pillar_inner_right',
    depthFactor: -0.58,
    thickness: 0.26,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.625, 0.020],
      [0.625, 0.145],
      [0.642, 0.165],
      [0.632, 0.985],
      [0.684, 0.985],
      [0.698, 0.305],
      [0.718, 0.145],
      [0.726, 0.020],
    ],
  },
  // Outer Right Paifang Stone Pillar & Carved Plinth
  {
    id: 'l6_pillar_outer_right',
    depthFactor: 0.88,
    thickness: 0.24,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.762, 0.020],
      [0.762, 0.140],
      [0.785, 0.295],
      [0.772, 0.792],
      [0.832, 0.792],
      [0.850, 0.280],
      [0.885, 0.135],
      [0.890, 0.020],
    ],
  },
  // Top Main Stone Lintel Beam (above "東西巷" plaque)
  {
    id: 'l6_top_lintel',
    depthFactor: -0.34,
    thickness: 0.22,
    material: 'slate',
    bevelSize: 0.008,
    points: [
      [0.190, 0.848],
      [0.190, 0.916],
      [0.708, 0.922],
      [0.708, 0.854],
    ],
  },
  // Center Carved Wooden "東西巷" Plaque
  {
    id: 'l6_center_plaque',
    depthFactor: 0.94,
    thickness: 0.20,
    material: 'bronze',
    bevelSize: 0.007,
    points: [
      [0.360, 0.735],
      [0.360, 0.845],
      [0.538, 0.845],
      [0.538, 0.735],
    ],
  },
  // Middle Full-Span Stone Crossbeam (spanning all 4 pillars)
  {
    id: 'l6_mid_crossbeam',
    depthFactor: -0.74,
    thickness: 0.23,
    material: 'bronze',
    bevelSize: 0.008,
    points: [
      [0.048, 0.642],
      [0.048, 0.728],
      [0.850, 0.742],
      [0.850, 0.654],
    ],
  },
  // Left Lower Side Crossbeam
  {
    id: 'l6_lower_beam_left',
    depthFactor: 0.36,
    thickness: 0.21,
    material: 'slate',
    bevelSize: 0.007,
    points: [
      [0.042, 0.525],
      [0.042, 0.592],
      [0.245, 0.592],
      [0.245, 0.525],
    ],
  },
  // Right Lower Side Crossbeam
  {
    id: 'l6_lower_beam_right',
    depthFactor: -0.42,
    thickness: 0.21,
    material: 'slate',
    bevelSize: 0.007,
    points: [
      [0.655, 0.530],
      [0.655, 0.598],
      [0.860, 0.598],
      [0.860, 0.530],
    ],
  },
  // Right Ming-Qing grey-brick corner building
  {
    id: 'l6_right_brick_building',
    depthFactor: 0.62,
    thickness: 0.24,
    material: 'slate',
    points: [
      [0.835, 0.020],
      [0.835, 1.000],
      [1.000, 1.000],
      [1.000, 0.020],
    ],
  },
];

// ============================================================================
// LEVEL 7: 《榕门系舟》 榕湖 · 古南门
// Photo: Wikimedia Commons "桂林古南门 20210705.jpg" (CC0)
// Bright sunny view of Guilin Ancient South Gate: stone city rampart with
// semicircular gate arch at cx=0.530, upturned tile-roof gatehouse pavilion
// (u=0.298..0.808), left wing pavilion, and ancient banyan tree on the right.
// ============================================================================
const L7_ARCH_CX = 0.530;
const L7_ARCH_CY = 0.268;
const L7_ARCH_RX = 0.058;
const L7_ARCH_RY = 0.114;

const LEVEL_7_PIECES: SilhouettePieceDef[] = [
  // Left stone rampart wall
  {
    id: 'l7_wall_left',
    depthFactor: -0.84,
    thickness: 0.26,
    material: 'slate',
    points: [
      [0.000, 0.155],
      [0.000, 0.498],
      [0.260, 0.498],
      [0.260, 0.155],
    ],
  },
  // Left gate pier flanking semicircular Ancient South Gate archway
  {
    id: 'l7_gate_pier_left',
    depthFactor: 0.58,
    thickness: 0.27,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.248, 0.155],
      [0.248, 0.498],
      [0.422, 0.506],
      [0.478, 0.506],
      [0.478, 0.312],
      ...arcPoints(L7_ARCH_CX, L7_ARCH_CY, L7_ARCH_RX, L7_ARCH_RY, 145, 180, 5),
      [0.472, 0.155],
    ],
  },
  // Arched Gate Lintel ("古南门" stone plaque above arch)
  {
    id: 'l7_gate_arch_lintel',
    depthFactor: -0.44,
    thickness: 0.25,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.472, 0.305],
      [0.472, 0.508],
      [0.588, 0.508],
      [0.588, 0.305],
      ...arcPoints(L7_ARCH_CX, L7_ARCH_CY, L7_ARCH_RX, L7_ARCH_RY, 30, 150, 12),
    ],
  },
  // Right gate pier & curved city rampart bastion
  {
    id: 'l7_gate_pier_right',
    depthFactor: 0.84,
    thickness: 0.27,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.580, 0.312],
      [0.580, 0.506],
      [0.838, 0.495],
      [0.865, 0.155],
      [0.588, 0.155],
      [0.588, 0.268],
      ...arcPoints(L7_ARCH_CX, L7_ARCH_CY, L7_ARCH_RX, L7_ARCH_RY, 0, 35, 5),
    ],
  },
  // Left Wing Pavilion & Pitched Tile Roof
  {
    id: 'l7_left_wing_pavilion',
    depthFactor: 0.36,
    thickness: 0.22,
    material: 'slate',
    points: [
      [0.000, 0.490],
      [0.000, 0.630],
      [0.108, 0.666],
      [0.255, 0.664],
      [0.295, 0.595],
      [0.342, 0.585],
      [0.342, 0.490],
    ],
  },
  // Main Gatehouse Colonnade Hall ("榕树楼")
  {
    id: 'l7_main_hall',
    depthFactor: -0.68,
    thickness: 0.24,
    material: 'bronze',
    points: [
      [0.335, 0.495],
      [0.335, 0.655],
      [0.758, 0.655],
      [0.758, 0.495],
    ],
  },
  // Grand Upturned Tile-Roof Gatehouse Canopy (u=0.298..0.808, v=0.64..0.758)
  {
    id: 'l7_gatehouse_roof',
    depthFactor: 0.92,
    thickness: 0.22,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.298, 0.712],
      [0.310, 0.652],
      [0.785, 0.652],
      [0.808, 0.718],
      [0.742, 0.704],
      [0.700, 0.704],
      [0.674, 0.756],
      [0.658, 0.738],
      [0.422, 0.738],
      [0.405, 0.756],
      [0.382, 0.704],
      [0.345, 0.704],
    ],
  },
  // Ancient Banyan Tree Framing the Right Side of Gu Nanmen
  {
    id: 'l7_right_banyan_upper',
    depthFactor: -0.90,
    thickness: 0.22,
    material: 'slate',
    points: [
      [0.768, 0.490],
      [0.768, 0.702],
      [0.835, 0.692],
      [0.885, 0.648],
      [0.925, 0.765],
      [0.972, 0.798],
      [1.000, 0.798],
      [1.000, 0.485],
    ],
  },
  {
    id: 'l7_right_banyan_lower',
    depthFactor: 0.44,
    thickness: 0.21,
    material: 'slate',
    points: [
      [0.840, 0.280],
      [0.840, 0.500],
      [1.000, 0.500],
      [1.000, 0.265],
    ],
  },
];

// ============================================================================
// ============================================================================
// LEVEL 8: 《驼峰卧翠》 七星公园 · 骆驼山 (Camel Hill — Iconic Two-Humped Silhouette)
// Pure 3D volumetric silhouette: unmistakable camel head & curved neck on the left,
// two sculpted karst humps across center, and natural stone tail arch on the right.
// ============================================================================
const LEVEL_8_PIECES: SilhouettePieceDef[] = [
  // Left camel head, snout, crown & raised curved neck (u=0.180..0.335)
  {
    id: 'l8_camel_head_neck',
    depthFactor: 0.86,
    thickness: 0.26,
    material: 'bronze',
    points: [
      [0.184, 0.260],
      [0.206, 0.388],
      [0.224, 0.488],
      [0.226, 0.560],
      [0.214, 0.592],
      [0.186, 0.598],
      [0.181, 0.622],
      [0.194, 0.656],
      [0.226, 0.664],
      [0.246, 0.686],
      [0.280, 0.682],
      [0.298, 0.648],
      [0.310, 0.592],
      [0.304, 0.526],
      [0.332, 0.496],
      [0.336, 0.260],
    ],
  },
  // Front camel hump & left-center torso (u=0.324..0.562)
  {
    id: 'l8_front_hump',
    depthFactor: -0.74,
    thickness: 0.28,
    material: 'slate',
    points: [
      [0.324, 0.260],
      [0.324, 0.500],
      [0.354, 0.548],
      [0.386, 0.622],
      [0.422, 0.692],
      [0.452, 0.710],
      [0.486, 0.696],
      [0.520, 0.625],
      [0.556, 0.552],
      [0.562, 0.260],
    ],
  },
  // Rear camel hump rising cleanly from central saddle dip (u=0.552..0.752)
  {
    id: 'l8_rear_hump',
    depthFactor: 0.68,
    thickness: 0.29,
    material: 'bronze',
    points: [
      [0.552, 0.260],
      [0.552, 0.550],
      [0.588, 0.586],
      [0.618, 0.652],
      [0.648, 0.708],
      [0.684, 0.696],
      [0.720, 0.638],
      [0.746, 0.576],
      [0.752, 0.260],
    ],
  },
  // Camel rear rump & iconic curved stone tail arch on the right (u=0.742..0.838)
  {
    id: 'l8_camel_rump_tail',
    depthFactor: -0.52,
    thickness: 0.25,
    material: 'slate',
    points: [
      [0.742, 0.260],
      [0.742, 0.580],
      [0.785, 0.540],
      [0.818, 0.488],
      [0.834, 0.420],
      [0.836, 0.345],
      [0.822, 0.345],
      [0.820, 0.402],
      [0.806, 0.428],
      [0.800, 0.372],
      [0.810, 0.260],
    ],
  },
  // Low Seven Star Park willow grove framing the left meadow base
  {
    id: 'l8_park_grove_left',
    depthFactor: -0.34,
    thickness: 0.20,
    material: 'slate',
    points: [
      [0.000, 0.235],
      [0.000, 0.325],
      [0.052, 0.338],
      [0.112, 0.312],
      [0.168, 0.328],
      [0.194, 0.235],
    ],
  },
  // Low Seven Star Park lakeside trees framing the right meadow base
  {
    id: 'l8_park_grove_right',
    depthFactor: 0.42,
    thickness: 0.20,
    material: 'slate',
    points: [
      [0.804, 0.235],
      [0.832, 0.328],
      [0.888, 0.305],
      [0.946, 0.334],
      [1.000, 0.352],
      [1.000, 0.235],
    ],
  },
];

// ============================================================================
// LEVEL 9: 《王城雄风》 王城 · 靖江王府
// Photo: Wikimedia Commons "Jingjiang Princes City 89789-Guilin (49040802801).jpg"
// Symmetrical grand golden Chengyun Gate (承运门) with semicircular central arch
// at cx=0.466, cy=0.420, rx=0.068, ry=0.132, tiered flying-eave dark tile roofs,
// wing pavilions, and lush palace trees.
// ============================================================================
const L9_ARCH_CX = 0.466;
const L9_ARCH_CY = 0.420;
const L9_ARCH_RX = 0.068;
const L9_ARCH_RY = 0.132;

const LEVEL_9_PIECES: SilhouettePieceDef[] = [
  // Left palace courtyard trees & side hall wing
  {
    id: 'l9_left_wing_trees',
    depthFactor: -0.84,
    thickness: 0.24,
    material: 'slate',
    points: [
      [0.000, 0.265],
      [0.000, 0.815],
      [0.048, 0.775],
      [0.068, 0.618],
      [0.140, 0.655],
      [0.248, 0.655],
      [0.292, 0.620],
      [0.292, 0.265],
    ],
  },
  // Left main gate pier flanking central semicircular archway
  {
    id: 'l9_gate_pier_left',
    depthFactor: 0.62,
    thickness: 0.27,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.282, 0.265],
      [0.282, 0.655],
      [0.348, 0.655],
      [0.348, 0.758],
      [0.412, 0.758],
      [0.412, 0.490],
      ...arcPoints(L9_ARCH_CX, L9_ARCH_CY, L9_ARCH_RX, L9_ARCH_RY, 145, 180, 5),
      [0.398, 0.265],
    ],
  },
  // Central Archway Lintel & Upper Facade Wall
  {
    id: 'l9_gate_arch_lintel',
    depthFactor: -0.44,
    thickness: 0.26,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.404, 0.485],
      [0.404, 0.760],
      [0.530, 0.760],
      [0.530, 0.485],
      ...arcPoints(L9_ARCH_CX, L9_ARCH_CY, L9_ARCH_RX, L9_ARCH_RY, 30, 150, 12),
    ],
  },
  // Right main gate pier flanking central semicircular archway
  {
    id: 'l9_gate_pier_right',
    depthFactor: 0.86,
    thickness: 0.27,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.522, 0.490],
      [0.522, 0.758],
      [0.605, 0.758],
      [0.605, 0.655],
      [0.655, 0.655],
      [0.655, 0.265],
      [0.534, 0.265],
      [0.534, 0.420],
      ...arcPoints(L9_ARCH_CX, L9_ARCH_CY, L9_ARCH_RX, L9_ARCH_RY, 0, 35, 5),
    ],
  },
  // Left Secondary Sweeping Flying-Eave Gable Roof
  {
    id: 'l9_left_secondary_eave',
    depthFactor: -0.70,
    thickness: 0.22,
    material: 'slate',
    bevelSize: 0.008,
    points: [
      [0.252, 0.678],
      [0.270, 0.630],
      [0.398, 0.630],
      [0.398, 0.680],
      [0.332, 0.710],
      [0.295, 0.682],
    ],
  },
  // Right Secondary Sweeping Flying-Eave Gable Roof
  {
    id: 'l9_right_secondary_eave',
    depthFactor: 0.44,
    thickness: 0.22,
    material: 'slate',
    bevelSize: 0.008,
    points: [
      [0.520, 0.680],
      [0.520, 0.630],
      [0.668, 0.630],
      [0.682, 0.678],
      [0.638, 0.682],
      [0.598, 0.710],
    ],
  },
  // Grand Upper Gatehouse Tiered Roof & Twin Ridge Finials (v=0.75..0.90)
  {
    id: 'l9_top_grand_roof',
    depthFactor: -0.92,
    thickness: 0.23,
    material: 'bronze',
    bevelSize: 0.009,
    points: [
      [0.302, 0.798],
      [0.312, 0.752],
      [0.628, 0.752],
      [0.635, 0.802],
      [0.602, 0.795],
      [0.594, 0.896],
      [0.576, 0.872],
      [0.394, 0.872],
      [0.376, 0.894],
      [0.354, 0.798],
    ],
  },
  // Right side hall roof & towering lush palace garden canopy
  {
    id: 'l9_right_wing_trees',
    depthFactor: 0.74,
    thickness: 0.24,
    material: 'slate',
    points: [
      [0.648, 0.265],
      [0.648, 0.785],
      [0.745, 0.832],
      [0.848, 0.830],
      [0.935, 0.798],
      [1.000, 0.735],
      [1.000, 0.265],
    ],
  },
];

// ============================================================================
// LEVEL 10: 《满月浮桥》 遇龙河 · 富里桥
// Photo: Wikimedia Commons "Fuli Bridge, China (49958950223).jpg" (CC BY-SA 2.0)
// Iconic mossy single-arch stone Fuli Bridge (arch cx=0.478, cy=0.300, rx=0.212,
// ry=0.352), lush riverside trees on both banks, and sharp Yangshuo karst cone
// peak rising straight above the bridge arch at u=0.598, v=0.960.
// ============================================================================
const L10_ARCH_CX = 0.478;
const L10_ARCH_CY = 0.300;
const L10_ARCH_RX = 0.212;
const L10_ARCH_RY = 0.352;

const LEVEL_10_PIECES: SilhouettePieceDef[] = [
  // Left riverbank foliage & tall framing canopy (outer left)
  {
    id: 'l10_left_trees_outer',
    depthFactor: -0.86,
    thickness: 0.26,
    material: 'slate',
    points: [
      [0.000, 0.215],
      [0.000, 0.835],
      [0.056, 0.922],
      [0.145, 0.972],
      [0.236, 0.942],
      [0.278, 0.875],
      [0.278, 0.245],
      [0.155, 0.215],
    ],
  },
  // Left stone bridge ramp & overhanging mossy tree boughs
  {
    id: 'l10_bridge_left_ramp',
    depthFactor: 0.64,
    thickness: 0.25,
    material: 'bronze',
    bevelSize: 0.01,
    points: [
      [0.266, 0.300],
      [0.266, 0.865],
      [0.356, 0.912],
      [0.415, 0.832],
      [0.388, 0.722],
      [0.388, 0.620],
      ...arcPoints(L10_ARCH_CX, L10_ARCH_CY, L10_ARCH_RX, L10_ARCH_RY, 115, 180, 10),
    ],
  },
  // Iconic Semicircular Ming Stone Arch Crown (富里桥主石拱)
  {
    id: 'l10_bridge_arch_crown',
    depthFactor: -0.46,
    thickness: 0.24,
    material: 'bronze',
    bevelSize: 0.01,
    points: [
      [0.376, 0.618],
      [0.376, 0.724],
      [0.576, 0.724],
      [0.626, 0.692],
      [0.626, 0.555],
      ...arcPoints(L10_ARCH_CX, L10_ARCH_CY, L10_ARCH_RX, L10_ARCH_RY, 46, 118, 12),
    ],
  },
  // Right stone bridge abutment curving down to Yulong River
  {
    id: 'l10_bridge_right_abutment',
    depthFactor: 0.88,
    thickness: 0.25,
    material: 'bronze',
    bevelSize: 0.01,
    points: [
      [0.612, 0.562],
      [0.612, 0.715],
      [0.775, 0.715],
      [0.775, 0.250],
      [0.690, 0.250],
      [0.690, 0.300],
      ...arcPoints(L10_ARCH_CX, L10_ARCH_CY, L10_ARCH_RX, L10_ARCH_RY, 0, 50, 9),
    ],
  },
  // Iconic Yangshuo Karst Peak rising straight above Fuli Bridge (v=0.72..0.96)
  {
    id: 'l10_karst_peak_left',
    depthFactor: -0.74,
    thickness: 0.21,
    material: 'slate',
    points: [
      [0.398, 0.718],
      [0.415, 0.855],
      [0.450, 0.906],
      [0.496, 0.892],
      [0.525, 0.875],
      [0.525, 0.718],
    ],
  },
  {
    id: 'l10_karst_peak_apex',
    depthFactor: 0.42,
    thickness: 0.22,
    material: 'bronze',
    points: [
      [0.515, 0.718],
      [0.515, 0.878],
      [0.564, 0.924],
      [0.598, 0.960],
      [0.635, 0.895],
      [0.652, 0.718],
    ],
  },
  // Right massive camphor canopy & emerald riverbank
  {
    id: 'l10_right_canopy_upper',
    depthFactor: -0.32,
    thickness: 0.25,
    material: 'slate',
    points: [
      [0.610, 0.690],
      [0.638, 0.885],
      [0.698, 1.000],
      [1.000, 1.000],
      [1.000, 0.655],
    ],
  },
  {
    id: 'l10_right_bank_lower',
    depthFactor: 0.76,
    thickness: 0.26,
    material: 'slate',
    points: [
      [0.762, 0.245],
      [0.762, 0.675],
      [1.000, 0.675],
      [1.000, 0.205],
      [0.885, 0.205],
    ],
  },
  // Bamboo raft with riverside umbrellas resting beneath the stone arch
  {
    id: 'l10_river_raft',
    depthFactor: -0.92,
    thickness: 0.16,
    material: 'bronze',
    bevelSize: 0.006,
    points: [
      [0.506, 0.268],
      [0.688, 0.268],
      [0.685, 0.292],
      [0.638, 0.295],
      [0.632, 0.365],
      [0.592, 0.382],
      [0.562, 0.358],
      [0.565, 0.292],
      [0.506, 0.285],
    ],
  },
];

interface RawLevelSeed {
  id: number;
  chapter: string;
  title: string;
  location: string;
  poem: string;
  poemAuthor: string;
  description: string;
  controlMode: ControlMode;
  difficultyTier: DifficultyTier;
  mechanicTag: string;
  initialEulerDeg: [number, number, number];
  initialLayer2Deg?: number;
  layer2SourceIds?: string[];
  lightRule?: LightTiltRule;
  dualLayerRule?: DualLayerRule;
  hintLimit: number;
  illustrationAsset: string;
  inkBackdropAsset?: string;
  hintText: string;
  rawPieces: SilhouettePieceDef[];
}

export function computeCompensatedTolerance(
  baseToleranceDeg: number,
  extraDimCount: number
): number {
  const compensation = Math.min(1.2, Math.max(0, extraDimCount) * 0.5);
  return Number((baseToleranceDeg + compensation).toFixed(2));
}

function buildLevel(seed: RawLevelSeed): LevelConfig {
  const spec = DIFFICULTY_SPECS[seed.difficultyTier];
  const fractured = fractureLevelPieces(
    seed.id,
    seed.rawPieces,
    seed.difficultyTier,
    seed.layer2SourceIds
  );

  const judgmentVariables: string[] = ['主视角(2DOF)'];
  let extraDimCount = 0;

  if (seed.controlMode === 'FULL_3DOF') {
    judgmentVariables.push('面内滚转');
    extraDimCount += 1;
  }
  if (seed.controlMode === 'DUAL_LAYER') {
    judgmentVariables.push(
      seed.dualLayerRule?.requireSimultaneousLock ? '副影(同帧合契)' : '副影'
    );
    extraDimCount += 1;
  }
  if (seed.lightRule?.enabled) {
    judgmentVariables.push('月灯仰角');
    extraDimCount += 1;
  }

  const toleranceDeg = computeCompensatedTolerance(spec.toleranceDeg, extraDimCount);

  return {
    id: seed.id,
    chapter: seed.chapter,
    title: seed.title,
    location: seed.location,
    poem: seed.poem,
    poemAuthor: seed.poemAuthor,
    description: seed.description,
    controlMode: seed.controlMode,
    difficultyTier: seed.difficultyTier,
    difficultyLabel: spec.label,
    difficultyShortLabel: spec.shortLabel,
    difficultyRank: spec.rank,
    baseToleranceDeg: spec.toleranceDeg,
    toleranceDeg,
    judgmentVariables,
    extraDimCount,
    mechanicTag: seed.mechanicTag,
    pieceCount: fractured.totalShardCount,
    depthSpread: spec.depthSpread,
    speedrunSec: spec.speedrunSec,
    star3Sec: spec.star3Sec,
    star2Sec: spec.star2Sec,
    initialEulerDeg: seed.initialEulerDeg,
    initialLayer2Deg: seed.initialLayer2Deg,
    lightRule: seed.lightRule,
    dualLayerRule: seed.dualLayerRule,
    hintRule: {
      hintLimit: seed.hintLimit,
      revealDurationSec: 2.0,
      icebreakerThresholdDeg: 45,
      maxIcebreakerNudgeDeg: 12,
      floorMarginDeg: 2.0,
    },
    illustrationAsset: seed.illustrationAsset,
    inkBackdropAsset: seed.inkBackdropAsset,
    hintText: seed.hintText,
    pieces: fractured.pieces,
    layer2Pieces: fractured.layer2Pieces,
    silhouettePieces: seed.rawPieces,
  };
}

export const LEVELS: LevelConfig[] = [
  buildLevel({
    id: 0,
    chapter: '序章',
    title: '漓江初影',
    location: '漓江 · 兴坪渔火',
    poem: '孤舟蓑笠翁，独钓寒江雪。一篙撑破镜，烟波入画来。',
    poemAuthor: '漓江行舟引咏',
    description: '新手引导序章：薄暮下的漓江水波如镜，渔翁立于竹筏撒网，远处喀斯特峰峦层叠，由此开启寻影之旅。',
    controlMode: 'SINGLE_2DOF',
    difficultyTier: 'TUTORIAL',
    mechanicTag: '双轴基础',
    initialEulerDeg: [16, -46, 0],
    hintLimit: 3,
    illustrationAsset: illus00,
    inkBackdropAsset: inkBg00,
    hintText: '新手引导 · 按住画布左右/上下拖拽旋转浮石（或按方向键微调），令群峰与竹筏剪影在卷轴上重合',
    rawPieces: LEVEL_0_PIECES,
  }),
  buildLevel({
    id: 1,
    chapter: '第一关',
    title: '水月洞天',
    location: '桂林 · 象鼻山',
    poem: '水底有明月，水上明月浮。水流月不去，月去水还流。',
    poemAuthor: '宋 · 蓟北处士《和水月洞韵》',
    description: '漓江与桃花江汇流之处，山形酷似巨象伸鼻汲饮江水，鼻身之间天然拱洞如半轮明月映入碧波。',
    controlMode: 'SINGLE_2DOF',
    difficultyTier: 'NOVICE',
    mechanicTag: '双轴独立',
    initialEulerDeg: [48, -72, 0],
    hintLimit: 3,
    illustrationAsset: illus01,
    inkBackdropAsset: inkBg01,
    hintText: '入门双轴 · 拖拽旋转浮石（方向键 / WASD 微调），令散落碎影在宣纸上归位成画',
    rawPieces: LEVEL_1_PIECES,
  }),
  buildLevel({
    id: 2,
    chapter: '第二关',
    title: '斜阳映峰',
    location: '漓江 · 兴坪佳境',
    poem: '江作青罗带，山如碧玉篸。',
    poemAuthor: '唐 · 韩愈《送桂州严大夫》',
    description: '初识「月灯仰角」：兴坪群峰主影已近正位，然暮色斜照导致前后山峦投影上下错位，轻拨左侧「月灯仰角」令诸峰影齐平。',
    controlMode: 'SINGLE_2DOF',
    difficultyTier: 'NOVICE',
    mechanicTag: '灯角引入',
    initialEulerDeg: [-9, 13, 0],
    lightRule: {
      enabled: true,
      initialTiltY: 0.56,
      targetTiltY: -0.18,
      scaleDeg: 28,
      mood: 'dusk',
    },
    hintLimit: 3,
    illustrationAsset: illus02,
    inkBackdropAsset: inkBg02,
    hintText: '灯角引入 · 先微调主视角，再拖动左侧「月灯仰角」（或 [ / ]、Alt+拖拽）改变光源俯仰，令错位山影上下合拢',
    rawPieces: LEVEL_2_PIECES,
  }),
  buildLevel({
    id: 3,
    chapter: '第三关',
    title: '明月穿峰',
    location: '阳朔 · 月亮山',
    poem: '山峰凿破一轮月，晴空透碧照田畴。',
    poemAuthor: '阳朔十里画廊题咏',
    description: '阳朔奇峰拔地而起，山腹之中天然贯穿一轮浑圆石拱明月洞；需先定山势朝向，再调月灯仰角令明月拱洞合拢成圆。',
    controlMode: 'SINGLE_2DOF',
    difficultyTier: 'ADEPT',
    mechanicTag: '双轴＋灯角',
    initialEulerDeg: [56, -96, 0],
    lightRule: {
      enabled: true,
      initialTiltY: -0.52,
      targetTiltY: 0.20,
      scaleDeg: 28,
      mood: 'moonlit',
    },
    hintLimit: 3,
    illustrationAsset: illus03,
    inkBackdropAsset: inkBg03,
    hintText: '灯角练习 · 旋石对齐山体主影后，再拨「月灯仰角」（[ / ] 或 Alt+拖拽）使中空明月洞严丝合圆',
    rawPieces: LEVEL_3_PIECES,
  }),
  buildLevel({
    id: 4,
    chapter: '第四关',
    title: '穿梁入巷',
    location: '桂林 · 东西巷',
    poem: '青砖黛瓦马头墙，回廊挂落花格窗。',
    poemAuthor: '桂林古城旧韵',
    description: '初识「同帧合契」：牌坊石柱与横梁分属两层影幕，且互为遮挡、不得单层锁定，须令主柱与匾额同帧齐契方能定影。',
    controlMode: 'DUAL_LAYER',
    difficultyTier: 'LAYERED',
    mechanicTag: '同帧合契引入',
    initialEulerDeg: [-10, 14, 0],
    initialLayer2Deg: -48,
    layer2SourceIds: [
      'l6_top_lintel',
      'l6_center_plaque',
      'l6_mid_crossbeam',
      'l6_lower_beam_left',
      'l6_lower_beam_right',
    ],
    dualLayerRule: {
      targetLayer2Deg: 0,
      requireSimultaneousLock: true,
    },
    hintLimit: 2,
    illustrationAsset: illus06,
    inkBackdropAsset: inkBg06,
    hintText: '同帧合契 · 主影石柱与「副影旋轴」（Q / E、右键拖拽）须同时合位方可定影，注意横梁与门柱的遮挡对齐',
    rawPieces: LEVEL_6_PIECES,
  }),
  buildLevel({
    id: 5,
    chapter: '第五关',
    title: '古榕合门',
    location: '榕湖 · 古南门',
    poem: '半壁溪山佳处，树头初日红酣。',
    poemAuthor: '宋 · 黄庭坚《菩萨蛮》',
    description: '唐代桂州古城遗存，青石城垣托起飞檐城楼；本作须独立摆正城垣主影并同步旋回飞檐副影，同帧合契再现古榕门楼。',
    controlMode: 'DUAL_LAYER',
    difficultyTier: 'LAYERED',
    mechanicTag: '同帧合契练习',
    initialEulerDeg: [58, -108, 0],
    initialLayer2Deg: 52,
    layer2SourceIds: ['l7_gatehouse_roof', 'l7_main_hall', 'l7_gate_arch_lintel'],
    dualLayerRule: {
      targetLayer2Deg: 0,
      requireSimultaneousLock: true,
    },
    hintLimit: 2,
    illustrationAsset: illus07,
    inkBackdropAsset: inkBg07,
    hintText: '双层同契 · 先旋正城垣古榕，再调「副影旋轴」（Q / E 或右键拖拽）令城楼飞檐与拱券同帧重合',
    rawPieces: LEVEL_7_PIECES,
  }),
  buildLevel({
    id: 6,
    chapter: '第六关',
    title: '双塔斜照',
    location: '杉湖 · 日月双塔·暮色版',
    poem: '一塔鎏金承日色，一塔琉璃映月华。',
    poemAuthor: '桂林两江四湖题咏',
    description: '双层同帧合契与斜照灯角的组合考核：鎏金日塔为前幕主影，琉璃月塔为后幕副影，更兼暮光斜倾，须三维并调令双塔同入湖光。',
    controlMode: 'DUAL_LAYER',
    difficultyTier: 'LAYERED',
    mechanicTag: '双层＋灯角考核',
    initialEulerDeg: [-60, -102, 0],
    initialLayer2Deg: -44,
    layer2SourceIds: [
      'l4_moon_base_trees',
      'l4_moon_t1',
      'l4_moon_t2',
      'l4_moon_t3',
      'l4_moon_t4',
      'l4_moon_t5',
      'l4_moon_crown',
    ],
    dualLayerRule: {
      targetLayer2Deg: 0,
      requireSimultaneousLock: true,
    },
    lightRule: {
      enabled: true,
      initialTiltY: 0.48,
      targetTiltY: -0.22,
      scaleDeg: 28,
      mood: 'dusk',
    },
    hintLimit: 2,
    illustrationAsset: illus04,
    inkBackdropAsset: inkBg04,
    hintText: '三元同契 · 兼调主影日塔、副影月塔（Q / E）与「月灯仰角」（[ / ]），令双塔与飞檐在暮色中同时齐平',
    rawPieces: LEVEL_4_PIECES,
  }),
  buildLevel({
    id: 7,
    chapter: '第七关',
    title: '登楼望江',
    location: '漓江 · 逍遥楼',
    poem: '逍遥楼上望乡关，绿水泓澄云雾间。',
    poemAuthor: '唐 · 宋之问《题逍遥楼》',
    description: '唐代桂州名楼三重飞檐高踞古城墙垣，檐牙与城垛深浅交错，须以精准双轴配合「月灯仰角」方能让重檐丝毫不差。',
    controlMode: 'SINGLE_2DOF',
    difficultyTier: 'ADEPT',
    mechanicTag: '深浅飞檐＋灯角',
    initialEulerDeg: [70, 108, 0],
    lightRule: {
      enabled: true,
      initialTiltY: -0.46,
      targetTiltY: 0.24,
      scaleDeg: 28,
      mood: 'moonlit',
    },
    hintLimit: 2,
    illustrationAsset: illus05,
    inkBackdropAsset: inkBg05,
    hintText: '飞檐校光 · 先对齐逍遥楼纵横朝向，再调「月灯仰角」收拢三重飞檐的上下纵深错位',
    rawPieces: LEVEL_5_PIECES,
  }),
  buildLevel({
    id: 8,
    chapter: '第八关',
    title: '驼峰卧翠',
    location: '七星公园 · 骆驼山',
    poem: '青峰宛似双峰驼，静卧壶山看暮霞。',
    poemAuthor: '桂林壶山赤霞题咏',
    description: '七星公园孤峰天然似巨驼静卧，碎石细密且景深极阔，回归纯粹双轴却将精度收紧至 1.75° 宗师本色，全凭目力定峰。',
    controlMode: 'SINGLE_2DOF',
    difficultyTier: 'MASTER',
    mechanicTag: '宗师精微双轴',
    initialEulerDeg: [-72, -124, 0],
    hintLimit: 1,
    illustrationAsset: illus08,
    inkBackdropAsset: inkBg08,
    hintText: '宗师单轴 · 1.75° 严苛容差，辨认左首昂颈与双峰驼背轮廓，细按方向键静心定影',
    rawPieces: LEVEL_8_PIECES,
  }),
  buildLevel({
    id: 9,
    chapter: '第九关',
    title: '王城雄风',
    location: '王城 · 靖江王府',
    poem: '桂林山水甲天下，玉碧罗青意可参。',
    poemAuthor: '南宋 · 王正功《劝驾诗》',
    description: '六百年明代靖江王城承运门，重檐与拱券分离成副影层，叠加斜月灯角考验；唯有主影、副影与灯角同帧归位，王城气象方现。',
    controlMode: 'DUAL_LAYER',
    difficultyTier: 'MASTER',
    mechanicTag: '宗师双层＋灯角',
    initialEulerDeg: [76, 122, 0],
    initialLayer2Deg: -46,
    layer2SourceIds: [
      'l9_gate_arch_lintel',
      'l9_left_secondary_eave',
      'l9_right_secondary_eave',
      'l9_top_grand_roof',
    ],
    dualLayerRule: {
      targetLayer2Deg: 0,
      requireSimultaneousLock: true,
    },
    lightRule: {
      enabled: true,
      initialTiltY: 0.44,
      targetTiltY: -0.24,
      scaleDeg: 28,
      mood: 'dusk',
    },
    hintLimit: 1,
    illustrationAsset: illus09,
    inkBackdropAsset: inkBg09,
    hintText: '宗师合契 · 同调主门墩、副影重檐（Q / E）与「月灯仰角」（[ / ]），灵犀仅限一次，慎用细寻',
    rawPieces: LEVEL_9_PIECES,
  }),
  buildLevel({
    id: 10,
    chapter: '第十关',
    title: '满月浮桥',
    location: '遇龙河 · 富里桥',
    poem: '一虹跨碧水，满月落清波。',
    poemAuthor: '遇龙河古桥咏',
    description: '五百年明代单孔石拱桥横卧遇龙河，三轴空间旋转叠加月灯仰角变化，令石拱与水波倒影成圆，为现阶段终章试炼。',
    controlMode: 'FULL_3DOF',
    difficultyTier: 'MASTER',
    mechanicTag: '三轴滚转＋灯角',
    initialEulerDeg: [-82, 138, 108],
    lightRule: {
      enabled: true,
      initialTiltY: -0.44,
      targetTiltY: 0.22,
      scaleDeg: 28,
      mood: 'moonlit',
    },
    hintLimit: 1,
    illustrationAsset: illus10,
    inkBackdropAsset: inkBg10,
    hintText: '宗师三轴 · 结合左键旋转、右键 / Q·E 面内滚转与左侧「月灯仰角」（[ / ]），令石拱倒影归圆',
    rawPieces: LEVEL_10_PIECES,
  }),
];

/** The formal Guilin landmark chapters (excluding Prologue Tutorial id=0) */
export const MAIN_LEVELS: LevelConfig[] = LEVELS.filter((l) => l.id > 0);
