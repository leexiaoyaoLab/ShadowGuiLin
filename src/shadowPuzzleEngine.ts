import * as THREE from 'three';
import { ZenAudioEngine } from './audioEngine';
import { DifficultyTier, LevelConfig, LEVELS, SilhouettePieceDef } from './levels';
import {
  createCroppedCoverCanvas,
  createFragmentMaterialTextures,
  createInkWashBackdropCanvas,
  createProceduralGuilinCanvas,
  createSilhouetteMaskCanvas,
  createStyledSilhouetteCanvas,
} from './proceduralArt';
import {
  createGoldenSparksMaterial,
  createInkBackdropMaterial,
  createTyndallBeamsMaterial,
  createUnifiedCompositeMaterial,
} from './shaders';

export type GamePhase = 'INTRO' | 'PLAYING' | 'SNAPPING' | 'REVEAL' | 'POSTCARD';
export type ScrollRevealMode = 'silhouette' | 'illustration';
export type CameraViewMode = 'stage' | 'scroll';
export type HintDimTarget = 'rot' | 'light' | 'layer2' | 'roll' | null;

export interface EngineHudSnapshot {
  levelId: number;
  phase: GamePhase;
  /** 0..1 weighted proximity resonance across active dimensions */
  proximity: number;
  /** Primary orientation within tolerance */
  peaksAligned: boolean;
  /** Layer 2 alignment within tolerance (DUAL_LAYER levels) */
  layer2Aligned: boolean;
  /** Current Layer 2 offset in degrees [-70..70] */
  layer2Deg: number;
  /** Whether current level enables moon-lantern vertical tilt */
  hasLightTilt: boolean;
  /** Current lantern elevation offset [-0.75..0.75] */
  lightTiltY: number;
  /** Target lantern elevation offset */
  targetLightTiltY: number;
  /** True when lantern elevation error <= level tolerance */
  lightAligned: boolean;
  /** Current Roll angle in degrees [-180..180] for FULL_3DOF fine-tuning */
  rollDeg: number;
  /** Elapsed playing seconds */
  elapsedSeconds: number;
  /** Number of hints used on current run */
  hintsUsed: number;
  /** Remaining 灵犀 hints on current run */
  hintsRemaining: number;
  /** Per-run 灵犀 hint quota */
  hintLimit: number;
  /** Active dimension highlighted by 2s 剥离显影 cue */
  hintDimTarget: HintDimTarget;
  /** Directional guidance string during 灵犀 cue */
  hintGuidanceText: string;
  /** Whether current level forbids partial single-layer locking */
  requireSimultaneousDualLock: boolean;
  /** Earned stars 1..3 when solved */
  stars: number;
  /** Whether 2s 灵犀 visual cue is currently active */
  hintActive: boolean;
  /** Sub-stage during REVEAL / POSTCARD indicating silhouette lock vs illustration */
  revealStage: ScrollRevealMode;
  /** Active play camera preset: panoramic vs close-up inspection */
  viewMode: CameraViewMode;
  /** Increments whenever an async artwork texture finishes loading or changes */
  artworkVersion: number;
  /** True once the player has manually interacted on the current level */
  userMoved: boolean;
  /** Number of interlocking jigsaw fragments currently locked into exact aligned position */
  lockedCount: number;
  /** Total jigsaw fragments in the current level */
  totalCount: number;
  /** Whether WebGL context is unavailable */
  webglUnavailable: boolean;
}

interface FragmentRecord {
  mesh: THREE.Mesh;
  homeGroup: THREE.Group;
  isLayer2: boolean;
  piece: SilhouettePieceDef;
  basePos: THREE.Vector3;
  depthSign: number;
  frontMat: THREE.MeshStandardMaterial;
  backMat: THREE.MeshStandardMaterial;
  edgeMat: THREE.MeshStandardMaterial;
  edgeLines: THREE.LineSegments | null;
  sampleLocalPts: THREE.Vector3[];
  sampleTargetUv: Array<[number, number]>;
  locked: boolean;
  lockAnimT: number;
  lockStartPos: THREE.Vector3;
  lockStartQuat: THREE.Quaternion;
  lockFlash: number;
}

const LOCK_GATES: Record<DifficultyTier, { maxAngleDeg: number; maxShadowUvErr: number }> = {
  TUTORIAL: { maxAngleDeg: 26, maxShadowUvErr: 0.032 },
  NOVICE: { maxAngleDeg: 22, maxShadowUvErr: 0.028 },
  ADEPT: { maxAngleDeg: 20, maxShadowUvErr: 0.025 },
  LAYERED: { maxAngleDeg: 20, maxShadowUvErr: 0.024 },
  MASTER: { maxAngleDeg: 18, maxShadowUvErr: 0.022 },
};

// ============================================================================
// UNIFIED CENTER STAGE CONSTANTS
// One single centered assembly + shadow composite + final reveal display zone!
// Both `camera` and `shadowCam` share the EXACT same eye (0, 0.08, 10.2), so
// every UV (u,v) on `compositeVeilMesh` aligns 100% pixel-exact behind its 3D
// interlocking jigsaw piece at every aspect ratio and FOV zoom!
// ============================================================================
const STAGE_CENTER = new THREE.Vector3(0.0, 0.08, 0.0);
const DISPLAY_W = 6.0;
const DISPLAY_H = 3.75; // Exact 16:10 aspect ratio matching Guilin silhouettes & real photography
const SHADOW_EYE_DIST = 10.2;
const VEIL_Z = -5.4; // Safely behind max 3D rotating cluster radius (~4.6) -> zero clipping/intersection
const VEIL_SCALE = (SHADOW_EYE_DIST - VEIL_Z) / SHADOW_EYE_DIST;
const VEIL_W = DISPLAY_W * VEIL_SCALE;
const VEIL_H = DISPLAY_H * VEIL_SCALE;
// Generous classical Chinese hanging-scroll whitespace ("留白" — 天头/地脚/左右留白) around the silhouette!
const VEIL_PAD_X = 0.24;
const VEIL_PAD_TOP = 0.20;
const VEIL_PAD_BOT = 0.16;
const VEIL_CANVAS_W = VEIL_W * (1 + VEIL_PAD_X * 2);
const VEIL_CANVAS_H = VEIL_H * (1 + VEIL_PAD_TOP + VEIL_PAD_BOT);
const VEIL_OFFSET_Y = ((VEIL_PAD_TOP - VEIL_PAD_BOT) * 0.5) * VEIL_H;
const VEIL_PROJ_RECT = new THREE.Vector4(
  VEIL_PAD_X / (1 + VEIL_PAD_X * 2),
  VEIL_PAD_BOT / (1 + VEIL_PAD_TOP + VEIL_PAD_BOT),
  (1 + VEIL_PAD_X) / (1 + VEIL_PAD_X * 2),
  (1 + VEIL_PAD_BOT) / (1 + VEIL_PAD_TOP + VEIL_PAD_BOT)
);
const DEPTH_SPREAD_BASE = 0.215;

const LAYER_STAGE = 0;
const LAYER_UNLOCKED = 1;
const LAYER_LOCKED = 2;
const LAYER_LOCKED_FUSED = 3;

const IDENTITY_QUAT = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function angularDistanceDeg(q1: THREE.Quaternion, q2: THREE.Quaternion): number {
  const dot = Math.min(1.0, Math.abs(q1.dot(q2)));
  return (2 * Math.acos(dot) * 180) / Math.PI;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Splits a non-indexed ExtrudeGeometry into 3 clean contiguous material groups:
 *   0: Front face (+Z cap — glazed moonlit celadon-porcelain)
 *   1: Back face  (-Z cap — raw matte charcoal basalt stone)
 *   2: Side walls & bevels (satin honed limestone rim)
 */
function partitionExtrudeFrontBackSide(geom: THREE.BufferGeometry): void {
  const pos = geom.attributes.position;
  const norm = geom.attributes.normal;
  const uv = geom.attributes.uv;
  if (!pos || !norm) return;

  const vertCount = pos.count;
  const triCount = Math.floor(vertCount / 3);
  const origGroups = geom.groups.length > 0 ? geom.groups : [{ start: 0, count: vertCount, materialIndex: 0 }];

  // Tag each vertex index with its original ExtrudeGeometry group (0 = caps, 1 = sides/bevels)
  const origGroupByTri = new Uint8Array(triCount);
  for (const g of origGroups) {
    const startTri = Math.floor(g.start / 3);
    const endTri = Math.min(triCount, Math.floor((g.start + g.count) / 3));
    const matIdx = g.materialIndex ?? 0;
    for (let t = startTri; t < endTri; t++) {
      origGroupByTri[t] = matIdx;
    }
  }

  const frontTris: number[] = [];
  const backTris: number[] = [];
  const sideTris: number[] = [];

  for (let t = 0; t < triCount; t++) {
    if (origGroupByTri[t] !== 0) {
      sideTris.push(t);
      continue;
    }
    const i0 = t * 3;
    const avgNz = (norm.getZ(i0) + norm.getZ(i0 + 1) + norm.getZ(i0 + 2)) / 3;
    if (avgNz >= 0) {
      frontTris.push(t);
    } else {
      backTris.push(t);
    }
  }

  const ordered = [...frontTris, ...backTris, ...sideTris];
  const newPos = new Float32Array(ordered.length * 9);
  const newNorm = new Float32Array(ordered.length * 9);
  const newUv = uv ? new Float32Array(ordered.length * 6) : null;

  for (let dstT = 0; dstT < ordered.length; dstT++) {
    const srcT = ordered[dstT];
    for (let k = 0; k < 3; k++) {
      const si = srcT * 3 + k;
      const di = dstT * 3 + k;
      newPos[di * 3] = pos.getX(si);
      newPos[di * 3 + 1] = pos.getY(si);
      newPos[di * 3 + 2] = pos.getZ(si);
      newNorm[di * 3] = norm.getX(si);
      newNorm[di * 3 + 1] = norm.getY(si);
      newNorm[di * 3 + 2] = norm.getZ(si);
      if (newUv && uv) {
        newUv[di * 2] = uv.getX(si);
        newUv[di * 2 + 1] = uv.getY(si);
      }
    }
  }

  geom.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
  if (newUv) {
    geom.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
  }

  geom.clearGroups();
  const fCount = frontTris.length * 3;
  const bCount = backTris.length * 3;
  const sCount = sideTris.length * 3;
  if (fCount > 0) geom.addGroup(0, fCount, 0);
  if (bCount > 0) geom.addGroup(fCount, bCount, 1);
  if (sCount > 0) geom.addGroup(fCount + bCount, sCount, 2);
}

/**
 * Keeps Front (+Z) and Back (-Z) slab caps 100% mathematically flat and pristine (0,0,±1),
 * while smoothing normals strictly across adjacent rounded bevel strips (materialIndex === 2)
 * so specular & subtle warm-gold highlights glide silkily around every rounded bevel edge!
 */
function smoothBevelNormals(geom: THREE.BufferGeometry): void {
  const pos = geom.attributes.position;
  const norm = geom.attributes.normal;
  if (!pos || !norm) return;

  // Step 1: Enforce crisp flat normals on Front (+Z) and Back (-Z) caps
  for (const grp of geom.groups) {
    if (grp.materialIndex === 0 || grp.materialIndex === 1) {
      const nz = grp.materialIndex === 0 ? 1 : -1;
      for (let i = grp.start; i < grp.start + grp.count; i++) {
        norm.setXYZ(i, 0, 0, nz);
      }
      continue;
    }

    // Step 2: Smooth bevel & side-wall vertex normals across shared positions with gentle crease angle
    const end = grp.start + grp.count;
    const buckets = new Map<string, number[]>();
    for (let i = grp.start; i < end; i++) {
      const key = `${Math.round(pos.getX(i) * 2000)}_${Math.round(pos.getY(i) * 2000)}_${Math.round(pos.getZ(i) * 2000)}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(i);
    }

    const origX = new Float32Array(grp.count);
    const origY = new Float32Array(grp.count);
    const origZ = new Float32Array(grp.count);
    for (let i = grp.start; i < end; i++) {
      const k = i - grp.start;
      origX[k] = norm.getX(i);
      origY[k] = norm.getY(i);
      origZ[k] = norm.getZ(i);
    }

    for (const indices of buckets.values()) {
      if (indices.length <= 1) continue;
      for (const idx of indices) {
        const k = idx - grp.start;
        const nx0 = origX[k];
        const ny0 = origY[k];
        const nz0 = origZ[k];
        let sx = nx0;
        let sy = ny0;
        let sz = nz0;
        for (const other of indices) {
          if (other === idx) continue;
          const ko = other - grp.start;
          const dot = nx0 * origX[ko] + ny0 * origY[ko] + nz0 * origZ[ko];
          if (dot > 0.42) {
            sx += origX[ko];
            sy += origY[ko];
            sz += origZ[ko];
          }
        }
        const len = Math.hypot(sx, sy, sz);
        if (len > 1e-5) {
          norm.setXYZ(idx, sx / len, sy / len, sz / len);
        }
      }
    }
  }
  norm.needsUpdate = true;
}

/**
 * Builds a luminous moonlit-mist studio environment map with a warm-white top/upper-left key panel,
 * cool celadon side fill, and a cool-cyan lower Li River reflection card so frosted jade-stone
 * facets show crisp silver-white (#DCE4E2), celadon-gray (#6E8288), and deep ink-teal (#243137)
 * planes — NEVER dropping to dead #000000 black!
 */
function createFrontalStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  // Atmospheric deep slate-teal ambient surround (prevents any facet from collapsing into pure black!)
  envScene.background = new THREE.Color('#24343b');

  // Primary upper-left-front warm-white key softbox (aligned with the diagonal volumetric beam)
  const keySoftbox = new THREE.Mesh(
    new THREE.PlaneGeometry(7.2, 5.4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff7eb').multiplyScalar(2.4), side: THREE.DoubleSide })
  );
  keySoftbox.position.set(-4.8, 5.2, 8.8);
  keySoftbox.lookAt(0, 0, 0);
  envScene.add(keySoftbox);

  // Soft overhead moonlit mist strip accentuating upward-tilted polyhedral rock planes
  const topStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(8.0, 2.2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#dce8e8').multiplyScalar(1.35), side: THREE.DoubleSide })
  );
  topStrip.position.set(0.0, 9.8, 2.8);
  topStrip.lookAt(0, 0, 0);
  envScene.add(topStrip);

  // Gentle right-side celadon slate modeling panel for clean #6E8288 gray bevel transitions
  const sidePanel = new THREE.Mesh(
    new THREE.PlaneGeometry(6.0, 4.4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#869fa8').multiplyScalar(0.85), side: THREE.DoubleSide })
  );
  sidePanel.position.set(8.2, 1.2, 3.6);
  sidePanel.lookAt(0, 0, 0);
  envScene.add(sidePanel);

  // Cool-cyan Li River bounce card from below lifting undersides cleanly to #243137–#3e5964
  const riverBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(10.0, 4.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#5a8e9c').multiplyScalar(1.05), side: THREE.DoubleSide })
  );
  riverBounce.position.set(0.0, -7.8, 3.4);
  riverBounce.lookAt(0, 0, 0);
  envScene.add(riverBounce);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(envScene, 0.045).texture;
  pmrem.dispose();

  for (const m of [keySoftbox, topStrip, sidePanel, riverBounce]) {
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  }

  return envTex;
}

export class ShadowPuzzleEngine {
  private container: HTMLElement;
  private onSnapshot: (snap: EngineHudSnapshot) => void;
  private audio = new ZenAudioEngine();

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;

  // Offscreen real-time perspective shadow render target sharing the exact main camera eye
  private shadowRT!: THREE.WebGLRenderTarget;
  private shadowCam!: THREE.PerspectiveCamera;
  private shadowRedMat!: THREE.MeshBasicMaterial;
  private shadowGreenMat!: THREE.MeshBasicMaterial;

  // Unified stage materials & meshes
  private backdropMaterial!: THREE.ShaderMaterial;
  private compositeMaterial!: THREE.ShaderMaterial;
  private tyndallMaterial!: THREE.ShaderMaterial;
  private sparksMaterial!: THREE.ShaderMaterial;
  private backdropMesh!: THREE.Mesh;
  private compositeVeilMesh!: THREE.Mesh;
  private tyndallMesh!: THREE.Mesh;
  private sparksPoints: THREE.Points | null = null;
  private keyLanternLight!: THREE.SpotLight;
  private frontSpecLight!: THREE.PointLight;
  private envMapTex: THREE.Texture | null = null;

  // Shared Fresnel rim-light uniforms: subtle warm-gold bevel edge sheen (#E6B86A) rising gently in final 10 deg!
  private readonly rimUniforms = {
    uRimColor: { value: new THREE.Color(0xe6c896) },
    uRimStrength: { value: 0.30 },
  };
  private readonly moonKeyColor = new THREE.Color(0xfff6e8);
  private readonly goldKeyColor = new THREE.Color(0xf6da9e);
  private readonly moonRimColor = new THREE.Color(0xe6c896);
  private readonly goldRimColor = new THREE.Color(0xe6b86a);

  // Centered 3D interlocking cluster groups
  private sculptureGroup = new THREE.Group();
  private layer2Group = new THREE.Group();
  private lockedGroup = new THREE.Group();
  private fragments: FragmentRecord[] = [];
  private lockedCount = 0;
  private lockedShadowFlash = 0;

  // Shared frosted moonlit jade-stone PBR materials (ZERO dead black #000000, ZERO cheap yellow!)
  private frontMaterial!: THREE.MeshStandardMaterial;
  private backMaterial!: THREE.MeshStandardMaterial;
  private edgeMaterial!: THREE.MeshStandardMaterial;
  private bronzeMaterial!: THREE.MeshStandardMaterial;
  private lockedEdgeMaterial = new THREE.LineBasicMaterial({
    color: 0xdce4e2,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  private readonly lockedEmissiveColor = new THREE.Color(0x3a5258);
  private readonly lockedTintColor = new THREE.Color(0xe4ecea);

  // Per-level textures & caches
  private currentSilhouetteTex: THREE.CanvasTexture | null = null;
  private currentRealPhotoTex: THREE.Texture | null = null;
  private currentIllustrationTex: THREE.Texture | null = null;
  private currentInkBackdropTex: THREE.Texture | null = null;
  private artworkSources = new Map<number, HTMLCanvasElement | HTMLImageElement>();
  private loadedInkBackdrops = new Map<number, HTMLImageElement>();
  private loadedIllustrations = new Map<number, HTMLCanvasElement>();
  private inkBackdropCache = new Map<number, HTMLCanvasElement>();
  private silhouetteCanvases = new Map<number, HTMLCanvasElement>();
  private illustrationCanvases = new Map<number, HTMLCanvasElement>();
  private artworkVersion = 0;

  private isSoftwareGl = false;
  private disposed = false;
  private frameId = 0;
  private lastTickTime = 0;
  private totalTime = 0;

  // Level & state machine
  private currentLevel: LevelConfig = LEVELS[0];
  private phase: GamePhase = 'INTRO';
  private phaseTime = 0;
  private elapsedSeconds = 0;
  private hintsUsed = 0;
  private stars = 3;
  private scrollRevealMode: ScrollRevealMode = 'illustration';
  private viewMode: CameraViewMode = 'stage';
  private postcardBlend = 1.0;
  private artStyleBlend = 1.0;

  // Jigsaw cluster rotation state
  private currentQuat = new THREE.Quaternion();
  private initialQuat = new THREE.Quaternion();
  private snapStartQuat = new THREE.Quaternion();
  private yaw2D = 0;
  private pitch2D = 0;
  private velX = 0;
  private velY = 0;
  private velZ = 0;
  private layer2Deg = 0;
  private snapStartLayer2Deg = 0;
  private snapStartLightTiltY = 0;
  private holdAlignedTime = 0;
  private hintTimer = 0;
  private hintNudgeDuration = 0.55;
  private hintNudgeElapsed = 0;
  private hintNudgeActive = false;
  private hintDimTarget: HintDimTarget = null;
  private hintGuidanceText = '';
  private hintStartYaw = 0;
  private hintTargetYaw = 0;
  private hintStartPitch = 0;
  private hintTargetPitch = 0;
  private hintStartQuat = new THREE.Quaternion();
  private hintTargetQuat = new THREE.Quaternion();
  private lightTiltY = 0;
  private lastRollSliderDeg = 0;
  private userMoved = false;

  // Perspective-locked FOV framing + vertical frustum shift (floats compact sculpture in upper-middle!)
  private camZoom = 0;
  private targetCamZoom = 0;
  private stageFovDeg = 46.0;
  private focusFovDeg = 35.5;
  private revealFovDeg = 31.0;
  private currentFovDeg = 46.0;
  private currentViewOffsetY = 0.095;

  // Pointer & keyboard input state
  private activePointers = new Map<number, { x: number; y: number }>();
  private isDragging = false;
  private isSecondaryDrag = false;
  private isLightDrag = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastPinchDist = 0;
  private lastTwoFingerAngle = 0;
  private lastTwoFingerY = 0;
  private keysDown = new Set<string>();
  private shiftKeyHeld = false;
  private altKeyHeld = false;

  // Pre-allocated math temporaries (Zero GC in render loop)
  private readonly _dqX = new THREE.Quaternion();
  private readonly _dqY = new THREE.Quaternion();
  private readonly _dqZ = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _projWorldPt = new THREE.Vector3();
  private readonly _prevQuat = new THREE.Quaternion();
  private readonly _explodeDir = new THREE.Vector3(0, 0, 1);

  private lastHudEmit = 0;

  constructor(
    container: HTMLElement,
    onSnapshot: (snap: EngineHudSnapshot) => void,
    initialLevelId = 0
  ) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.isSoftwareGl = detectSoftwareGl();

    try {
      this.initRendererAndScene();
      this.buildUnifiedStage();
      this.bindInputEvents();
      this.loadLevel(initialLevelId);
      this.preloadAllLevelPhotos();
      this.lastTickTime = performance.now();
      this.scheduleNextFrame();
    } catch {
      const fallbackLimit = LEVELS[initialLevelId]?.hintRule.hintLimit ?? 3;
      this.onSnapshot({
        levelId: initialLevelId,
        phase: 'PLAYING',
        proximity: 0,
        peaksAligned: false,
        layer2Aligned: false,
        layer2Deg: 0,
        hasLightTilt: false,
        lightTiltY: 0,
        targetLightTiltY: 0,
        lightAligned: true,
        rollDeg: 0,
        elapsedSeconds: 0,
        hintsUsed: 0,
        hintsRemaining: fallbackLimit,
        hintLimit: fallbackLimit,
        hintDimTarget: null,
        hintGuidanceText: '',
        requireSimultaneousDualLock: false,
        stars: 3,
        hintActive: false,
        revealStage: 'silhouette',
        viewMode: 'stage',
        artworkVersion: 0,
        userMoved: false,
        lockedCount: 0,
        totalCount: 0,
        webglUnavailable: true,
      });
    }
  }

  private initRendererAndScene(): void {
    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(
      this.container.clientWidth || window.innerWidth,
      this.container.clientHeight || window.innerHeight
    );
    // Real-time 3D PCFSoftShadowMap so front jigsaw pieces cast crisp sculptural shadows onto pieces behind them!
    // autoUpdate = false so offscreen silhouette passes never trigger redundant shadow map renders.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.renderer = renderer;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    this.container.innerHTML = '';
    this.container.appendChild(renderer.domElement);

    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090e11');
    this.scene = scene;

    // Directional Front-Only Studio Environment Map (bright +Z softbox, dark obsidian side/rear walls)
    this.envMapTex = createFrontalStudioEnvironment(renderer);
    scene.environment = this.envMapTex;

    // Main Camera locked to the exact perspective projection eye for 1:1 jigsaw <-> shadow/reveal alignment
    const aspect =
      (this.container.clientWidth || window.innerWidth) /
      Math.max(1, this.container.clientHeight || window.innerHeight);
    this.updateFovTargetsForAspect(aspect);
    this.currentFovDeg = this.stageFovDeg;

    this.camera = new THREE.PerspectiveCamera(this.currentFovDeg, aspect, 0.2, 60);
    this.camera.layers.enable(LAYER_STAGE);
    this.camera.layers.enable(LAYER_UNLOCKED);
    this.camera.layers.enable(LAYER_LOCKED);
    this.camera.position.set(STAGE_CENTER.x, STAGE_CENTER.y, STAGE_CENTER.z + SHADOW_EYE_DIST);
    this.camera.lookAt(STAGE_CENTER);
    this.applyCameraFraming();

    // Offscreen real-time shadow projection RT with MSAA so diagonal jigsaw edges are silky-smooth
    const rtW = this.isSoftwareGl ? 768 : 1280;
    const rtH = this.isSoftwareGl ? 480 : 800;
    this.shadowRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
      samples: !this.isSoftwareGl && renderer.capabilities.isWebGL2 ? 4 : 0,
    });

    const shadowFovDeg = THREE.MathUtils.radToDeg(2 * Math.atan((DISPLAY_H * 0.5) / SHADOW_EYE_DIST));
    this.shadowCam = new THREE.PerspectiveCamera(shadowFovDeg, 16 / 10, 1.0, 22.0);
    this.shadowCam.position.set(STAGE_CENTER.x, STAGE_CENTER.y, STAGE_CENTER.z + SHADOW_EYE_DIST);
    this.shadowCam.lookAt(STAGE_CENTER);
    this.shadowCam.updateMatrixWorld(true);

    this.shadowRedMat = new THREE.MeshBasicMaterial({
      color: 0xff0000,
      side: THREE.DoubleSide,
    });
    this.shadowGreenMat = new THREE.MeshBasicMaterial({
      color: 0x00ff00,
      side: THREE.DoubleSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });

    // 1. Soft Top/Upper-Left Warm-White Key Spotlight (aligned with volumetric moonlit beam):
    // Illuminates upward/front jade-stone facets cleanly to moonlit silver-white (#DCE4E2)
    // while casting crisp, airy inter-shard shadows!
    const keyLantern = new THREE.SpotLight(0xfff6e8, 132.0, 28.0, Math.PI * 0.36, 0.72, 1.8);
    keyLantern.position.set(-3.1, 3.8, 6.6);
    keyLantern.target.position.copy(STAGE_CENTER);
    keyLantern.castShadow = true;
    const smSize = this.isSoftwareGl ? 1024 : 2048;
    keyLantern.shadow.mapSize.set(smSize, smSize);
    keyLantern.shadow.camera.near = 2.0;
    keyLantern.shadow.camera.far = 19.5;
    keyLantern.shadow.focus = 0.90;
    keyLantern.shadow.bias = -0.00045;
    keyLantern.shadow.normalBias = 0.022;
    keyLantern.shadow.radius = 3.2;
    keyLantern.shadow.camera.layers.disableAll();
    keyLantern.shadow.camera.layers.enable(LAYER_UNLOCKED);
    keyLantern.shadow.camera.layers.enable(LAYER_LOCKED);
    scene.add(keyLantern);
    scene.add(keyLantern.target);
    this.keyLanternLight = keyLantern;

    // 2. Soft Side Celadon Modeling Fill (right-front) -> clean #6E8288 gray plane separation
    const frontSpecLight = new THREE.PointLight(0xa4bec6, 26.0, 22.0, 1.8);
    frontSpecLight.position.set(STAGE_CENTER.x + 4.2, STAGE_CENTER.y + 1.2, STAGE_CENTER.z + 5.6);
    scene.add(frontSpecLight);
    this.frontSpecLight = frontSpecLight;

    // 3. Lower Li River Cool-Cyan Ambient Bounce Light -> bathes undersides & dark planes in #243137–#3e5b66 (NEVER pure black!)
    const riverBounceLight = new THREE.DirectionalLight(0x5c96a4, 0.95);
    riverBounceLight.position.set(0.6, -5.0, 3.2);
    scene.add(riverBounceLight);

    // 4. Balanced Sky/River Hemisphere Ambient (cool-mist sky + cyan Li River bounce -> zero dead black coal!)
    const hemi = new THREE.HemisphereLight(0xd2e2e4, 0x3b606c, 0.78);
    scene.add(hemi);

    // Frosted Architectural Celadon-White Jade Relief Materials:
    //   - Front (+Z): Flat, spotless frosted celadon-white jade (#DCE5E3, calm satin finish)
    //   - Bevel/Side: Smoothly curved celadon-slate thickness (#6C8288, catches crisp bevel specular + faint warm-gold rim!)
    //   - Back  (-Z): Matte deep slate-jade reverse (#4A6068 -> #243137)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const stoneTex = createFragmentMaterialTextures('slate', maxAniso);
    const basaltTex = createFragmentMaterialTextures('basalt', maxAniso);
    const jadeTex = createFragmentMaterialTextures('bronze', maxAniso);

    this.frontMaterial = new THREE.MeshStandardMaterial({
      color: 0xdce5e3,
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.004,
      roughnessMap: stoneTex.roughnessMap,
      roughness: 0.50,
      metalness: 0.10,
      envMapIntensity: 0.78,
      emissive: new THREE.Color(0x1f2e34),
      emissiveIntensity: 0.16,
    });

    this.backMaterial = new THREE.MeshStandardMaterial({
      color: 0x627880,
      map: basaltTex.map,
      bumpMap: basaltTex.bumpMap,
      bumpScale: 0.008,
      roughnessMap: basaltTex.roughnessMap,
      roughness: 0.72,
      metalness: 0.08,
      envMapIntensity: 0.52,
      emissive: new THREE.Color(0x162228),
      emissiveIntensity: 0.20,
    });

    this.edgeMaterial = new THREE.MeshStandardMaterial({
      color: 0x6c8288,
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.004,
      roughnessMap: stoneTex.roughnessMap,
      roughness: 0.28,
      metalness: 0.24,
      envMapIntensity: 1.15,
      emissive: new THREE.Color(0x1e2c32),
      emissiveIntensity: 0.16,
    });

    this.bronzeMaterial = new THREE.MeshStandardMaterial({
      color: 0xdce5e3,
      map: jadeTex.map,
      bumpMap: jadeTex.bumpMap,
      bumpScale: 0.004,
      roughnessMap: jadeTex.roughnessMap,
      roughness: 0.44,
      metalness: 0.12,
      envMapIntensity: 0.86,
      emissive: new THREE.Color(0x283a40),
      emissiveIntensity: 0.18,
    });
  }

  /**
   * Injects a soft translucent frosted-jade Fresnel Rim Light directly into a PBR material.
   * Stays airy moonlit silver-jade during exploration and softly ignites warm dawn gold (#E6B86A)
   * ONLY within the final 10° of alignment!
   */
  private attachRimShader(mat: THREE.MeshStandardMaterial, rimScale: number): void {
    const sharedUniforms = this.rimUniforms;
    mat.customProgramCacheKey = () => `guilin-jade-rim-${rimScale.toFixed(2)}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = sharedUniforms.uRimColor;
      shader.uniforms.uRimStrength = sharedUniforms.uRimStrength;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uRimColor;
          uniform float uRimStrength;`
        )
        .replace(
          '#include <dithering_fragment>',
          `{
            vec3 rimView = normalize(vViewPosition);
            vec3 rimN = normalize(normal);
            float ndv = abs(dot(rimN, rimView));
            float fresnel = pow(clamp(1.0 - ndv, 0.0, 1.0), 2.35);
            // Subtle translucent jade subsurface lift + upper-left light edge catch
            float keyBias = 0.56 + 0.44 * clamp(dot(rimN, normalize(vec3(-0.55, 0.65, 0.52))), 0.0, 1.0);
            gl_FragColor.rgb += uRimColor * fresnel * keyBias * uRimStrength * ${rimScale.toFixed(2)};
            // Enforce museum floor so shadow facets never crush to pure #000000 black
            gl_FragColor.rgb = max(gl_FragColor.rgb, vec3(0.020, 0.032, 0.038));
          }
          #include <dithering_fragment>`
        );
    };
  }

  private buildUnifiedStage(): void {
    const dummyTex = new THREE.DataTexture(new Uint8Array([16, 24, 28, 255]), 1, 1);
    dummyTex.needsUpdate = true;

    // 1. Full-Bleed Deep Sumi-Ink Stage Backdrop (#0E1317 -> #1B252A) with live bottom-25% Li River reflections!
    const aspect =
      (this.container.clientWidth || window.innerWidth) /
      Math.max(1, this.container.clientHeight || window.innerHeight);
    this.backdropMaterial = createInkBackdropMaterial(dummyTex, this.shadowRT.texture);
    this.backdropMaterial.uniforms.uViewportAspect.value = aspect;
    this.backdropMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.backdropMaterial);
    this.backdropMesh.frustumCulled = false;
    this.backdropMesh.layers.set(LAYER_STAGE);
    this.backdropMesh.renderOrder = -100;
    this.scene.add(this.backdropMesh);

    // 2. Unified Center Composite Veil (backlit Xuan-paper scroll curtain with generous "留白" margins)
    // Inner projection window aligns 100% pixel-exact behind the 3D jade cluster along perspective rays!
    this.compositeMaterial = createUnifiedCompositeMaterial(
      this.shadowRT.texture,
      dummyTex,
      dummyTex,
      new THREE.Vector2(this.shadowRT.width, this.shadowRT.height),
      VEIL_PROJ_RECT,
      dummyTex
    );
    this.compositeVeilMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(VEIL_CANVAS_W, VEIL_CANVAS_H),
      this.compositeMaterial
    );
    this.compositeVeilMesh.position.set(STAGE_CENTER.x, STAGE_CENTER.y + VEIL_OFFSET_Y, VEIL_Z);
    this.compositeVeilMesh.layers.set(LAYER_STAGE);
    this.compositeVeilMesh.renderOrder = -5;
    this.scene.add(this.compositeVeilMesh);

    // 3. Centered 3D Interlocking Jigsaw Assembly Cluster (same center as composite & reveal!)
    this.sculptureGroup.position.copy(STAGE_CENTER);
    this.layer2Group.position.copy(STAGE_CENTER);
    this.lockedGroup.position.copy(STAGE_CENTER);
    this.scene.add(this.sculptureGroup);
    this.scene.add(this.layer2Group);
    this.scene.add(this.lockedGroup);

    // 4. Minimal Non-Distracting Peripheral Golden Motes (only 18 tiny particles outside puzzle center!)
    const sparkCount = 18;
    const positions = new Float32Array(sparkCount * 3);
    const scales = new Float32Array(sparkCount);
    const phases = new Float32Array(sparkCount);
    const warmth = new Float32Array(sparkCount);

    for (let i = 0; i < sparkCount; i++) {
      // Distribute strictly around an outer elliptical halo so ZERO motes cross over the center pieces
      const angle = (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const rx = 3.55 + Math.random() * 1.45;
      const ry = 2.05 + Math.random() * 0.95;
      positions[i * 3] = STAGE_CENTER.x + Math.cos(angle) * rx;
      positions[i * 3 + 1] = STAGE_CENTER.y + Math.sin(angle) * ry;
      positions[i * 3 + 2] = STAGE_CENTER.z - 1.2 + (Math.random() - 0.5) * 2.2;

      scales[i] = 0.36 + Math.random() * 0.38;
      phases[i] = Math.random();
      warmth[i] = 0.55 + Math.random() * 0.45;
    }

    const sparksGeo = new THREE.BufferGeometry();
    sparksGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    sparksGeo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    sparksGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    sparksGeo.setAttribute('aWarmth', new THREE.BufferAttribute(warmth, 1));

    this.sparksMaterial = createGoldenSparksMaterial();
    this.sparksMaterial.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    this.sparksPoints = new THREE.Points(sparksGeo, this.sparksMaterial);
    this.sparksPoints.layers.set(LAYER_STAGE);
    this.sparksPoints.renderOrder = 2;
    this.scene.add(this.sparksPoints);

    // 5. Volumetric Tyndall Light Beam Shafts ("丁达尔光束 / 体积光") unifying sculptures & misty ink backdrop
    this.tyndallMaterial = createTyndallBeamsMaterial();
    this.tyndallMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.tyndallMaterial);
    this.tyndallMesh.frustumCulled = false;
    this.tyndallMesh.layers.set(LAYER_STAGE);
    this.tyndallMesh.renderOrder = 6;
    this.scene.add(this.tyndallMesh);
  }

  private computeFovForExtent(reqHalfW: number, reqHalfH: number, aspect: number): number {
    const tanHalfV = Math.max(reqHalfH / SHADOW_EYE_DIST, reqHalfW / (SHADOW_EYE_DIST * Math.max(0.35, aspect)));
    return THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(tanHalfV)), 20, 76);
  }

  private updateFovTargetsForAspect(aspect: number): void {
    // Frames the expanded Xuan-paper scroll curtain + compact floating jade pieces cleanly above the 25% Li River!
    this.stageFovDeg = this.computeFovForExtent(7.10, 4.45, aspect);
    this.focusFovDeg = this.computeFovForExtent(5.65, 3.60, aspect);
    this.revealFovDeg = this.computeFovForExtent(5.25, 3.35, aspect);
  }

  /**
   * Shifts the perspective projection frustum vertically without moving the camera eye or tilting
   * its optical axis — keeping 100% 1:1 ray alignment with shadowCam & compositeVeilMesh while
   * suspending the compact 3D sculpture gracefully in the upper-middle sky above the Li River!
   */
  private applyCameraFraming(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.fov = this.currentFovDeg;
    if (Math.abs(this.currentViewOffsetY) > 0.0005) {
      this.camera.setViewOffset(w, h, 0, Math.round(h * this.currentViewOffsetY), w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  /**
   * Builds extruded, crisply beveled 3D interlocking jigsaw puzzle pieces along exact perspective rays
   * from the shared camera/shadow eye `(0, 0.08, SHADOW_EYE_DIST)` through `z = 0`, guaranteeing
   * 1:1 alignment with the unified shadow composite and real-photo reveal directly behind them!
   */
  private buildPiecesIntoGroup(
    targetGroup: THREE.Group,
    pieces: SilhouettePieceDef[],
    depthSpread: number,
    zShift = 0,
    isLayer2 = false
  ): void {
    this.clearGroup(targetGroup);

    const spreadScale = THREE.MathUtils.clamp(depthSpread / 4.2, 0.62, 1.45);

    let pieceIdx = 0;
    for (const piece of pieces) {
      pieceIdx += 1;
      if (piece.points.length < 3) continue;

      const tk = THREE.MathUtils.clamp(
        1.0 + piece.depthFactor * DEPTH_SPREAD_BASE * spreadScale + zShift * 0.06,
        0.72,
        1.28
      );

      const shape = new THREE.Shape();
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      piece.points.forEach(([u, v], idx) => {
        const x = tk * (u - 0.5) * DISPLAY_W;
        const y = tk * (v - 0.5) * DISPLAY_H;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (idx === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();

      // Sleek, refined architectural jade plaque thickness with delicate 4-segment rounded bevels
      // (Total Z thickness = depth + 2 * bevelThickness ≈ 0.075–0.10: crisp, graceful jade tablet, never bulky!)
      const minSpan = Math.max(0.05, Math.min(maxX - minX, maxY - minY));
      const sculptedDepth = THREE.MathUtils.clamp(piece.thickness * 0.24, 0.042, 0.068) * tk;
      const safeBevelSize = Math.min(0.018 * tk, minSpan * 0.14);
      const safeBevelThickness = Math.min(0.018 * tk, sculptedDepth * 0.36);
      const extrudeSettings: THREE.ExtrudeGeometryOptions = {
        depth: sculptedDepth,
        bevelEnabled: true,
        bevelThickness: safeBevelThickness,
        bevelSize: safeBevelSize,
        bevelSegments: 4,
        curveSegments: 10,
      };

      const geom = new THREE.ExtrudeGeometry(shape, extrudeSettings);
      geom.translate(0, 0, -sculptedDepth * 0.5);
      geom.computeVertexNormals();

      const uvAttr = geom.attributes.uv;
      if (uvAttr) {
        for (let i = 0; i < uvAttr.count; i++) {
          uvAttr.setXY(i, uvAttr.getX(i) * 0.55, uvAttr.getY(i) * 0.55);
        }
        uvAttr.needsUpdate = true;
      }

      // Split into [0: Flat Front Cap (+Z), 1: Flat Back Cap (-Z), 2: Smoothly Rounded Bevels & Sidewalls]
      // ZERO cap vertex distortion — caps stay 100% flat & clean, bevel strips get silky smoothed normals!
      partitionExtrudeFrontBackSide(geom);
      smoothBevelNormals(geom);
      const basePos = new THREE.Vector3(0, 0, SHADOW_EYE_DIST * (1 - tk));

      const frontMat = this.frontMaterial.clone();
      const backMat = this.backMaterial.clone();
      const edgeMat = this.edgeMaterial.clone();
      // Keep flat front face calm & pure; concentrate subtle warm-gold rim cleanly on the rounded bevels & sides!
      this.attachRimShader(frontMat, 0.28);
      this.attachRimShader(backMat, 0.24);
      this.attachRimShader(edgeMat, 1.35);

      const mesh = new THREE.Mesh(geom, [frontMat, backMat, edgeMat]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.set(LAYER_UNLOCKED);

      const depthSign = Math.sign(piece.depthFactor || 1);
      mesh.position.copy(basePos);
      mesh.userData.basePos = basePos;
      mesh.userData.depthSign = depthSign;
      targetGroup.add(mesh);

      // Sample up to 6 representative perimeter points for real-time alignment locking
      const sampleLocalPts: THREE.Vector3[] = [];
      const sampleTargetUv: Array<[number, number]> = [];
      const ptCount = piece.points.length;
      const sampleCount = Math.min(6, ptCount);
      for (let s = 0; s < sampleCount; s++) {
        const pIdx = Math.floor((s * ptCount) / sampleCount);
        const [u, v] = piece.points[pIdx];
        const lx = tk * (u - 0.5) * DISPLAY_W;
        const ly = tk * (v - 0.5) * DISPLAY_H;
        sampleLocalPts.push(new THREE.Vector3(basePos.x + lx, basePos.y + ly, basePos.z));
        sampleTargetUv.push([u, v]);
      }

      this.fragments.push({
        mesh,
        homeGroup: targetGroup,
        isLayer2,
        piece,
        basePos,
        depthSign,
        frontMat,
        backMat,
        edgeMat,
        edgeLines: null,
        sampleLocalPts,
        sampleTargetUv,
        locked: false,
        lockAnimT: 0,
        lockStartPos: new THREE.Vector3(),
        lockStartQuat: new THREE.Quaternion(),
        lockFlash: 0,
      });
    }
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0] as THREE.Mesh;
      group.remove(child);
      for (const sub of child.children) {
        if ((sub as THREE.LineSegments).isLineSegments) {
          (sub as THREE.LineSegments).geometry?.dispose();
        }
      }
      child.geometry?.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        child.material?.dispose();
      }
    }
  }

  /**
   * Renders the real-time perspective shadow of ALL 3D interlocking jigsaw pieces into `shadowRT`:
   * - R channel: all active pieces (unlocked + locked)
   * - G channel: strictly locked pieces (for luminous antique-gold shadow highlight!)
   */
  private renderShadowPass(): void {
    const prevBg = this.scene.background;
    const prevAutoClear = this.renderer.autoClear;

    this.scene.background = null;

    this.renderer.setRenderTarget(this.shadowRT);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.autoClear = true;
    this.renderer.clear(true, true, false);

    // Pass 1: All active 3D jigsaw fragments (unlocked + locking + fused) -> Red channel
    this.shadowCam.layers.disableAll();
    this.shadowCam.layers.enable(LAYER_UNLOCKED);
    this.shadowCam.layers.enable(LAYER_LOCKED);
    this.shadowCam.layers.enable(LAYER_LOCKED_FUSED);
    this.scene.overrideMaterial = this.shadowRedMat;
    this.renderer.render(this.scene, this.shadowCam);

    // Pass 2: Locked & fused jigsaw fragments -> Additive Green channel (seamless unified whole!)
    if (this.lockedCount > 0) {
      this.shadowCam.layers.disableAll();
      this.shadowCam.layers.enable(LAYER_LOCKED);
      this.shadowCam.layers.enable(LAYER_LOCKED_FUSED);
      this.scene.overrideMaterial = this.shadowGreenMat;
      this.renderer.autoClear = false;
      this.renderer.render(this.scene, this.shadowCam);
    }

    // Restore main scene render state
    this.scene.overrideMaterial = null;
    this.scene.background = prevBg;
    this.renderer.autoClear = prevAutoClear;
    this.renderer.setRenderTarget(null);
  }

  private lockFragment(rec: FragmentRecord): void {
    if (rec.locked) return;
    this.lockedGroup.attach(rec.mesh);
    rec.mesh.layers.set(LAYER_LOCKED);
    rec.locked = true;
    rec.lockAnimT = 0;
    rec.lockFlash = 1.0;
    rec.lockStartPos.copy(rec.mesh.position);
    rec.lockStartQuat.copy(rec.mesh.quaternion);
    this.lockedCount += 1;
  }

  private updateShadowCameraAndBeams(): void {
    const lr = this.currentLevel.lightRule;
    const hasLight = Boolean(lr?.enabled);
    const targetTilt = lr?.targetTiltY ?? 0;
    const tiltDelta = hasLight ? this.lightTiltY - targetTilt : 0;
    const phi = tiltDelta * 0.42;

    this.shadowCam.position.set(
      STAGE_CENTER.x,
      STAGE_CENTER.y + Math.sin(phi) * SHADOW_EYE_DIST,
      STAGE_CENTER.z + Math.cos(phi) * SHADOW_EYE_DIST
    );
    this.shadowCam.lookAt(STAGE_CENTER);
    this.shadowCam.updateMatrixWorld(true);

    const visualTilt = hasLight ? this.lightTiltY : this.lightTiltY * 0.6;
    this.keyLanternLight.position.set(-3.1, 3.8 + visualTilt * 2.1, 6.6);
    this.backdropMaterial.uniforms.uLightTilt.value = visualTilt;
    this.tyndallMaterial.uniforms.uLightTilt.value = visualTilt;
    this.compositeMaterial.uniforms.uLightTilt.value = visualTilt;
  }

  private evaluateFragmentLocks(
    peaksErrDeg: number,
    layer2ErrDeg: number,
    lightErrDeg: number
  ): void {
    if (this.phase !== 'PLAYING' || !this.userMoved || this.fragments.length === 0) return;
    if (this.lockedCount >= this.fragments.length) return;

    const gate = LOCK_GATES[this.currentLevel.difficultyTier];
    const simLock = Boolean(
      this.currentLevel.controlMode === 'DUAL_LAYER' &&
        this.currentLevel.dualLayerRule?.requireSimultaneousLock
    );

    if (simLock) {
      // 「同帧合契」禁单锁：所有参与维度未同时入微区间前，严禁单层碎片先行锁定
      const simGate = Math.max(this.currentLevel.toleranceDeg * 1.4, 3.2);
      if (Math.max(peaksErrDeg, layer2ErrDeg, lightErrDeg) > simGate) {
        return;
      }
    }

    // 统一通关锁定同步：所有启用维度均进入关卡容差后，确保全量碎片齐锁（杜绝 33/34 通关）
    if (Math.max(peaksErrDeg, layer2ErrDeg, lightErrDeg) <= this.currentLevel.toleranceDeg) {
      let lockedAny = false;
      for (const rec of this.fragments) {
        if (!rec.locked) {
          this.lockFragment(rec);
          lockedAny = true;
        }
      }
      if (lockedAny) {
        this.lockedShadowFlash = 1.0;
        this.compositeMaterial.uniforms.uLockFlash.value = 1.0;
        this.audio.playPieceLockChime(1.0);
        this.emitHudSnapshot(true);
      }
      return;
    }

    if (this.currentLevel.lightRule?.enabled && lightErrDeg > Math.min(gate.maxAngleDeg, 7.5)) {
      return;
    }

    if (
      peaksErrDeg > gate.maxAngleDeg &&
      (this.currentLevel.controlMode !== 'DUAL_LAYER' || layer2ErrDeg > gate.maxAngleDeg)
    ) {
      return;
    }

    let newlyLockedCount = 0;

    for (const rec of this.fragments) {
      if (rec.locked) continue;
      const groupErr = rec.isLayer2 ? layer2ErrDeg : peaksErrDeg;
      if (groupErr > gate.maxAngleDeg) continue;

      const parentGroup = rec.homeGroup;
      const parentQuat = parentGroup.quaternion;
      const parentPos = parentGroup.position;

      let maxUvErr = 0;
      let valid = true;

      for (let i = 0; i < rec.sampleLocalPts.length; i++) {
        this._projWorldPt
          .copy(rec.sampleLocalPts[i])
          .applyQuaternion(parentQuat)
          .add(parentPos);
        this._projWorldPt.project(this.shadowCam);

        if (this._projWorldPt.z < -1.0 || this._projWorldPt.z > 1.0) {
          valid = false;
          break;
        }
        const u = 0.5 + this._projWorldPt.x * 0.5;
        const v = 0.5 + this._projWorldPt.y * 0.5;

        const [tu, tv] = rec.sampleTargetUv[i];
        const err = Math.hypot(u - tu, v - tv);
        if (err > maxUvErr) {
          maxUvErr = err;
          if (maxUvErr > gate.maxShadowUvErr) break;
        }
      }

      if (valid && maxUvErr <= gate.maxShadowUvErr) {
        this.lockFragment(rec);
        newlyLockedCount += 1;
      }
    }

    if (newlyLockedCount > 0) {
      this.lockedShadowFlash = 1.0;
      this.compositeMaterial.uniforms.uLockFlash.value = 1.0;
      this.audio.playPieceLockChime(this.lockedCount / Math.max(1, this.fragments.length));
      this.emitHudSnapshot(true);
    }
  }

  private getEffectiveErrors(): {
    peaksErrDeg: number;
    layer2ErrDeg: number;
    lightErrDeg: number;
    rawPeaksErr: number;
    rawLayer2Err: number;
    rawLightErr: number;
    maxActiveErrDeg: number;
    weightedProximity: number;
    unlockedL1: number;
    unlockedL2: number;
  } {
    let unlockedL1 = 0;
    let unlockedL2 = 0;
    for (const rec of this.fragments) {
      if (!rec.locked) {
        if (rec.isLayer2) unlockedL2 += 1;
        else unlockedL1 += 1;
      }
    }
    const rawPeaksErr = angularDistanceDeg(this.currentQuat, IDENTITY_QUAT);
    const targetL2 = this.currentLevel.dualLayerRule?.targetLayer2Deg ?? 0;
    const rawLayer2Err =
      this.currentLevel.controlMode === 'DUAL_LAYER' ? Math.abs(this.layer2Deg - targetL2) : 0;
    const lr = this.currentLevel.lightRule;
    const rawLightErr = lr?.enabled ? Math.abs(this.lightTiltY - lr.targetTiltY) * lr.scaleDeg : 0;

    // 始终以各启用维度的真实误差参与判定，严禁因部分或提前入锁掩盖未达容差的维度
    const peaksErrDeg = rawPeaksErr;
    const layer2ErrDeg = this.currentLevel.controlMode === 'DUAL_LAYER' ? rawLayer2Err : 0;
    const lightErrDeg = lr?.enabled ? rawLightErr : 0;
    const maxActiveErrDeg = Math.max(peaksErrDeg, layer2ErrDeg, lightErrDeg);

    const pRot = THREE.MathUtils.clamp(1 - peaksErrDeg / 23.0, 0, 1);
    const hasDual = this.currentLevel.controlMode === 'DUAL_LAYER';
    const hasLight = Boolean(lr?.enabled);
    let weightedProximity = pRot;
    if (hasDual && hasLight) {
      const pL2 = THREE.MathUtils.clamp(1 - layer2ErrDeg / 24.0, 0, 1);
      const pLight = THREE.MathUtils.clamp(1 - lightErrDeg / 18.0, 0, 1);
      weightedProximity = pRot * 0.44 + pL2 * 0.28 + pLight * 0.28;
    } else if (hasDual) {
      const pL2 = THREE.MathUtils.clamp(1 - layer2ErrDeg / 24.0, 0, 1);
      weightedProximity = pRot * 0.56 + pL2 * 0.44;
    } else if (hasLight) {
      const pLight = THREE.MathUtils.clamp(1 - lightErrDeg / 18.0, 0, 1);
      weightedProximity = pRot * 0.58 + pLight * 0.42;
    }

    return {
      peaksErrDeg,
      layer2ErrDeg,
      lightErrDeg,
      rawPeaksErr,
      rawLayer2Err,
      rawLightErr,
      maxActiveErrDeg,
      weightedProximity,
      unlockedL1,
      unlockedL2,
    };
  }

  private unlockAllFragments(): void {
    for (const rec of this.fragments) {
      if (rec.locked) {
        rec.locked = false;
        rec.lockAnimT = 0;
        rec.lockFlash = 0;
        rec.homeGroup.add(rec.mesh);
        rec.mesh.layers.set(LAYER_UNLOCKED);
        rec.mesh.position.copy(rec.basePos);
        rec.mesh.quaternion.copy(IDENTITY_QUAT);
        rec.mesh.scale.set(1, 1, 1);
      }
      if (rec.edgeLines) {
        rec.edgeLines.visible = false;
      }
      this.restoreUnlockedFaceMaterials(rec, 0);
    }
    this.lockedCount = 0;
    this.lockedShadowFlash = 0;
    this.compositeMaterial.uniforms.uLockFlash.value = 0;
  }

  private restoreUnlockedFaceMaterials(rec: FragmentRecord, proximityGlow: number): void {
    const { frontMat, backMat, edgeMat } = rec;

    if (frontMat.map !== this.frontMaterial.map) {
      frontMat.map = this.frontMaterial.map;
      frontMat.bumpMap = this.frontMaterial.bumpMap;
      frontMat.roughnessMap = this.frontMaterial.roughnessMap;
      frontMat.needsUpdate = true;
    }
    frontMat.color.copy(this.frontMaterial.color);
    frontMat.emissive.copy(this.frontMaterial.emissive);
    frontMat.emissiveIntensity = this.frontMaterial.emissiveIntensity + proximityGlow * 0.05;
    frontMat.roughness = this.frontMaterial.roughness;
    frontMat.metalness = this.frontMaterial.metalness;

    if (backMat.map !== this.backMaterial.map) {
      backMat.map = this.backMaterial.map;
      backMat.bumpMap = this.backMaterial.bumpMap;
      backMat.roughnessMap = this.backMaterial.roughnessMap;
      backMat.needsUpdate = true;
    }
    backMat.color.copy(this.backMaterial.color);
    backMat.emissive.copy(this.backMaterial.emissive);
    backMat.emissiveIntensity = this.backMaterial.emissiveIntensity + proximityGlow * 0.03;
    backMat.roughness = this.backMaterial.roughness;
    backMat.metalness = this.backMaterial.metalness;

    if (edgeMat.map !== this.edgeMaterial.map) {
      edgeMat.map = this.edgeMaterial.map;
      edgeMat.bumpMap = this.edgeMaterial.bumpMap;
      edgeMat.roughnessMap = this.edgeMaterial.roughnessMap;
      edgeMat.needsUpdate = true;
    }
    edgeMat.color.copy(this.edgeMaterial.color);
    edgeMat.emissive.copy(this.edgeMaterial.emissive);
    edgeMat.emissiveIntensity = this.edgeMaterial.emissiveIntensity + proximityGlow * 0.05;
    edgeMat.roughness = this.edgeMaterial.roughness;
    edgeMat.metalness = this.edgeMaterial.metalness;
  }

  public loadLevel(levelId: number): void {
    const level = LEVELS.find((l) => l.id === levelId) ?? LEVELS[0];
    this.currentLevel = level;

    // 1. Reset locked state & build interlocking 3D jigsaw puzzle pieces centered in the stage
    this.clearGroup(this.lockedGroup);
    this.fragments = [];
    this.lockedCount = 0;
    this.lockedShadowFlash = 0;

    this.buildPiecesIntoGroup(this.sculptureGroup, level.pieces, level.depthSpread, 0, false);
    if (level.layer2Pieces && level.layer2Pieces.length > 0) {
      this.buildPiecesIntoGroup(this.layer2Group, level.layer2Pieces, level.depthSpread * 0.9, 0.14, true);
      this.layer2Group.visible = true;
    } else {
      this.clearGroup(this.layer2Group);
      this.layer2Group.visible = false;
    }

    // 2. Generate high-res anti-aliased Silhouette Mask Texture + Styled Pure-Black Xuan-Paper Silhouette Print
    this.currentSilhouetteTex?.dispose();
    const silCanvas = createSilhouetteMaskCanvas(level, 1600, 1000);
    const silTex = new THREE.CanvasTexture(silCanvas);
    silTex.minFilter = THREE.LinearFilter;
    silTex.magFilter = THREE.LinearFilter;
    this.currentSilhouetteTex = silTex;
    this.compositeMaterial.uniforms.uSilhouetteTex.value = silTex;

    if (!this.silhouetteCanvases.has(level.id)) {
      this.silhouetteCanvases.set(level.id, createStyledSilhouetteCanvas(level, 1024, 640));
    }

    // 3. Load real Guilin landmark photography & generate matching full-bleed Chinese ink-wash backdrop
    this.loadLevelArtworkTexture(level);

    // 4. Initial scrambled orientation (zero silhouette spoiler on level entry)
    const [rx, ry, rz] = level.initialEulerDeg;
    this._euler.set(
      THREE.MathUtils.degToRad(rx),
      THREE.MathUtils.degToRad(ry),
      THREE.MathUtils.degToRad(rz),
      'YXZ'
    );
    this.initialQuat.setFromEuler(this._euler);
    this.yaw2D = THREE.MathUtils.degToRad(ry);
    this.pitch2D = THREE.MathUtils.degToRad(rx);

    this.currentQuat.copy(this.initialQuat);
    this.sculptureGroup.quaternion.copy(this.initialQuat);
    this.layer2Deg = level.initialLayer2Deg ?? 0;
    this.applyLayer2Transform();

    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.lightTiltY = level.lightRule?.enabled ? level.lightRule.initialTiltY : 0;
    this.lastRollSliderDeg = 0;
    this.holdAlignedTime = 0;
    this.hintTimer = 0;
    this.hintNudgeActive = false;
    this.hintNudgeElapsed = 0;
    this.hintDimTarget = null;
    this.hintGuidanceText = '';
    this.elapsedSeconds = 0;
    this.hintsUsed = 0;
    this.userMoved = false;
    this.stars = 3;
    this.scrollRevealMode = 'illustration';
    this.postcardBlend = 1.0;
    this.artStyleBlend = 1.0;
    this.phase = 'INTRO';
    this.phaseTime = 0;

    const duskWarmth = level.lightRule?.mood === 'dusk' ? 1.0 : 0.0;
    this.compositeMaterial.uniforms.uProgress.value = 0;
    this.compositeMaterial.uniforms.uArtStyleBlend.value = 1.0;
    this.compositeMaterial.uniforms.uProximity.value = 0;
    this.compositeMaterial.uniforms.uLockFlash.value = 0;
    this.compositeMaterial.uniforms.uSolvedClean.value = 0;
    this.compositeMaterial.uniforms.uHintGhost.value = 0;
    this.backdropMaterial.uniforms.uProximity.value = 0;
    this.backdropMaterial.uniforms.uReveal.value = 0;
    this.backdropMaterial.uniforms.uDuskWarmth.value = duskWarmth;
    this.tyndallMaterial.uniforms.uProximity.value = 0;
    this.tyndallMaterial.uniforms.uFade.value = 1.0;
    this.tyndallMaterial.uniforms.uDuskWarmth.value = duskWarmth;
    this.rimUniforms.uRimColor.value.copy(this.moonRimColor);
    this.rimUniforms.uRimStrength.value = 0.34;
    this.keyLanternLight.color.copy(this.moonKeyColor);
    this.frontSpecLight.color.setHex(0xa4bec6);
    this.updateShadowCameraAndBeams();
    this.setFragmentsAppearance(0.05, 0.28, 0.0);

    this.audio.silenceLoop();
    this.emitHudSnapshot(true);
  }

  /** Binds a full-bleed sumi-ink painting image or procedural canvas directly to the backdrop shader */
  private bindInkBackdropSource(source: HTMLCanvasElement | HTMLImageElement): void {
    this.currentInkBackdropTex?.dispose();
    const inkTex = new THREE.Texture(source);
    inkTex.colorSpace = THREE.SRGBColorSpace;
    inkTex.minFilter = THREE.LinearFilter;
    inkTex.magFilter = THREE.LinearFilter;
    inkTex.needsUpdate = true;
    this.currentInkBackdropTex = inkTex;

    const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
    const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
    this.backdropMaterial.uniforms.uTexAspect.value = srcW / Math.max(1, srcH);
    this.backdropMaterial.uniforms.uInkBackdropTex.value = inkTex;
    this.backdropMaterial.uniformsNeedUpdate = true;
  }

  /**
   * Ensures the full-bleed dark sumi-ink backdrop uses the bespoke ink painting
   * or generates an ink-wash fallback from the level's hand-drawn illustration.
   */
  private bindFallbackInkBackdrop(source: HTMLCanvasElement | HTMLImageElement, cacheInkBackdrop: boolean): void {
    const levelId = this.currentLevel.id;
    const cachedBespokeInk = this.loadedInkBackdrops.get(levelId);
    if (cachedBespokeInk) {
      this.bindInkBackdropSource(cachedBespokeInk);
      return;
    }

    let inkCanvas: HTMLCanvasElement;
    if (cacheInkBackdrop && this.inkBackdropCache.has(levelId)) {
      inkCanvas = this.inkBackdropCache.get(levelId)!;
    } else {
      inkCanvas = createInkWashBackdropCanvas(source, levelId, 1024, 640);
      if (cacheInkBackdrop) {
        this.inkBackdropCache.set(levelId, inkCanvas);
      }
    }
    this.bindInkBackdropSource(inkCanvas);
  }

  private preloadAllLevelPhotos(): void {
    for (const lvl of LEVELS) {
      // Preload bespoke generated dark Chinese ink-wash backdrops
      if (lvl.inkBackdropAsset && !this.loadedInkBackdrops.has(lvl.id)) {
        const inkImg = new Image();
        inkImg.onload = () => {
          if (this.disposed) return;
          this.loadedInkBackdrops.set(lvl.id, inkImg);
          if (this.currentLevel.id === lvl.id) {
            this.bindInkBackdropSource(inkImg);
          }
        };
        inkImg.src = lvl.inkBackdropAsset;
      }

      // Preload bespoke AI-generated hand-drawn storybook illustrations
      if (lvl.illustrationAsset && !this.loadedIllustrations.has(lvl.id)) {
        const illusImg = new Image();
        illusImg.onload = () => {
          if (this.disposed) return;
          const croppedIllus = createCroppedCoverCanvas(illusImg, 1280, 800);
          this.loadedIllustrations.set(lvl.id, croppedIllus);
          this.illustrationCanvases.set(lvl.id, croppedIllus);
          this.artworkSources.set(lvl.id, croppedIllus);
          if (this.currentLevel.id === lvl.id) {
            this.setIllustrationTexture(croppedIllus);
            this.bindFallbackInkBackdrop(croppedIllus, true);
            this.artworkVersion += 1;
            this.emitHudSnapshot(true);
          }
        };
        illusImg.src = lvl.illustrationAsset;
      }
    }
  }

  private loadLevelArtworkTexture(level: LevelConfig): void {
    // Load bespoke generated ink painting immediately if available and not yet cached
    if (level.inkBackdropAsset) {
      const cachedInk = this.loadedInkBackdrops.get(level.id);
      if (cachedInk) {
        this.bindInkBackdropSource(cachedInk);
      } else {
        const inkImg = new Image();
        inkImg.onload = () => {
          if (this.disposed) return;
          this.loadedInkBackdrops.set(level.id, inkImg);
          if (this.currentLevel.id === level.id) {
            this.bindInkBackdropSource(inkImg);
          }
        };
        inkImg.src = level.inkBackdropAsset;
      }
    }

    // Bind cached bespoke AI illustration immediately if preloaded
    const cachedIllus = this.loadedIllustrations.get(level.id);
    if (cachedIllus) {
      this.illustrationCanvases.set(level.id, cachedIllus);
      this.artworkSources.set(level.id, cachedIllus);
      this.setIllustrationTexture(cachedIllus);
      if (!this.loadedInkBackdrops.has(level.id)) {
        this.bindFallbackInkBackdrop(cachedIllus, true);
      }
      this.artworkVersion += 1;
      return;
    }

    // Brief procedural placeholder while the bundled hand-drawn illustration decodes (~10ms)
    const fallbackCanvas = createProceduralGuilinCanvas(level, 1280, 800);
    this.artworkSources.set(level.id, fallbackCanvas);
    this.setIllustrationTexture(fallbackCanvas);
    if (!this.loadedInkBackdrops.has(level.id)) {
      this.bindFallbackInkBackdrop(fallbackCanvas, false);
    }
    this.artworkVersion += 1;

    if (level.illustrationAsset) {
      const illusImg = new Image();
      illusImg.onload = () => {
        if (this.disposed) return;
        const croppedIllus = createCroppedCoverCanvas(illusImg, 1280, 800);
        this.loadedIllustrations.set(level.id, croppedIllus);
        this.illustrationCanvases.set(level.id, croppedIllus);
        this.artworkSources.set(level.id, croppedIllus);
        if (this.currentLevel.id === level.id) {
          this.setIllustrationTexture(croppedIllus);
          if (!this.loadedInkBackdrops.has(level.id)) {
            this.bindFallbackInkBackdrop(croppedIllus, true);
          }
          this.artworkVersion += 1;
          this.emitHudSnapshot(true);
        }
      };
      illusImg.src = level.illustrationAsset;
    }
  }

  private setIllustrationTexture(canvas: HTMLCanvasElement): void {
    this.currentIllustrationTex?.dispose();
    this.currentRealPhotoTex?.dispose();
    const tex = new THREE.Texture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    this.currentIllustrationTex = tex;
    this.currentRealPhotoTex = null;
    this.compositeMaterial.uniforms.uIllustrationTex.value = tex;
    this.compositeMaterial.uniforms.uRealPhotoTex.value = tex;
    this.compositeMaterial.uniforms.uArtStyleBlend.value = 1.0;
    this.compositeMaterial.uniformsNeedUpdate = true;
  }

  public getCurrentArtworkSource(): HTMLCanvasElement | HTMLImageElement | null {
    return this.getCurrentIllustrationCanvas() ?? this.artworkSources.get(this.currentLevel.id) ?? null;
  }

  public getCurrentIllustrationCanvas(): HTMLCanvasElement | null {
    const id = this.currentLevel.id;
    const bespoke = this.loadedIllustrations.get(id);
    if (bespoke) return bespoke;
    const existing = this.illustrationCanvases.get(id);
    if (existing) return existing;
    return createProceduralGuilinCanvas(this.currentLevel, 1280, 800);
  }

  public getCurrentSilhouetteCanvas(): HTMLCanvasElement | null {
    return this.silhouetteCanvases.get(this.currentLevel.id) ?? null;
  }

  public setScrollRevealMode(mode: ScrollRevealMode): void {
    this.scrollRevealMode = mode;
    this.emitHudSnapshot(true);
  }

  public setViewMode(mode: CameraViewMode): void {
    this.viewMode = mode;
    this.targetCamZoom = 0;
    this.emitHudSnapshot(true);
  }

  public toggleViewMode(): void {
    this.setViewMode(this.viewMode === 'stage' ? 'scroll' : 'stage');
  }

  public resetCurrentLevel(): void {
    this.audio.unlock();
    if (this.phase === 'REVEAL' || this.phase === 'POSTCARD') {
      this.loadLevel(this.currentLevel.id);
      return;
    }
    this.unlockAllFragments();
    this.currentQuat.copy(this.initialQuat);
    this.sculptureGroup.quaternion.copy(this.initialQuat);
    const [rx, ry] = this.currentLevel.initialEulerDeg;
    this.pitch2D = THREE.MathUtils.degToRad(rx);
    this.yaw2D = THREE.MathUtils.degToRad(ry);
    this.layer2Deg = this.currentLevel.initialLayer2Deg ?? 0;
    this.applyLayer2Transform();
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.lightTiltY = this.currentLevel.lightRule?.enabled ? this.currentLevel.lightRule.initialTiltY : 0;
    this.lastRollSliderDeg = 0;
    this.holdAlignedTime = 0;
    this.userMoved = false;
    this.hintNudgeActive = false;
    this.hintTimer = 0;
    this.hintDimTarget = null;
    this.hintGuidanceText = '';
    this.phase = 'PLAYING';
    this.compositeMaterial.uniforms.uSolvedClean.value = 0;
    this.compositeMaterial.uniforms.uHintGhost.value = 0;
    this.backdropMaterial.uniforms.uReveal.value = 0;
    this.tyndallMaterial.uniforms.uFade.value = 1.0;
    this.rimUniforms.uRimColor.value.copy(this.moonRimColor);
    this.rimUniforms.uRimStrength.value = 0.34;
    this.keyLanternLight.color.copy(this.moonKeyColor);
    this.frontSpecLight.color.setHex(0xa4bec6);
    this.updateShadowCameraAndBeams();
    this.setFragmentsAppearance(1.0, 0.0, 0.0);
    this.emitHudSnapshot(true);
  }

  public triggerHint(): void {
    this.audio.unlock();
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }
    if (this.phase !== 'PLAYING' || this.hintNudgeActive) return;

    const hintRule = this.currentLevel.hintRule;
    if (this.hintsUsed >= hintRule.hintLimit) return;

    const { rawPeaksErr, rawLayer2Err, rawLightErr, maxActiveErrDeg } = this.getEffectiveErrors();
    if (maxActiveErrDeg <= this.currentLevel.toleranceDeg + 0.3) return;

    this.hintsUsed += 1;
    this.userMoved = true;
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;

    // 1. Identify which dimension currently contributes the largest error for 「剥离显影」
    let dim: HintDimTarget = 'rot';
    let maxErr = rawPeaksErr;
    if (this.currentLevel.controlMode === 'DUAL_LAYER' && rawLayer2Err > maxErr) {
      maxErr = rawLayer2Err;
      dim = 'layer2';
    }
    if (this.currentLevel.lightRule?.enabled && rawLightErr > maxErr) {
      maxErr = rawLightErr;
      dim = 'light';
    }
    if (dim === 'rot' && this.currentLevel.controlMode === 'FULL_3DOF') {
      this._euler.setFromQuaternion(this.currentQuat, 'YXZ');
      const rollMag = Math.abs(THREE.MathUtils.radToDeg(this._euler.z));
      const xyMag = Math.hypot(
        THREE.MathUtils.radToDeg(this._euler.x),
        THREE.MathUtils.radToDeg(this._euler.y)
      );
      if (rollMag > xyMag * 1.15 && rollMag > this.currentLevel.toleranceDeg) {
        dim = 'roll';
      }
    }

    const willIcebreak = rawPeaksErr > hintRule.icebreakerThresholdDeg;
    this.hintDimTarget = dim;

    if (dim === 'light' && this.currentLevel.lightRule) {
      this.hintGuidanceText =
        this.lightTiltY < this.currentLevel.lightRule.targetTiltY
          ? '灵犀指路 · 上调左侧「月灯仰角」( ] )'
          : '灵犀指路 · 下调左侧「月灯仰角」( [ )';
    } else if (dim === 'layer2') {
      const targetL2 = this.currentLevel.dualLayerRule?.targetLayer2Deg ?? 0;
      this.hintGuidanceText =
        this.layer2Deg < targetL2
          ? '灵犀指路 · 右旋「副影旋轴」( E )'
          : '灵犀指路 · 左旋「副影旋轴」( Q )';
    } else if (dim === 'roll') {
      this._euler.setFromQuaternion(this.currentQuat, 'YXZ');
      const rollDeg = THREE.MathUtils.radToDeg(this._euler.z);
      this.hintGuidanceText =
        rollDeg < 0
          ? '灵犀指路 · 顺时针「面内滚转」( E )'
          : '灵犀指路 · 逆时针「面内滚转」( Q )';
    } else {
      this.hintGuidanceText = willIcebreak
        ? '灵犀破冰 · 显影金线并轻拨归向'
        : '灵犀显影 · 循金线轮廓微调主影';
    }

    // 2. 「破冰拨向」: ONLY if primary error > 45°, max 12°, never below toleranceDeg + 2°
    if (willIcebreak) {
      const minAllowedErr = this.currentLevel.toleranceDeg + hintRule.floorMarginDeg;
      const maxReducible = Math.max(0, rawPeaksErr - minAllowedErr);
      const nudgeDeg = Math.min(hintRule.maxIcebreakerNudgeDeg, maxReducible);

      if (nudgeDeg > 0.25) {
        let frac = THREE.MathUtils.clamp(nudgeDeg / Math.max(rawPeaksErr, 1e-4), 0, 1);

        if (this.currentLevel.controlMode !== 'FULL_3DOF') {
          const wrappedYaw = Math.atan2(Math.sin(this.yaw2D), Math.cos(this.yaw2D));
          this.yaw2D = wrappedYaw;
          this.hintStartYaw = wrappedYaw;
          this.hintStartPitch = this.pitch2D;

          let candYaw = wrappedYaw * (1 - frac);
          let candPitch = this.pitch2D * (1 - frac);
          this._euler.set(candPitch, candYaw, 0, 'YXZ');
          this._dqX.setFromEuler(this._euler);
          const checkErr = angularDistanceDeg(this._dqX, IDENTITY_QUAT);
          if (checkErr < minAllowedErr) {
            frac = Math.max(0, frac * ((rawPeaksErr - minAllowedErr) / Math.max(rawPeaksErr - checkErr, 1e-4)));
            candYaw = wrappedYaw * (1 - frac);
            candPitch = this.pitch2D * (1 - frac);
          }
          this.hintTargetYaw = candYaw;
          this.hintTargetPitch = candPitch;
        } else {
          this.hintStartQuat.copy(this.currentQuat);
          this.hintTargetQuat.copy(this.currentQuat).slerp(IDENTITY_QUAT, frac);
        }

        this.hintNudgeActive = true;
        this.hintNudgeElapsed = 0;
      }
    }

    // 3. Start 2.0s 「剥离显影」 visual focus cue (ghost contour / dim highlight)
    this.hintTimer = hintRule.revealDurationSec;
    this.audio.playHintChime();
    this.emitHudSnapshot(true);
  }

  public setMuted(muted: boolean): void {
    this.audio.unlock();
    this.audio.setMuted(muted);
  }

  public isMuted(): boolean {
    return this.audio.isMuted();
  }

  public setLightTiltY(tiltY: number): void {
    this.audio.unlock();
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }
    if (this.phase !== 'PLAYING' || !this.currentLevel.lightRule?.enabled) return;
    this.userMoved = true;
    this.lightTiltY = THREE.MathUtils.clamp(tiltY, -0.75, 0.75);
    this.updateShadowCameraAndBeams();
    this.emitHudSnapshot(true);
  }

  public setLayer2AngleDeg(deg: number): void {
    this.audio.unlock();
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }
    if (this.phase !== 'PLAYING' || this.currentLevel.controlMode !== 'DUAL_LAYER') return;
    if (this.hintNudgeActive) {
      this.hintNudgeActive = false;
    }
    this.userMoved = true;
    this.layer2Deg = THREE.MathUtils.clamp(deg, -70, 70);
    this.applyLayer2Transform();
    this.emitHudSnapshot(true);
  }

  public rotateRollDeg(deltaDeg: number): void {
    this.audio.unlock();
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }
    if (this.phase !== 'PLAYING' || this.currentLevel.controlMode !== 'FULL_3DOF') return;
    if (this.hintNudgeActive) {
      this.hintNudgeActive = false;
    }
    this.userMoved = true;
    this._dqZ.setFromAxisAngle(AXIS_Z, THREE.MathUtils.degToRad(deltaDeg));
    this.currentQuat.premultiply(this._dqZ).normalize();
    this.sculptureGroup.quaternion.copy(this.currentQuat);
    this.emitHudSnapshot(true);
  }

  public setRollDeltaDeg(targetRollDeg: number): void {
    const delta = targetRollDeg - this.lastRollSliderDeg;
    this.lastRollSliderDeg = targetRollDeg;
    this.rotateRollDeg(delta);
  }

  private applyLayer2Transform(): void {
    if (!this.layer2Group.visible) return;
    const rad = THREE.MathUtils.degToRad(this.layer2Deg);
    this.layer2Group.rotation.set(rad * 0.28, rad, rad * 0.14);
    this.layer2Group.position.set(
      STAGE_CENTER.x + Math.sin(rad) * 0.48,
      STAGE_CENTER.y + (1 - Math.cos(rad)) * 0.12,
      STAGE_CENTER.z
    );
  }

  private skipIntroToPlaying(): void {
    this.currentQuat.copy(this.initialQuat);
    this.sculptureGroup.quaternion.copy(this.initialQuat);
    this.layer2Deg = this.currentLevel.initialLayer2Deg ?? 0;
    this.lightTiltY = this.currentLevel.lightRule?.enabled ? this.currentLevel.lightRule.initialTiltY : 0;
    this.applyLayer2Transform();
    this.updateShadowCameraAndBeams();
    this.setFragmentsAppearance(1.0, 0.0, 0.0);
    this.phase = 'PLAYING';
    this.phaseTime = 0;
  }

  private setFragmentsAppearance(opacity: number, explodeOffset: number, proximityGlow: number): void {
    const isSolvedFlow = this.phase === 'SNAPPING' || this.phase === 'REVEAL' || this.phase === 'POSTCARD';

    for (const rec of this.fragments) {
      const mesh = rec.mesh;
      const mats: THREE.MeshStandardMaterial[] = [rec.frontMat, rec.backMat, rec.edgeMat];

      // Once a locked piece finishes its quick snap-and-fuse animation, move it to LAYER_LOCKED_FUSED:
      // hidden from main 3D camera (zero seams/bevel ridges!) while staying solid in the unified whole!
      if (rec.locked && rec.lockAnimT >= 1 && !isSolvedFlow) {
        mesh.layers.set(LAYER_LOCKED_FUSED);
        mesh.visible = true;
        mesh.position.copy(rec.basePos);
        mesh.quaternion.copy(IDENTITY_QUAT);
        continue;
      }

      if (rec.locked && isSolvedFlow) {
        // Already fused into the seamless unified silhouette during SNAPPING / REVEAL / POSTCARD!
        mesh.layers.set(LAYER_LOCKED_FUSED);
        mesh.visible = true;
        mesh.position.copy(rec.basePos);
        mesh.quaternion.copy(IDENTITY_QUAT);
        continue;
      }

      const fuseFade =
        rec.locked && !isSolvedFlow
          ? 1.0 - THREE.MathUtils.smoothstep(rec.lockAnimT, 0.42, 1.0)
          : 1.0;
      const pieceOpacity = opacity * fuseFade;
      const isTransparent = pieceOpacity < 0.995;

      for (const m of mats) {
        if (m.transparent !== isTransparent) {
          m.transparent = isTransparent;
          m.needsUpdate = true;
        }
        m.opacity = pieceOpacity;
        m.depthWrite = !isTransparent;
      }
      mesh.visible = rec.locked ? true : pieceOpacity > 0.015;

      if (!rec.locked || explodeOffset > 0.001) {
        mesh.position
          .copy(rec.basePos)
          .addScaledVector(this._explodeDir, rec.depthSign * explodeOffset * 0.55);
      }

      if (rec.locked && !isSolvedFlow) {
        // Keep locking pieces refined translucent moonlit jade-white (NO muddy yellow/brown bronze!)
        for (const m of mats) {
          if (m.map !== this.bronzeMaterial.map) {
            m.map = this.bronzeMaterial.map;
            m.bumpMap = this.bronzeMaterial.bumpMap;
            m.roughnessMap = this.bronzeMaterial.roughnessMap;
            m.needsUpdate = true;
          }
          m.color.copy(this.lockedTintColor);
          m.emissive.copy(this.lockedEmissiveColor);
          m.roughness = 0.42;
          m.metalness = 0.15;
          m.emissiveIntensity = 0.22 + rec.lockFlash * 0.25;
        }
        if (rec.edgeLines) {
          rec.edgeLines.visible = false;
        }
      } else {
        this.restoreUnlockedFaceMaterials(rec, proximityGlow);
        if (rec.edgeLines) {
          rec.edgeLines.visible = false;
        }
      }
    }
  }

  // ===========================================================================
  // DUAL-END INPUT HANDLING (Desktop Mouse/Keyboard + Mobile Multi-Touch)
  // ===========================================================================
  private bindInputEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('resize', this.onResize);
  }

  private onWindowBlur = (): void => {
    this.keysDown.clear();
    this.activePointers.clear();
    this.isDragging = false;
    this.isSecondaryDrag = false;
    this.isLightDrag = false;
    this.shiftKeyHeld = false;
    this.altKeyHeld = false;
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private hasShiftModifier(e: PointerEvent): boolean {
    const mod = typeof e.getModifierState === 'function' && e.getModifierState('Shift');
    return Boolean(e.shiftKey || mod || this.shiftKeyHeld);
  }

  private hasAltModifier(e: PointerEvent): boolean {
    const mod = typeof e.getModifierState === 'function' && e.getModifierState('Alt');
    return Boolean(e.altKey || mod || this.altKeyHeld);
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (this.phase === 'SNAPPING' || this.phase === 'REVEAL' || this.phase === 'POSTCARD') return;
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }

    if (e.pointerType === 'mouse') {
      this.activePointers.clear();
    }
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.renderer.domElement.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active OS pointer ID
    }

    if (this.activePointers.size === 1) {
      this.isDragging = true;
      const alt = this.hasAltModifier(e);
      const shift = this.hasShiftModifier(e);
      this.isLightDrag = Boolean(alt && this.currentLevel.lightRule?.enabled);
      this.isSecondaryDrag = !this.isLightDrag && (e.button === 2 || shift);
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      this.lastTwoFingerAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      this.lastTwoFingerY = (pts[0].y + pts[1].y) * 0.5;
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.phase !== 'PLAYING') return;

    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      const midY = (pts[0].y + pts[1].y) * 0.5;

      const dDist = dist - this.lastPinchDist;
      const dMidY = midY - this.lastTwoFingerY;
      let dAngle = angle - this.lastTwoFingerAngle;
      if (dAngle > Math.PI) dAngle -= Math.PI * 2;
      if (dAngle < -Math.PI) dAngle += Math.PI * 2;

      this.targetCamZoom = THREE.MathUtils.clamp(this.targetCamZoom - dDist * 0.012, -1.6, 1.8);

      if (this.currentLevel.controlMode === 'DUAL_LAYER') {
        this.userMoved = true;
        this.layer2Deg = THREE.MathUtils.clamp(this.layer2Deg - dMidY * 0.35, -70, 70);
        this.applyLayer2Transform();
      } else if (this.currentLevel.controlMode === 'FULL_3DOF') {
        this.userMoved = true;
        this._dqZ.setFromAxisAngle(AXIS_Z, -dAngle * 0.85);
        this.currentQuat.premultiply(this._dqZ).normalize();
        this.sculptureGroup.quaternion.copy(this.currentQuat);
      }

      this.lastPinchDist = dist;
      this.lastTwoFingerAngle = angle;
      this.lastTwoFingerY = midY;
      return;
    }

    if (!this.isDragging) return;

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const alt = this.hasAltModifier(e);
    const shift = this.hasShiftModifier(e);

    // Alt + Drag (universal across all control modes) tilts moon lantern elevation without conflicting with right-click
    if (this.isLightDrag || (alt && this.currentLevel.lightRule?.enabled)) {
      this.userMoved = true;
      this.velX = 0;
      this.velY = 0;
      this.lightTiltY = THREE.MathUtils.clamp(this.lightTiltY - dy * 0.0055, -0.75, 0.75);
      this.updateShadowCameraAndBeams();
      this.emitHudSnapshot(true);
      return;
    }

    const secondary = this.isSecondaryDrag || shift;
    if (secondary) {
      this.velX = 0;
      this.velY = 0;
      if (this.currentLevel.controlMode === 'DUAL_LAYER') {
        this.userMoved = true;
        this.layer2Deg = THREE.MathUtils.clamp(this.layer2Deg + (dx - dy) * 0.28, -70, 70);
        this.applyLayer2Transform();
        this.emitHudSnapshot(true);
      } else if (this.currentLevel.controlMode === 'FULL_3DOF') {
        this.userMoved = true;
        this.velZ = -dx * 0.0055;
        this._dqZ.setFromAxisAngle(AXIS_Z, this.velZ);
        this.currentQuat.premultiply(this._dqZ).normalize();
        this.sculptureGroup.quaternion.copy(this.currentQuat);
      } else if (this.currentLevel.lightRule?.enabled) {
        this.userMoved = true;
        this.lightTiltY = THREE.MathUtils.clamp(this.lightTiltY - dy * 0.0055, -0.75, 0.75);
        this.updateShadowCameraAndBeams();
        this.emitHudSnapshot(true);
      } else {
        this.lightTiltY = THREE.MathUtils.clamp(this.lightTiltY - dy * 0.006, -0.6, 0.6);
        this.updateShadowCameraAndBeams();
      }
      return;
    }

    const errDeg = angularDistanceDeg(this.currentQuat, IDENTITY_QUAT);
    const precisionFactor = errDeg < 6.0 ? 0.52 : 1.0;
    const sens = 0.0062 * precisionFactor;

    const rotY = dx * sens;
    const rotX = dy * sens;
    this.velY = rotY;
    this.velX = rotX;
    this.applyPrimaryRotationDelta(rotY, rotX);
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    try {
      if (this.renderer.domElement.hasPointerCapture?.(e.pointerId)) {
        this.renderer.domElement.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer events
    }
    if (this.activePointers.size === 0) {
      this.isDragging = false;
      this.isSecondaryDrag = false;
      this.isLightDrag = false;
    } else if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0];
      this.lastPointerX = remaining.x;
      this.lastPointerY = remaining.y;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (this.phase === 'REVEAL' || this.phase === 'POSTCARD') return;
    this.targetCamZoom = THREE.MathUtils.clamp(this.targetCamZoom + e.deltaY * 0.0022, -1.6, 1.8);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (e.key === 'Shift' || code === 'ShiftLeft' || code === 'ShiftRight' || e.shiftKey) {
      this.shiftKeyHeld = true;
    }
    if (e.key === 'Alt' || code === 'AltLeft' || code === 'AltRight' || e.altKey) {
      this.altKeyHeld = true;
    }

    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (code === 'KeyR') {
      this.resetCurrentLevel();
      return;
    }
    if (code === 'KeyV') {
      this.toggleViewMode();
      return;
    }
    if (code === 'Space') {
      e.preventDefault();
      this.triggerHint();
      return;
    }

    if (
      [
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'KeyW',
        'KeyA',
        'KeyS',
        'KeyD',
        'KeyQ',
        'KeyE',
        'BracketLeft',
        'BracketRight',
      ].includes(code)
    ) {
      e.preventDefault();
      this.audio.unlock();
      if (this.phase === 'INTRO') this.skipIntroToPlaying();
      this.keysDown.add(code);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
    if (e.key === 'Shift' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.shiftKeyHeld = false;
    } else {
      this.shiftKeyHeld = Boolean(e.shiftKey);
    }
    if (e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight') {
      this.altKeyHeld = false;
    } else {
      this.altKeyHeld = Boolean(e.altKey);
    }
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.updateFovTargetsForAspect(aspect);
    this.applyCameraFraming();
    this.renderer.setSize(w, h);
    if (this.backdropMaterial) {
      this.backdropMaterial.uniforms.uViewportAspect.value = aspect;
    }
    if (this.sparksMaterial) {
      this.sparksMaterial.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
  };

  private handleContextRestored = (): void => {
    this.lastTickTime = performance.now();
    this.scheduleNextFrame();
  };

  private applyPrimaryRotationDelta(deltaYaw: number, deltaPitch: number): void {
    if (Math.abs(deltaYaw) > 0.002 || Math.abs(deltaPitch) > 0.002) {
      this.userMoved = true;
    }
    if (this.hintNudgeActive) {
      this.hintNudgeActive = false;
    }
    if (this.currentLevel.controlMode !== 'FULL_3DOF') {
      this.yaw2D += deltaYaw;
      this.pitch2D = THREE.MathUtils.clamp(this.pitch2D + deltaPitch, -1.42, 1.42);
      this._euler.set(this.pitch2D, this.yaw2D, 0, 'YXZ');
      this.currentQuat.setFromEuler(this._euler);
    } else {
      this._dqY.setFromAxisAngle(AXIS_Y, deltaYaw);
      this._dqX.setFromAxisAngle(AXIS_X, deltaPitch);
      this.currentQuat.premultiply(this._dqY);
      this.currentQuat.premultiply(this._dqX);
      this.currentQuat.normalize();
    }
    this.sculptureGroup.quaternion.copy(this.currentQuat);
  }

  // ===========================================================================
  // MAIN SIMULATION & RENDER LOOP (with Software WebGL afterDraw fence pacing)
  // ===========================================================================
  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 75);
        }
      };
      this.frameId = window.setTimeout(poll, 6);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick(): void {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min(0.08, Math.max(0.001, (now - this.lastTickTime) / 1000));
    this.lastTickTime = now;
    this.totalTime += dt;

    this._prevQuat.copy(this.currentQuat);

    // Update ambient shader clocks
    this.backdropMaterial.uniforms.uTime.value = this.totalTime;
    this.compositeMaterial.uniforms.uTime.value = this.totalTime;
    this.tyndallMaterial.uniforms.uTime.value = this.totalTime;
    this.sparksMaterial.uniforms.uTime.value = this.totalTime;

    // Advance magnetic lock-in settle & golden flash decay on locked jigsaw pieces
    if (this.lockedShadowFlash > 0) {
      this.lockedShadowFlash = Math.max(0, this.lockedShadowFlash - dt / 0.65);
      this.compositeMaterial.uniforms.uLockFlash.value = this.lockedShadowFlash;
    }
    for (const rec of this.fragments) {
      if (!rec.locked) continue;
      if (rec.lockAnimT < 1) {
        rec.lockAnimT = Math.min(1, rec.lockAnimT + dt / 0.32);
        // Glide cleanly into exact position in the first half, then dissolve seamlessly into the fused whole
        const glideT = Math.min(1, rec.lockAnimT / 0.52);
        const eased = easeOutCubic(glideT);
        rec.mesh.position.lerpVectors(rec.lockStartPos, rec.basePos, eased);
        rec.mesh.quaternion.copy(rec.lockStartQuat).slerp(IDENTITY_QUAT, eased);
        if (glideT >= 1) {
          rec.mesh.position.copy(rec.basePos);
          rec.mesh.quaternion.copy(IDENTITY_QUAT);
        }
      }
      if (rec.lockFlash > 0) {
        rec.lockFlash = Math.max(0, rec.lockFlash - dt / 0.6);
      }
    }

    // Gentle icebreaker directional nudge animation (only when primary err > 45°, max 12°)
    if (this.hintNudgeActive && this.phase === 'PLAYING') {
      this.hintNudgeElapsed += dt;
      const t = Math.min(1, this.hintNudgeElapsed / this.hintNudgeDuration);
      const eased = easeInOutCubic(t);
      if (this.currentLevel.controlMode !== 'FULL_3DOF') {
        this.yaw2D = THREE.MathUtils.lerp(this.hintStartYaw, this.hintTargetYaw, eased);
        this.pitch2D = THREE.MathUtils.lerp(this.hintStartPitch, this.hintTargetPitch, eased);
        this._euler.set(this.pitch2D, this.yaw2D, 0, 'YXZ');
        this.currentQuat.setFromEuler(this._euler);
      } else {
        this.currentQuat.copy(this.hintStartQuat).slerp(this.hintTargetQuat, eased);
      }
      this.sculptureGroup.quaternion.copy(this.currentQuat);
      if (t >= 1) {
        this.hintNudgeActive = false;
        this.emitHudSnapshot(true);
      }
    }

    // 2.0s 「剥离显影」 visual contour/UI cue timer
    if (this.hintTimer > 0 && this.phase === 'PLAYING') {
      this.hintTimer = Math.max(0, this.hintTimer - dt);
      const revealDur = Math.max(0.5, this.currentLevel.hintRule.revealDurationSec);
      const elapsed = revealDur - this.hintTimer;
      const fadeIn = THREE.MathUtils.smoothstep(elapsed, 0, 0.25);
      const fadeOut = THREE.MathUtils.smoothstep(this.hintTimer, 0, 0.45);
      const showGhost = this.hintDimTarget === 'rot' || this.hintDimTarget === 'roll';
      this.compositeMaterial.uniforms.uHintGhost.value = showGhost ? fadeIn * fadeOut : 0;
      if (this.hintTimer <= 0) {
        this.hintDimTarget = null;
        this.hintGuidanceText = '';
        this.compositeMaterial.uniforms.uHintGhost.value = 0;
        this.emitHudSnapshot(true);
      }
    } else {
      this.compositeMaterial.uniforms.uHintGhost.value = 0;
    }

    // Only auto-damp lightTiltY back to 0 when the level does NOT use lightTiltY as a gameplay mechanic
    if (!this.currentLevel.lightRule?.enabled && !this.isSecondaryDrag && Math.abs(this.lightTiltY) > 0.001) {
      this.lightTiltY = THREE.MathUtils.damp(this.lightTiltY, 0, 5.5, dt);
    }
    this.updateShadowCameraAndBeams();

    let proximity = 0;
    let angularSpeed = 0;
    let shouldRenderShadowPass = true;
    let targetFov = this.viewMode === 'scroll' ? this.focusFovDeg : this.stageFovDeg;
    let targetViewOffsetY = this.viewMode === 'scroll' ? 0.06 : 0.095;

    // =========================================================================
    // STATE MACHINE UPDATE
    // =========================================================================
    if (this.phase === 'INTRO') {
      this.phaseTime += dt;
      const t = Math.min(1, this.phaseTime / 0.65);
      const eased = easeOutCubic(t);
      this.setFragmentsAppearance(0.05 + eased * 0.95, (1 - eased) * 0.28, 0.0);

      if (t >= 1) {
        this.setFragmentsAppearance(1.0, 0.0, 0.0);
        this.phase = 'PLAYING';
        this.phaseTime = 0;
        this.emitHudSnapshot(true);
      }
    } else if (this.phase === 'PLAYING') {
      this.elapsedSeconds += dt;

      // 1. Keyboard fine-tuning
      const keyRotSpeed = 0.72 * dt;
      let ky = 0;
      let kx = 0;
      if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) ky -= keyRotSpeed;
      if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) ky += keyRotSpeed;
      if (this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW')) kx -= keyRotSpeed;
      if (this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS')) kx += keyRotSpeed;
      if (ky !== 0 || kx !== 0) {
        this.applyPrimaryRotationDelta(ky, kx);
      }

      if (this.keysDown.has('KeyQ') || this.keysDown.has('KeyE')) {
        const dir = this.keysDown.has('KeyQ') ? -1 : 1;
        this.userMoved = true;
        if (this.currentLevel.controlMode === 'DUAL_LAYER') {
          this.layer2Deg = THREE.MathUtils.clamp(this.layer2Deg + dir * 32 * dt, -70, 70);
          this.applyLayer2Transform();
        } else if (this.currentLevel.controlMode === 'FULL_3DOF') {
          this._dqZ.setFromAxisAngle(AXIS_Z, dir * keyRotSpeed);
          this.currentQuat.premultiply(this._dqZ).normalize();
          this.sculptureGroup.quaternion.copy(this.currentQuat);
        }
      }

      if (
        this.currentLevel.lightRule?.enabled &&
        (this.keysDown.has('BracketLeft') || this.keysDown.has('BracketRight'))
      ) {
        const dir = this.keysDown.has('BracketLeft') ? -1 : 1;
        this.userMoved = true;
        this.lightTiltY = THREE.MathUtils.clamp(this.lightTiltY + dir * 0.65 * dt, -0.75, 0.75);
        this.updateShadowCameraAndBeams();
      }

      // 2. Smooth momentum inertia damping
      if (!this.isDragging) {
        const decay = Math.exp(-7.5 * dt);
        this.velX *= decay;
        this.velY *= decay;
        this.velZ *= decay;

        if (Math.abs(this.velX) > 0.00015 || Math.abs(this.velY) > 0.00015) {
          this.applyPrimaryRotationDelta(this.velY, this.velX);
        }
        if (Math.abs(this.velZ) > 0.00015 && this.currentLevel.controlMode === 'FULL_3DOF') {
          this._dqZ.setFromAxisAngle(AXIS_Z, this.velZ);
          this.currentQuat.premultiply(this._dqZ).normalize();
          this.sculptureGroup.quaternion.copy(this.currentQuat);
        }
      }

      // 3. Evaluate per-fragment interlocking locks + active errors
      const preErrors = this.getEffectiveErrors();
      this.evaluateFragmentLocks(preErrors.peaksErrDeg, preErrors.layer2ErrDeg, preErrors.lightErrDeg);

      // 4. Weighted multi-dimensional resonance feedback
      const { maxActiveErrDeg, weightedProximity } = this.getEffectiveErrors();
      const allLocked = this.fragments.length > 0 && this.lockedCount >= this.fragments.length;
      proximity = allLocked ? 1 : weightedProximity;
      const final10Gold = allLocked ? 1 : THREE.MathUtils.clamp(1 - maxActiveErrDeg / 10.0, 0, 1);
      const smoothGold = final10Gold * final10Gold * (3 - 2 * final10Gold);

      this.backdropMaterial.uniforms.uProximity.value = THREE.MathUtils.damp(
        this.backdropMaterial.uniforms.uProximity.value,
        smoothGold,
        5.5,
        dt
      );
      this.backdropMaterial.uniforms.uReveal.value = THREE.MathUtils.damp(
        this.backdropMaterial.uniforms.uReveal.value,
        0.0,
        5.0,
        dt
      );
      this.tyndallMaterial.uniforms.uProximity.value = this.backdropMaterial.uniforms.uProximity.value;
      this.tyndallMaterial.uniforms.uFade.value = THREE.MathUtils.damp(
        this.tyndallMaterial.uniforms.uFade.value,
        1.0,
        4.0,
        dt
      );
      this.compositeMaterial.uniforms.uProximity.value = THREE.MathUtils.damp(
        this.compositeMaterial.uniforms.uProximity.value,
        Math.pow(proximity, 1.15),
        6.0,
        dt
      );

      // Subtle warm morning gold (#E6B86A) glows along shard edges ONLY when within 10° of alignment!
      const goldBlend = this.backdropMaterial.uniforms.uProximity.value;
      this.rimUniforms.uRimColor.value.copy(this.moonRimColor).lerp(this.goldRimColor, goldBlend);
      this.rimUniforms.uRimStrength.value = 0.34 + goldBlend * 0.62;
      this.keyLanternLight.color.copy(this.moonKeyColor).lerp(this.goldKeyColor, goldBlend * 0.65);

      // Keep peripheral particles whisper-subtle at all times
      this.sparksMaterial.uniforms.uIntensity.value = 0.24 + goldBlend * 0.18;
      this.setFragmentsAppearance(1.0, 0.0, goldBlend);

      const frameDeltaRad = 2 * Math.acos(Math.min(1, Math.abs(this._prevQuat.dot(this.currentQuat))));
      angularSpeed = frameDeltaRad / Math.max(dt, 0.008);
      this.audio.updatePlaying(angularSpeed, proximity);

      // 5. Alignment Snap Trigger (统一判定：全碎片锁定 且 所有启用维度均 <= toleranceDeg)
      if ((this.fragments.length === 0 || allLocked) && maxActiveErrDeg <= this.currentLevel.toleranceDeg) {
        this.holdAlignedTime += dt;
        if (this.fragments.length === 0 || allLocked || !this.isDragging || this.holdAlignedTime >= 0.35) {
          this.phase = 'SNAPPING';
          this.phaseTime = 0;
          this.snapStartQuat.copy(this.currentQuat);
          this.snapStartLayer2Deg = this.layer2Deg;
          this.snapStartLightTiltY = this.lightTiltY;
          this.velX = 0;
          this.velY = 0;
          this.velZ = 0;
          this.isDragging = false;
          this.isLightDrag = false;
          this.hintTimer = 0;
          this.hintNudgeActive = false;
          this.hintDimTarget = null;
          this.hintGuidanceText = '';
          this.compositeMaterial.uniforms.uHintGhost.value = 0;
          this.stars = this.computeStars();
          this.audio.playRevealChord();
          this.emitHudSnapshot(true);
        }
      } else {
        this.holdAlignedTime = 0;
      }

      this.camZoom = THREE.MathUtils.damp(this.camZoom, this.targetCamZoom, 7.0, dt);
      targetFov = THREE.MathUtils.clamp(targetFov + this.camZoom * 4.5, 18, 76);
    } else if (this.phase === 'SNAPPING') {
      this.phaseTime += dt;
      const t = Math.min(1, this.phaseTime / 0.68);
      const eased = easeInOutCubic(t);
      this.currentQuat.copy(this.snapStartQuat).slerp(IDENTITY_QUAT, eased);
      this.sculptureGroup.quaternion.copy(this.currentQuat);

      if (this.currentLevel.controlMode === 'DUAL_LAYER') {
        const targetL2 = this.currentLevel.dualLayerRule?.targetLayer2Deg ?? 0;
        this.layer2Deg = THREE.MathUtils.lerp(this.snapStartLayer2Deg, targetL2, eased);
        this.applyLayer2Transform();
      }
      if (this.currentLevel.lightRule?.enabled) {
        this.lightTiltY = THREE.MathUtils.lerp(
          this.snapStartLightTiltY,
          this.currentLevel.lightRule.targetTiltY,
          eased
        );
        this.updateShadowCameraAndBeams();
      }
      this.compositeMaterial.uniforms.uProximity.value = 1.0;
      this.compositeMaterial.uniforms.uSolvedClean.value = THREE.MathUtils.smoothstep(eased, 0.35, 1.0);
      this.backdropMaterial.uniforms.uProximity.value = 1.0;
      this.backdropMaterial.uniforms.uReveal.value = eased * 0.35;
      this.tyndallMaterial.uniforms.uProximity.value = 1.0;
      this.rimUniforms.uRimColor.value.copy(this.goldRimColor);
      this.rimUniforms.uRimStrength.value = 0.96;
      this.keyLanternLight.color.copy(this.goldKeyColor);
      this.frontSpecLight.color.setHex(0xc8c4b0);
      // Gently begin melting 3D sculpted shards in-place as they lock into the crisp clean silhouette
      const snapOpacity = 1.0 - THREE.MathUtils.smoothstep(t, 0.55, 1.0) * 0.35;
      this.setFragmentsAppearance(snapOpacity, 0.0, 1.0);
      targetFov = this.revealFovDeg;
      targetViewOffsetY = 0.02;

      if (t >= 1) {
        this.phase = 'REVEAL';
        this.phaseTime = 0;
        this.emitHudSnapshot(true);
      }
    } else if (this.phase === 'REVEAL') {
      this.phaseTime += dt;
      const silhouetteHold = 0.55;
      const bloomDuration = 2.0;
      const bloomT = THREE.MathUtils.clamp((this.phaseTime - silhouetteHold) / bloomDuration, 0, 1);
      const easedBloom = easeInOutCubic(bloomT);
      this.compositeMaterial.uniforms.uProgress.value = easedBloom;
      this.compositeMaterial.uniforms.uSolvedClean.value = 1.0;
      this.backdropMaterial.uniforms.uReveal.value = 0.35 + easedBloom * 0.65;
      this.tyndallMaterial.uniforms.uFade.value = 1.0 - easedBloom * 0.72;
      this.sparksMaterial.uniforms.uIntensity.value = 0.22 * (1 - easedBloom * 0.5);

      const fadeT = THREE.MathUtils.clamp(this.phaseTime / 0.52, 0, 1);
      const fragOpacity = 0.65 * (1 - easeOutCubic(fadeT));
      shouldRenderShadowPass = false;
      this.setFragmentsAppearance(fragOpacity, 0.0, 1.0);
      targetFov = this.revealFovDeg;
      targetViewOffsetY = 0.0;

      if (bloomT >= 1) {
        this.phase = 'POSTCARD';
        this.phaseTime = 0;
        this.scrollRevealMode = 'illustration';
        this.postcardBlend = 1.0;
        this.artStyleBlend = 1.0;
        this.compositeMaterial.uniforms.uArtStyleBlend.value = 1.0;
        this.backdropMaterial.uniforms.uReveal.value = 1.0;
        this.tyndallMaterial.uniforms.uFade.value = 0.25;
        this.setFragmentsAppearance(0, 0.0, 1.0);
        this.emitHudSnapshot(true);
      }
    } else if (this.phase === 'POSTCARD') {
      const targetBlend = this.scrollRevealMode === 'silhouette' ? 0.0 : 1.0;
      this.postcardBlend = THREE.MathUtils.damp(this.postcardBlend, targetBlend, 5.5, dt);
      this.artStyleBlend = 1.0;
      this.compositeMaterial.uniforms.uProgress.value = this.postcardBlend;
      this.compositeMaterial.uniforms.uArtStyleBlend.value = 1.0;
      this.compositeMaterial.uniforms.uProximity.value = 1.0;
      this.compositeMaterial.uniforms.uSolvedClean.value = 1.0;
      this.backdropMaterial.uniforms.uReveal.value = 0.65 + this.postcardBlend * 0.35;
      this.tyndallMaterial.uniforms.uFade.value = 0.25;
      this.sparksMaterial.uniforms.uIntensity.value = 0.14;

      // Keep 3D beveled fragments hidden so both photo & silhouette views remain razor-clean with zero 毛边
      shouldRenderShadowPass = false;
      this.setFragmentsAppearance(0, 0.0, 1.0);
      targetFov = this.revealFovDeg;
      targetViewOffsetY = 0.0;
    }

    // Smoothly damp camera FOV & vertical frustum offset (eye stays fixed at SHADOW_EYE_DIST for 1:1 alignment!)
    const nextFov = THREE.MathUtils.damp(this.currentFovDeg, targetFov, 5.2, dt);
    const nextOffsetY = THREE.MathUtils.damp(this.currentViewOffsetY, targetViewOffsetY, 5.2, dt);
    if (Math.abs(nextFov - this.currentFovDeg) > 0.004 || Math.abs(nextOffsetY - this.currentViewOffsetY) > 0.0005) {
      this.currentFovDeg = nextFov;
      this.currentViewOffsetY = nextOffsetY;
      this.applyCameraFraming();
    }

    // 1. Update live offscreen perspective shadow map from centered 3D interlocking jigsaw pieces
    if (shouldRenderShadowPass) {
      this.renderShadowPass();
    }

    // 2. Refresh real-time 3D inter-fragment shadow map once per frame right before main scene render
    if (this.phase === 'INTRO' || this.phase === 'PLAYING' || this.phase === 'SNAPPING') {
      this.renderer.shadowMap.needsUpdate = true;
    }

    // 3. Render unified center stage over full-bleed real-photo ink-wash backdrop
    this.renderer.render(this.scene, this.camera);

    // Emit throttled HUD snapshots (~15Hz)
    if (now - this.lastHudEmit > 68) {
      this.emitHudSnapshot(false);
      this.lastHudEmit = now;
    }

    this.scheduleNextFrame();
  }

  private computeStars(): number {
    if (this.hintsUsed === 0 && this.elapsedSeconds <= this.currentLevel.star3Sec) return 3;
    if (this.hintsUsed <= 1 && this.elapsedSeconds <= this.currentLevel.star2Sec) return 2;
    return 1;
  }

  private emitHudSnapshot(force: boolean): void {
    const { peaksErrDeg, layer2ErrDeg, lightErrDeg, weightedProximity } = this.getEffectiveErrors();
    const allLocked = this.fragments.length > 0 && this.lockedCount >= this.fragments.length;
    const proximity =
      this.phase === 'SNAPPING' || this.phase === 'REVEAL' || this.phase === 'POSTCARD' || allLocked
        ? 1
        : weightedProximity;

    this._euler.setFromQuaternion(this.currentQuat, 'YXZ');
    const rollDeg = Math.round(THREE.MathUtils.radToDeg(this._euler.z));

    if (force) {
      this.lastHudEmit = performance.now();
    }

    const revealStage: ScrollRevealMode =
      this.phase === 'POSTCARD'
        ? this.scrollRevealMode
        : this.phase === 'REVEAL' && this.phaseTime >= 0.55
          ? 'illustration'
          : 'silhouette';

    const hintLimit = this.currentLevel.hintRule.hintLimit;
    const hintsRemaining = Math.max(0, hintLimit - this.hintsUsed);
    const hasLightTilt = Boolean(this.currentLevel.lightRule?.enabled);
    const tol = this.currentLevel.toleranceDeg;

    this.onSnapshot({
      levelId: this.currentLevel.id,
      phase: this.phase,
      proximity,
      peaksAligned: peaksErrDeg <= tol,
      layer2Aligned: layer2ErrDeg <= tol,
      layer2Deg: Math.round(this.layer2Deg),
      hasLightTilt,
      lightTiltY: Number(this.lightTiltY.toFixed(3)),
      targetLightTiltY: this.currentLevel.lightRule?.targetTiltY ?? 0,
      lightAligned: !hasLightTilt || lightErrDeg <= tol,
      rollDeg,
      elapsedSeconds: this.elapsedSeconds,
      hintsUsed: this.hintsUsed,
      hintsRemaining,
      hintLimit,
      hintDimTarget: this.hintDimTarget,
      hintGuidanceText: this.hintGuidanceText,
      requireSimultaneousDualLock: Boolean(
        this.currentLevel.controlMode === 'DUAL_LAYER' &&
          this.currentLevel.dualLayerRule?.requireSimultaneousLock
      ),
      stars: this.stars,
      hintActive: this.hintTimer > 0,
      revealStage,
      viewMode: this.viewMode,
      artworkVersion: this.artworkVersion,
      userMoved: this.userMoved,
      lockedCount: this.lockedCount,
      totalCount: this.fragments.length,
      webglUnavailable: false,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.audio.dispose();

    const dom = this.renderer?.domElement;
    if (dom) {
      dom.removeEventListener('pointerdown', this.onPointerDown);
      dom.removeEventListener('wheel', this.onWheel);
      dom.removeEventListener('contextmenu', this.onContextMenu);
      dom.removeEventListener('webglcontextlost', this.handleContextLost);
      dom.removeEventListener('webglcontextrestored', this.handleContextRestored);
    }
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('resize', this.onResize);

    this.clearGroup(this.sculptureGroup);
    this.clearGroup(this.layer2Group);
    this.clearGroup(this.lockedGroup);
    this.fragments = [];
    this.shadowRT?.dispose();
    this.shadowRedMat?.dispose();
    this.shadowGreenMat?.dispose();
    this.currentSilhouetteTex?.dispose();
    this.currentRealPhotoTex?.dispose();
    this.currentIllustrationTex?.dispose();
    this.currentInkBackdropTex?.dispose();
    this.lockedEdgeMaterial?.dispose();
    this.frontMaterial?.dispose();
    this.backMaterial?.dispose();
    this.edgeMaterial?.dispose();
    this.bronzeMaterial?.dispose();
    this.backdropMaterial?.dispose();
    this.compositeMaterial?.dispose();
    this.tyndallMaterial?.dispose();
    this.sparksMaterial?.dispose();
    this.backdropMesh?.geometry?.dispose();
    this.compositeVeilMesh?.geometry?.dispose();
    this.tyndallMesh?.geometry?.dispose();
    this.sparksPoints?.geometry?.dispose();
    this.envMapTex?.dispose();
    this.renderer?.dispose();
  }
}
