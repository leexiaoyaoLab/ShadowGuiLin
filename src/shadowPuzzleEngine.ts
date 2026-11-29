import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ZenAudioEngine } from './audioEngine';
import { getCustomRealPhotoUrl, LevelConfig, LEVELS, SilhouettePieceDef } from './levels';
import {
  createCroppedCoverCanvas,
  createFragmentMaterialTextures,
  createProceduralGuilinCanvas,
  createSilhouetteMaskCanvas,
  createStyledSilhouetteCanvas,
  createXuanPaperCanvas,
} from './proceduralArt';
import { CueAxis, ShadowGrader } from './shadowGrade';
import {
  applySoftShadowPenumbraShader,
  createRevealShaderMaterial,
  createWaterShaderMaterial,
} from './shaders';

export type GamePhase = 'INTRO' | 'PLAYING' | 'SNAPPING' | 'REVEAL' | 'POSTCARD';
export type ScrollRevealMode = 'photo' | 'silhouette';
export type CameraViewMode = 'stage' | 'scroll';

export type LockedAxis = 'none' | 'yaw' | 'pitch';

export interface EngineHudSnapshot {
  levelId: number;
  phase: GamePhase;
  /** 0..1 proximity resonance (rises smoothly when error < 22 deg) */
  proximity: number;
  /** 0..1 optical fit of the cast shadow against the authored silhouette (IoU) */
  fit: number;
  /** Measured direction of improvement; null when nothing meaningfully helps */
  cue: CueAxis | null;
  /** Signed residual per axis in degrees (positive = drag right / drag down to fix) */
  yawResidualDeg: number;
  pitchResidualDeg: number;
  /** Axis the player pinned so drags only affect the other one */
  lockedAxis: LockedAxis;
  /** Remaining "灵犀" nudges for this run */
  hintsRemaining: number;
  /** Seconds allowed for a 3-star run on this level */
  starSeconds: number;
  /** Peaks alignment proximity 0..1 */
  peaksAligned: boolean;
  /** Layer 2 alignment proximity (Level 2) */
  layer2Aligned: boolean;
  /** Current Layer 2 offset in degrees [-70..70] */
  layer2Deg: number;
  /** Current Roll angle in degrees [-180..180] for Level 3 fine-tuning slider */
  rollDeg: number;
  /** Elapsed playing seconds */
  elapsedSeconds: number;
  /** Number of hints used on current run */
  hintsUsed: number;
  /** Earned stars 1..3 when solved */
  stars: number;
  /** Whether hint outline is currently glowing */
  hintActive: boolean;
  /** Sub-stage during REVEAL / POSTCARD indicating silhouette lock vs real scenery photo */
  revealStage: ScrollRevealMode;
  /** Active play camera preset: wide museum tableau vs frontal scroll focus */
  viewMode: CameraViewMode;
  /** Increments whenever an async real-photo texture finishes loading or changes */
  artworkVersion: number;
  /** Whether WebGL context is unavailable */
  webglUnavailable: boolean;
}

const SCROLL_W = 8.4;
const SCROLL_H = 5.25;
const FLOOR_Y = -1.42;
const SCROLL_CENTER = new THREE.Vector3(0.0, 3.35, -4.0);
const LIGHT_POS = new THREE.Vector3(-2.35, -1.05, 4.4);
const SCULPTURE_RAY_T0 = 0.27;
const SCULPTURE_RAY_SPREAD = 0.046;
const LIGHT_TO_SCROLL = SCROLL_CENTER.clone().sub(LIGHT_POS);
const LIGHT_RAY_DIR = LIGHT_TO_SCROLL.clone().normalize();
const SCULPTURE_CENTER = LIGHT_POS.clone().lerp(SCROLL_CENTER, SCULPTURE_RAY_T0);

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

export class ShadowPuzzleEngine {
  private container: HTMLElement;
  private onSnapshot: (snap: EngineHudSnapshot) => void;
  private audio = new ZenAudioEngine();

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private keyLight!: THREE.SpotLight;
  private waterMaterial!: THREE.ShaderMaterial;
  private revealMaterial!: THREE.ShaderMaterial;

  private sculptureGroup = new THREE.Group();
  private layer2Group = new THREE.Group();
  private dustPoints: THREE.Points | null = null;

  private slateMaterial!: THREE.MeshStandardMaterial;
  private bronzeMaterial!: THREE.MeshStandardMaterial;
  private xuanPaperTex!: THREE.CanvasTexture;
  private currentSilhouetteTex: THREE.CanvasTexture | null = null;
  private currentRealPhotoTex: THREE.Texture | null = null;
  private artworkSources = new Map<number, HTMLCanvasElement | HTMLImageElement>();
  private loadedRealPhotos = new Map<number, HTMLCanvasElement>();
  private silhouetteCanvases = new Map<number, HTMLCanvasElement>();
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
  private scrollRevealMode: ScrollRevealMode = 'photo';
  private viewMode: CameraViewMode = 'stage';
  private postcardBlend = 1.0;

  // Sculpture rotation state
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
  private holdAlignedTime = 0;
  private hintTimer = 0;
  private hintNudgeDuration = 0.65;
  private hintNudgeElapsed = 0;
  private hintNudgeActive = false;
  private hintStartYaw = 0;
  private hintTargetYaw = 0;
  private hintStartPitch = 0;
  private hintTargetPitch = 0;
  private hintStartQuat = new THREE.Quaternion();
  private hintTargetQuat = new THREE.Quaternion();
  private lightTiltY = 0;
  private lastRollSliderDeg = 0;

  // Optical fit measurement (CPU replica of the cast shadow, see shadowGrade.ts)
  private readonly grader = new ShadowGrader({
    scrollW: SCROLL_W,
    scrollH: SCROLL_H,
    scrollCenter: { x: SCROLL_CENTER.x, y: SCROLL_CENTER.y, z: SCROLL_CENTER.z },
    lightPos: { x: LIGHT_POS.x, y: LIGHT_POS.y, z: LIGHT_POS.z },
    rayT0: SCULPTURE_RAY_T0,
    raySpread: SCULPTURE_RAY_SPREAD,
  });
  private lastFit = 0;
  private lastCue: CueAxis | null = null;
  private nextGradeAt = 0;
  private lockedAxis: LockedAxis = 'none';
  private toleranceBoost = 0;
  private reducedMotion = false;
  private readonly keyHoldSince = new Map<string, number>();

  // Camera state (wide museum tableau vs unobstructed frontal scroll focus)
  private camZoom = 0;
  private targetCamZoom = 0;
  private readonly camStagePos = new THREE.Vector3(2.15, 2.75, 11.8);
  private readonly camStageTarget = new THREE.Vector3(-0.25, 1.92, -2.6);
  private readonly camScrollPos = new THREE.Vector3(0.0, SCROLL_CENTER.y, 5.2);
  private readonly camScrollTarget = new THREE.Vector3(0.0, SCROLL_CENTER.y, SCROLL_CENTER.z);
  private readonly camRevealPos = new THREE.Vector3(0.0, SCROLL_CENTER.y, 4.8);
  private readonly camRevealTarget = new THREE.Vector3(0.0, SCROLL_CENTER.y, SCROLL_CENTER.z);
  private currentCamPos = new THREE.Vector3(2.15, 2.75, 11.8);
  private currentCamTarget = new THREE.Vector3(-0.25, 1.92, -2.6);

  // Pointer & keyboard input state
  private activePointers = new Map<number, { x: number; y: number }>();
  private isDragging = false;
  private isSecondaryDrag = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastPinchDist = 0;
  private lastTwoFingerAngle = 0;
  private lastTwoFingerY = 0;
  private keysDown = new Set<string>();

  // Pre-allocated math temporaries (Zero GC in render loop)
  private readonly _dqX = new THREE.Quaternion();
  private readonly _dqY = new THREE.Quaternion();
  private readonly _dqZ = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _tmpVec = new THREE.Vector3();
  private readonly _tmpTarget = new THREE.Vector3();
  private readonly _prevQuat = new THREE.Quaternion();

  private lastHudEmit = 0;

  constructor(container: HTMLElement, onSnapshot: (snap: EngineHudSnapshot) => void) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.isSoftwareGl = detectSoftwareGl();

    try {
      this.initRendererAndScene();
      this.buildStageEnvironment();
      this.bindInputEvents();
      this.loadLevel(LEVELS[0].id);
      this.preloadAllLevelPhotos();
      this.lastTickTime = performance.now();
      this.scheduleNextFrame();
    } catch {
      this.onSnapshot({
        levelId: 1,
        phase: 'PLAYING',
        proximity: 0,
        fit: 0,
        cue: null,
        yawResidualDeg: 0,
        pitchResidualDeg: 0,
        lockedAxis: 'none',
        hintsRemaining: 3,
        starSeconds: 90,
        peaksAligned: false,
        layer2Aligned: false,
        layer2Deg: 0,
        rollDeg: 0,
        elapsedSeconds: 0,
        hintsUsed: 0,
        stars: 3,
        hintActive: false,
        revealStage: 'silhouette',
        viewMode: 'stage',
        artworkVersion: 0,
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
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);

    // Shadow map MUST stay enabled even on software WebGL because real-time cast shadow IS the core mechanic!
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = this.isSoftwareGl ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    this.container.innerHTML = '';
    this.container.appendChild(renderer.domElement);

    // WebGL context resilience
    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // Scene & horizon fog
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1114');
    scene.fog = new THREE.FogExp2(0x0c1114, 0.022);
    this.scene = scene;

    // Procedural Studio Environment Map (RoomEnvironment) for realistic bronze/water reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera (38° gallery focal length minimizes perspective distortion on the Xuan-paper scroll)
    const aspect = (this.container.clientWidth || window.innerWidth) / Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(38, aspect, 0.1, 80);
    this.updateCameraForAspect(aspect);
    this.currentCamPos.copy(this.camStagePos);
    this.currentCamTarget.copy(this.camStageTarget);
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentCamTarget);

    // Optical Shadow-Theater Lighting Rig
    // 1. Primary Perspective Shadow-Projecting Gallery SpotLight (tightly focused onto the 8.4 x 5.25 Xuan paper)
    const keyLight = new THREE.SpotLight(0xfff7e8, 3.65, 26, 0.62, 0.08, 0.0);
    keyLight.position.copy(LIGHT_POS);
    keyLight.target.position.copy(SCROLL_CENTER);
    keyLight.castShadow = true;
    const shadowRes = this.isSoftwareGl ? 1024 : 2048;
    keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    keyLight.shadow.focus = 1.0;
    keyLight.shadow.camera.near = 1.55;
    keyLight.shadow.camera.far = 13.6;
    keyLight.shadow.bias = -0.0001;
    keyLight.shadow.normalBias = 0.0005;
    // Calibrated optical penumbra radius (scaled by shadow map resolution so physical feather width stays consistent)
    keyLight.shadow.radius = this.isSoftwareGl ? 1.9 : 3.4;
    scene.add(keyLight);
    scene.add(keyLight.target);
    this.keyLight = keyLight;

    // 2. Minimal misty Hemisphere Fill so shadowed Xuan paper drops straight to deep sumi-ink black!
    const hemi = new THREE.HemisphereLight(0x5b727b, 0x0d1316, 0.045);
    scene.add(hemi);

    // 3. Localized Celadon Rim PointLight tightly scoped to the floating sculpture (distance 4.9 -> 0.0 washout on distant scroll!)
    const rimLight = new THREE.PointLight(0x8ed8c8, 4.2, 4.9, 1.8);
    rimLight.position.set(SCULPTURE_CENTER.x - 1.55, SCULPTURE_CENTER.y + 1.65, SCULPTURE_CENTER.z - 0.85);
    scene.add(rimLight);

    // 4. Localized Warm Water Reflection Uplight directly under the sculpture (distance 3.7 -> 0.0 washout on scroll)
    const waterUplight = new THREE.PointLight(0xdca963, 2.8, 3.7, 1.9);
    waterUplight.position.set(SCULPTURE_CENTER.x, -0.78, SCULPTURE_CENTER.z);
    scene.add(waterUplight);

    // 5. Soft Camera-Side Bevel Accent Light tightly scoped to the sculpture so dark slate/bronze facets read crisply in 3D
    const sculptAccent = new THREE.PointLight(0xf6e6c8, 1.85, 4.2, 1.9);
    sculptAccent.position.set(SCULPTURE_CENTER.x + 1.5, SCULPTURE_CENTER.y + 0.95, SCULPTURE_CENTER.z + 1.45);
    scene.add(sculptAccent);

    // Shared PBR materials for 3D floating shards (varied roughness >= 0.25 & metalness)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const slateTex = createFragmentMaterialTextures('slate', maxAniso);
    const bronzeTex = createFragmentMaterialTextures('bronze', maxAniso);

    this.slateMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: slateTex.map,
      bumpMap: slateTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.84,
      metalness: 0.1,
      envMapIntensity: 1.15,
      emissive: new THREE.Color(0x1f3a35),
      emissiveIntensity: 0.14,
      shadowSide: THREE.DoubleSide,
    });

    this.bronzeMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: bronzeTex.map,
      bumpMap: bronzeTex.bumpMap,
      bumpScale: 0.018,
      roughness: 0.32,
      metalness: 0.82,
      envMapIntensity: 1.3,
      emissive: new THREE.Color(0x5a4c2d),
      emissiveIntensity: 0.08,
      shadowSide: THREE.DoubleSide,
    });
  }

  private buildStageEnvironment(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // 1. Infinite Dark Stone Gallery Floor
    const floorGeo = new THREE.PlaneGeometry(58, 58);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0f1518,
      roughness: 0.92,
      metalness: 0.06,
      envMapIntensity: 0.22,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = false;
    this.scene.add(floor);

    const basaltMat = new THREE.MeshStandardMaterial({
      color: 0x182024,
      roughness: 0.88,
      metalness: 0.08,
      envMapIntensity: 0.4,
    });
    const trimBrassMat = new THREE.MeshStandardMaterial({
      color: 0xa28858,
      roughness: 0.30,
      metalness: 0.88,
      envMapIntensity: 1.25,
    });
    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: 0x22292d,
      roughness: 0.42,
      metalness: 0.72,
      envMapIntensity: 0.9,
    });

    // 2. Composite Foreground Basalt Pedestal & Rippling Water Basin directly beneath the compact sculpture
    const basinGroup = new THREE.Group();
    basinGroup.position.set(SCULPTURE_CENTER.x, FLOOR_Y, SCULPTURE_CENTER.z);
    // Keep the basin proportionate to the sculpture (it used to be ~3x wider than the shards)
    basinGroup.scale.setScalar(0.66);

    const lowerBase = new THREE.Mesh(new THREE.CylinderGeometry(1.78, 1.92, 0.12, 48), basaltMat);
    lowerBase.position.y = 0.06;
    basinGroup.add(lowerBase);

    const rimPoints = [
      new THREE.Vector2(1.42, 0.12),
      new THREE.Vector2(1.68, 0.12),
      new THREE.Vector2(1.65, 0.28),
      new THREE.Vector2(1.46, 0.28),
      new THREE.Vector2(1.44, 0.19),
      new THREE.Vector2(1.42, 0.19),
    ];
    const rimMesh = new THREE.Mesh(new THREE.LatheGeometry(rimPoints, 56), basaltMat);
    basinGroup.add(rimMesh);

    const brassRing = new THREE.Mesh(new THREE.TorusGeometry(1.46, 0.014, 12, 64), trimBrassMat);
    brassRing.rotation.x = Math.PI / 2;
    brassRing.position.y = 0.285;
    basinGroup.add(brassRing);

    this.waterMaterial = createWaterShaderMaterial();
    const waterMesh = new THREE.Mesh(new THREE.CircleGeometry(1.45, 64), this.waterMaterial);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.y = 0.21;
    basinGroup.add(waterMesh);

    this.scene.add(basinGroup);

    // 2B. Composite Museum Projection Spotlight Lamp Pedestal at LIGHT_POS (visually explains Lamp -> Sculpture -> Scroll!)
    const lampPedestal = new THREE.Group();
    lampPedestal.position.set(LIGHT_POS.x, FLOOR_Y, LIGHT_POS.z);

    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.09, 32), basaltMat);
    lampBase.position.y = 0.045;
    lampPedestal.add(lampBase);

    const stemHeight = Math.max(0.18, LIGHT_POS.y - FLOOR_Y);
    const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, stemHeight, 20), trimBrassMat);
    lampStem.position.y = stemHeight * 0.5;
    lampPedestal.add(lampStem);

    const lampHead = new THREE.Group();
    lampHead.position.y = stemHeight;
    lampPedestal.add(lampHead);
    lampPedestal.updateMatrixWorld(true);
    // Aim lamp housing along exact projection ray toward world-space SCROLL_CENTER
    lampHead.lookAt(SCROLL_CENTER);

    const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.11, 0.34, 24), gunmetalMat);
    lampBody.rotation.x = Math.PI / 2;
    lampBody.position.z = -0.08;
    lampHead.add(lampBody);

    const lampBezel = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.016, 12, 32), trimBrassMat);
    lampBezel.position.z = 0.09;
    lampHead.add(lampBezel);

    const lampLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.138, 28),
      new THREE.MeshBasicMaterial({ color: 0xffefc9 })
    );
    lampLens.position.z = 0.085;
    lampHead.add(lampLens);

    // Ultra-subtle volumetric optical light cone bridging Lamp -> Floating Sculpture
    const beamLen = LIGHT_POS.distanceTo(SCULPTURE_CENTER) * 1.05;
    const beamGeo = new THREE.CylinderGeometry(0.14, 1.32, beamLen, 32, 1, true);
    beamGeo.translate(0, -beamLen * 0.5, 0);
    beamGeo.rotateX(-Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffeed0,
      transparent: true,
      opacity: 0.016,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.z = 0.09;
    lampHead.add(beamMesh);

    this.scene.add(lampPedestal);

    // 3. Background Grand Xuan Paper Scroll Installation (Elevated & Unobstructed Hero Canvas)
    const scrollGroup = new THREE.Group();
    scrollGroup.position.copy(SCROLL_CENTER);

    // Silk brocade outer mounting backing (绫绢装裱)
    const mountMat = new THREE.MeshStandardMaterial({
      color: 0xd9cfb9,
      roughness: 0.90,
      metalness: 0.02,
      envMapIntensity: 0.04,
    });
    const mountMesh = new THREE.Mesh(new THREE.BoxGeometry(SCROLL_W + 0.62, SCROLL_H + 0.66, 0.06), mountMat);
    mountMesh.position.z = -0.04;
    scrollGroup.add(mountMesh);

    // Dark ebony/walnut scroll rollers (top & bottom) + antique brass end caps
    const walnutMat = new THREE.MeshStandardMaterial({
      color: 0x261c16,
      roughness: 0.52,
      metalness: 0.08,
      envMapIntensity: 0.45,
    });

    const rollerLen = SCROLL_W + 1.05;
    for (const sign of [-1, 1]) {
      const yPos = sign * (SCROLL_H * 0.5 + 0.36);
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, rollerLen, 24), walnutMat);
      roller.rotation.z = Math.PI / 2;
      roller.position.set(0, yPos, 0.02);
      scrollGroup.add(roller);

      for (const endSign of [-1, 1]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.24, 24), trimBrassMat);
        cap.rotation.z = Math.PI / 2;
        cap.position.set(endSign * (rollerLen * 0.5 + 0.09), yPos, 0.02);
        scrollGroup.add(cap);
      }
    }

    // Subtle gallery suspension rods above top roller
    for (const xSign of [-1, 1]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 3.6, 8), trimBrassMat);
      cord.position.set(xSign * (SCROLL_W * 0.42), SCROLL_H * 0.5 + 2.15, 0.0);
      scrollGroup.add(cord);
    }

    // Dark gallery shadow backdrop wall behind the scroll
    const backWallMat = new THREE.MeshStandardMaterial({
      color: 0x101619,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.06,
    });
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(34, 20), backWallMat);
    backWall.position.set(0, 0.0, -0.35);
    scrollGroup.add(backWall);

    // Main Xuan Paper Shadow-Receiving Canvas (zero IBL & fog so shadows drop to pure sumi-ink black!)
    const paperCanvas = createXuanPaperCanvas(1024, 640);
    const paperTex = new THREE.CanvasTexture(paperCanvas);
    paperTex.colorSpace = THREE.SRGBColorSpace;
    paperTex.anisotropy = maxAniso;
    this.xuanPaperTex = paperTex;

    const softShadowTaps = this.isSoftwareGl ? 8 : 16;

    const scrollPaperMat = new THREE.MeshStandardMaterial({
      map: paperTex,
      roughness: 0.98,
      metalness: 0.0,
      envMapIntensity: 0.0,
      fog: false,
    });
    applySoftShadowPenumbraShader(scrollPaperMat, softShadowTaps);
    const scrollPaperMesh = new THREE.Mesh(new THREE.PlaneGeometry(SCROLL_W, SCROLL_H), scrollPaperMat);
    scrollPaperMesh.receiveShadow = true;
    scrollPaperMesh.castShadow = false;
    scrollGroup.add(scrollPaperMesh);

    // Dedicated Deep-Ink Soft Shadow Layer directly over Xuan paper for rich, optically diffused sumi-ink edges
    const inkShadowMat = new THREE.ShadowMaterial({
      color: 0x050809,
      opacity: 0.82,
      transparent: true,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    applySoftShadowPenumbraShader(inkShadowMat, softShadowTaps);
    const inkShadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(SCROLL_W, SCROLL_H), inkShadowMat);
    inkShadowMesh.position.z = 0.004;
    inkShadowMesh.receiveShadow = true;
    inkShadowMesh.castShadow = false;
    inkShadowMesh.renderOrder = 1;
    scrollGroup.add(inkShadowMesh);

    // Reveal Ink-Bleed GLSL Overlay (renders above shadow only during post-solve REVEAL / POSTCARD bloom)
    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    dummyTex.needsUpdate = true;
    this.revealMaterial = createRevealShaderMaterial(dummyTex, dummyTex, paperTex);
    const revealMesh = new THREE.Mesh(new THREE.PlaneGeometry(SCROLL_W, SCROLL_H), this.revealMaterial);
    revealMesh.position.z = 0.012;
    revealMesh.renderOrder = 2;
    scrollGroup.add(revealMesh);

    this.scene.add(scrollGroup);

    // 4. Floating Sculpture Container Groups (centered on exact optical ray from LIGHT_POS -> SCROLL_CENTER)
    this.sculptureGroup.position.copy(SCULPTURE_CENTER);
    this.layer2Group.position.copy(SCULPTURE_CENTER);
    this.scene.add(this.sculptureGroup);
    this.scene.add(this.layer2Group);

    // 5. Subtle Atmospheric Light-Beam Dust Motes
    const moteCount = 85;
    const positions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const t = 0.08 + Math.random() * 0.88;
      positions[i * 3] = THREE.MathUtils.lerp(LIGHT_POS.x, SCROLL_CENTER.x, t) + (Math.random() - 0.5) * (1.2 + t * 5.8);
      positions[i * 3 + 1] = THREE.MathUtils.lerp(LIGHT_POS.y, SCROLL_CENTER.y, t) + (Math.random() - 0.5) * (0.9 + t * 3.8);
      positions[i * 3 + 2] = THREE.MathUtils.lerp(LIGHT_POS.z, SCROLL_CENTER.z, t) + (Math.random() - 0.5) * 1.4;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xe9dcb9,
      size: 0.036,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(moteGeo, moteMat);
    this.scene.add(this.dustPoints);
  }

  private updateCameraForAspect(aspect: number): void {
    const vFov = THREE.MathUtils.degToRad(38);
    const hFov = 2 * Math.atan(Math.tan(vFov * 0.5) * aspect);

    // 1. Wide Gallery Stage View: frames BOTH grand elevated scroll AND lower-left floating sculpture
    const isPortrait = aspect < 0.95;
    // reqStageW/H are HALF-extents divided by tan(fov/2) — i.e. the true distance needed to fit
    // that half-extent in view. (Using a full extent here parked the camera twice as far as needed,
    // which shrank the sculpture to unreadable specks, especially on phones.)
    const frameHalfW = isPortrait ? 5.0 : 5.2;
    const frameHalfH = isPortrait ? 5.2 : 3.95;
    const reqStageW = frameHalfW / Math.tan(hFov * 0.5);
    const reqStageH = frameHalfH / Math.tan(vFov * 0.5);
    const stageDist = Math.max(15.6, reqStageW, reqStageH);

    if (isPortrait) {
      this.camStagePos.set(0.2, 2.7, SCROLL_CENTER.z + stageDist + 0.8);
      this.camStageTarget.set(-0.1, 1.75, -2.5);
    } else {
      this.camStagePos.set(2.15, 2.85, SCROLL_CENTER.z + stageDist + 0.6);
      this.camStageTarget.set(-0.25, 1.95, -2.6);
    }

    // 2. Pure Frontal Scroll Focus View & Reveal View: sculpture sits completely below frustum so scroll is 100% unobstructed
    const reqScrollW = 5.05 / Math.tan(hFov * 0.5);
    const reqScrollH = 3.55 / Math.tan(vFov * 0.5);
    const scrollDist = Math.max(9.2, reqScrollW, reqScrollH);

    this.camScrollPos.set(0.0, SCROLL_CENTER.y, SCROLL_CENTER.z + scrollDist + 0.35);
    this.camScrollTarget.set(0.0, SCROLL_CENTER.y, SCROLL_CENTER.z);

    this.camRevealPos.set(0.0, SCROLL_CENTER.y, SCROLL_CENTER.z + scrollDist);
    this.camRevealTarget.set(0.0, SCROLL_CENTER.y, SCROLL_CENTER.z);
  }

  /**
   * Build extruded 3D polyhedral fragments via EXACT Inverse-Perspective Projection Slicing
   * along rays from LIGHT_POS -> SCROLL_CENTER so at Identity rotation every vertex casts its
   * shadow onto the exact 1:1 target coordinate (u, v) on the grand Xuan-paper scroll!
   */
  private buildPiecesIntoGroup(
    targetGroup: THREE.Group,
    pieces: SilhouettePieceDef[],
    depthSpread: number,
    zShift = 0
  ): void {
    this.clearGroup(targetGroup);

    // Map level depthSpread (~3.2..4.2) smoothly to compact optical ray spread around SCULPTURE_RAY_T0
    const spreadScale = THREE.MathUtils.clamp(depthSpread / 3.8, 0.85, 1.15);

    for (const piece of pieces) {
      if (piece.points.length < 3) continue;

      const tk = THREE.MathUtils.clamp(
        SCULPTURE_RAY_T0 + piece.depthFactor * SCULPTURE_RAY_SPREAD * spreadScale + zShift * 0.03,
        0.19,
        0.38
      );
      const dt = tk - SCULPTURE_RAY_T0;

      // Project silhouette polygon onto the flat XY slice plane at ray parameter tk.
      // Every plate is inflated by 0.4% about its own centroid: at this scale that is
      // sub-pixel on the paper, but it removes the hairline white seams that appear where
      // neighbouring plates sit at slightly different depths.
      const SEAM_INFLATE = 1.004;
      const ptCount = piece.points.length;
      let cu = 0;
      let cv = 0;
      for (const [u, v] of piece.points) {
        cu += u;
        cv += v;
      }
      cu /= ptCount;
      cv /= ptCount;

      const shape = new THREE.Shape();
      piece.points.forEach(([u, v], idx) => {
        const uu = cu + (u - cu) * SEAM_INFLATE;
        const vv = cv + (v - cv) * SEAM_INFLATE;
        const x = tk * (uu - 0.5) * SCROLL_W;
        const y = tk * (vv - 0.5) * SCROLL_H;
        if (idx === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();

      // Sleek sculpted thickness keeps perspective shadow edges razor-sharp without bloating fine pagoda/arch details
      const sculptedDepth = Math.max(0.028, piece.thickness * 0.16);
      const extrudeSettings: THREE.ExtrudeGeometryOptions = {
        depth: sculptedDepth,
        bevelEnabled: true,
        bevelThickness: 0.007,
        bevelSize: Math.min(0.0032, (piece.bevelSize ?? 0.015) * 0.22),
        bevelSegments: 2,
        curveSegments: 8,
      };

      const geom = new THREE.ExtrudeGeometry(shape, extrudeSettings);
      geom.translate(0, 0, -sculptedDepth * 0.5);
      geom.computeVertexNormals();

      // Normalize UV scale for crisp stone/bronze texture tiling on compact miniature sculpture
      const uvAttr = geom.attributes.uv;
      if (uvAttr) {
        for (let i = 0; i < uvAttr.count; i++) {
          uvAttr.setXY(i, uvAttr.getX(i) * 1.45, uvAttr.getY(i) * 1.45);
        }
        uvAttr.needsUpdate = true;
      }

      const baseMat = piece.material === 'bronze' ? this.bronzeMaterial : this.slateMaterial;
      const mat = baseMat.clone();
      const mesh = new THREE.Mesh(geom, mat);

      // Exact optical center offset relative to SCULPTURE_CENTER along LIGHT_TO_SCROLL ray
      const basePos = LIGHT_TO_SCROLL.clone().multiplyScalar(dt);
      mesh.position.copy(basePos);
      mesh.userData.basePos = basePos;
      mesh.userData.depthSign = Math.sign(piece.depthFactor || 1);
      mesh.castShadow = true;
      // Avoid fragment-to-fragment self-shadow acne so shadow.normalBias can stay ultra-low for airtight, razor-sharp ink projection
      mesh.receiveShadow = false;
      targetGroup.add(mesh);
    }
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0] as THREE.Mesh;
      group.remove(child);
      child.geometry?.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        child.material?.dispose();
      }
    }
  }

  public loadLevel(levelId: number): void {
    const level = LEVELS.find((l) => l.id === levelId) ?? LEVELS[0];
    this.currentLevel = level;
    this.grader.setLevel(level.pieces, level.depthSpread);
    this.lastFit = 0;
    this.lastCue = null;
    this.lockedAxis = 'none';
    this.keyHoldSince.clear();

    // 1. Build 3D fragmented sculptures
    this.buildPiecesIntoGroup(this.sculptureGroup, level.pieces, level.depthSpread, 0);
    if (level.layer2Pieces && level.layer2Pieces.length > 0) {
      this.buildPiecesIntoGroup(this.layer2Group, level.layer2Pieces, 1.35, 0.55);
      this.layer2Group.visible = true;
    } else {
      this.clearGroup(this.layer2Group);
      this.layer2Group.visible = false;
    }

    // 2. Generate exact Silhouette Mask Texture + Styled Xuan-Paper Silhouette Print
    this.currentSilhouetteTex?.dispose();    const silCanvas = createSilhouetteMaskCanvas(level, 1024, 640);
    const silTex = new THREE.CanvasTexture(silCanvas);
    silTex.minFilter = THREE.LinearFilter;
    silTex.magFilter = THREE.LinearFilter;
    this.currentSilhouetteTex = silTex;
    this.revealMaterial.uniforms.uSilhouetteTex.value = silTex;

    if (!this.silhouetteCanvases.has(level.id)) {
      this.silhouetteCanvases.set(level.id, createStyledSilhouetteCanvas(level, 1024, 640));
    }

    // 3. Load procedural high-res Guilin painting + real landmark photography when configured
    this.loadLevelArtworkTexture(level);

    // 4. Compute initial scrambled orientation directly (never spoil the complete target silhouette on level entry)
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

    // Start directly in the scrambled orientation so the Xuan paper always shows pure fragmented shadows
    this.currentQuat.copy(this.initialQuat);
    this.sculptureGroup.quaternion.copy(this.initialQuat);
    this.layer2Deg = level.initialLayer2Deg ?? 0;
    this.applyLayer2Transform();

    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.lightTiltY = 0;
    this.lastRollSliderDeg = 0;
    this.holdAlignedTime = 0;
    this.hintTimer = 0;
    this.hintNudgeActive = false;
    this.hintNudgeElapsed = 0;
    this.elapsedSeconds = 0;
    this.hintsUsed = 0;
    this.stars = 3;
    this.scrollRevealMode = 'photo';
    this.postcardBlend = 1.0;
    this.phase = 'INTRO';
    this.phaseTime = 0;

    // Reset reveal shader & begin subtle scrambled fragment entrance settle
    this.revealMaterial.uniforms.uProgress.value = 0;
    this.revealMaterial.uniforms.uProximityGlow.value = 0;
    this.revealMaterial.uniforms.uHintAlpha.value = 0;
    this.setFragmentsAppearance(0.05, 0.28, 0.0);

    this.audio.silenceLoop();
    this.emitHudSnapshot(true);
  }

  private setRealPhotoTexture(source: HTMLCanvasElement | HTMLImageElement): void {
    this.currentRealPhotoTex?.dispose();
    const tex = new THREE.Texture(source);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    this.currentRealPhotoTex = tex;
    this.revealMaterial.uniforms.uRealPhotoTex.value = tex;
    this.revealMaterial.uniformsNeedUpdate = true;
  }

  private preloadAllLevelPhotos(): void {
    for (const lvl of LEVELS) {
      if (this.loadedRealPhotos.has(lvl.id)) continue;
      const url = getCustomRealPhotoUrl(lvl.id);
      if (!url) continue;
      const img = new Image();
      if (/^https?:\/\//i.test(url)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (this.disposed) return;
        const cropped = createCroppedCoverCanvas(img, 1280, 800);
        this.loadedRealPhotos.set(lvl.id, cropped);
        this.artworkSources.set(lvl.id, cropped);
        if (this.currentLevel.id === lvl.id) {
          this.setRealPhotoTexture(cropped);
          this.artworkVersion += 1;
          this.emitHudSnapshot(true);
        }
      };
      img.src = url;
    }
  }

  private loadLevelArtworkTexture(level: LevelConfig): void {
    // If real photo is already preloaded/cached, bind it synchronously on frame 0
    const cachedReal = this.loadedRealPhotos.get(level.id);
    if (cachedReal) {
      this.artworkSources.set(level.id, cachedReal);
      this.setRealPhotoTexture(cachedReal);
      this.artworkVersion += 1;
      return;
    }

    // Immediate procedural placeholder while the bundled real photograph decodes (~5ms)
    const procCanvas = createProceduralGuilinCanvas(level, 1280, 800);
    this.artworkSources.set(level.id, procCanvas);
    this.setRealPhotoTexture(procCanvas);
    this.artworkVersion += 1;

    // Load authentic real-world Guilin photograph
    const customUrl = getCustomRealPhotoUrl(level.id);
    if (customUrl) {
      const img = new Image();
      if (/^https?:\/\//i.test(customUrl)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (this.disposed) return;
        const cropped = createCroppedCoverCanvas(img, 1280, 800);
        this.loadedRealPhotos.set(level.id, cropped);
        this.artworkSources.set(level.id, cropped);
        if (this.currentLevel.id === level.id) {
          this.setRealPhotoTexture(cropped);
          this.artworkVersion += 1;
          this.emitHudSnapshot(true);
        }
      };
      img.src = customUrl;
    }
  }

  /** Allows replacing the current level's scenery with a local/custom uploaded photo at runtime */
  public setCustomPhotoForCurrentLevel(imageUrl: string): void {
    const levelId = this.currentLevel.id;
    const img = new Image();
    if (/^https?:\/\//i.test(imageUrl)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (this.disposed) return;
      const cropped = createCroppedCoverCanvas(img, 1280, 800);
      this.loadedRealPhotos.set(levelId, cropped);
      this.artworkSources.set(levelId, cropped);
      if (this.currentLevel.id === levelId) {
        this.setRealPhotoTexture(cropped);
        this.artworkVersion += 1;
        this.emitHudSnapshot(true);
      }
    };
    img.src = imageUrl;
  }

  public getCurrentArtworkSource(): HTMLCanvasElement | HTMLImageElement | null {
    return this.artworkSources.get(this.currentLevel.id) ?? null;
  }

  public getCurrentSilhouetteCanvas(): HTMLCanvasElement | null {
    return this.silhouetteCanvases.get(this.currentLevel.id) ?? null;
  }

  /** Toggle the 3D Xuan-paper scroll view between restored silhouette and real Guilin photo in POSTCARD phase */
  public setScrollRevealMode(mode: ScrollRevealMode): void {
    this.scrollRevealMode = mode;
    this.emitHudSnapshot(true);
  }

  /** Switch camera between wide museum tableau ('stage') and unobstructed frontal scroll inspection ('scroll') */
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
    this.lightTiltY = 0;
    this.lastRollSliderDeg = 0;
    this.holdAlignedTime = 0;
    this.hintNudgeActive = false;
    this.hintTimer = 0;
    this.lastCue = null;
    this.phase = 'PLAYING';
    this.setFragmentsAppearance(1.0, 0.0, 0.0);
    this.emitHudSnapshot(true);
  }

  /**
   * Spoiler-free "灵犀" directional nudge.
   * Nudges only the axis that is actually off (measured by the shadow grader), stops 4° short of
   * the answer, and is capped per level — it teaches the direction, it never solves the puzzle.
   */
  public triggerHint(): void {
    this.audio.unlock();
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }
    if (this.phase !== 'PLAYING' || this.hintNudgeActive) return;
    if (this.hintsUsed >= this.maxHintsForLevel()) return;

    const errDeg = angularDistanceDeg(this.currentQuat, IDENTITY_QUAT);
    // Keep the nudge outside the level's own tolerance, so a hint can never finish the level
    // (level 1 tolerates 6°, so its floor is 7.2° rather than the usual 4°).
    const floorDeg = Math.max(4, this.currentLevel.toleranceDeg + 1.2);
    // Never waste a charge on an already-almost-aligned shadow (and never auto-solve).
    if (errDeg <= floorDeg) return;

    this.hintsUsed += 1;
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;

    if (this.currentLevel.controlMode === 'SINGLE_2DOF') {
      const yawDeg = THREE.MathUtils.radToDeg(this.yaw2D);
      const pitchDeg = THREE.MathUtils.radToDeg(this.pitch2D);
      const preferYaw = Math.abs(yawDeg) >= Math.abs(pitchDeg);

      // Remove ~2/3 of the remaining error on one axis, but never closer than the safe floor.
      const nudge = (deg: number): number => {
        if (Math.abs(deg) <= floorDeg + 0.5) return deg;
        const next = deg * 0.34;
        return Math.sign(next) * Math.max(floorDeg, Math.min(Math.abs(next), Math.abs(deg) - 1.5));
      };

      const nextYawDeg = preferYaw ? nudge(yawDeg) : yawDeg;
      const nextPitchDeg = preferYaw ? pitchDeg : nudge(pitchDeg);
      // Both axes are already parked on the floor: nothing left to teach, so refund the charge
      // instead of animating a no-op (the old 4° floor produced exactly this dead zone).
      if (Math.abs(nextYawDeg - yawDeg) < 1e-6 && Math.abs(nextPitchDeg - pitchDeg) < 1e-6) {
        this.hintsUsed -= 1;
        return;
      }

      this.hintStartYaw = this.yaw2D;
      this.hintStartPitch = this.pitch2D;
      this.hintTargetYaw = THREE.MathUtils.degToRad(nextYawDeg);
      this.hintTargetPitch = THREE.MathUtils.degToRad(nextPitchDeg);
    } else {
      this.hintStartQuat.copy(this.currentQuat);
      const ratio = errDeg > 20 ? 0.34 : 0.5;
      this.hintTargetQuat.copy(this.currentQuat).slerp(IDENTITY_QUAT, 1 - ratio);
      if (angularDistanceDeg(this.hintTargetQuat, IDENTITY_QUAT) < 5) {
        this.hintTargetQuat
          .copy(this.currentQuat)
          .slerp(IDENTITY_QUAT, 1 - Math.min(0.95, 5 / errDeg));
      }
    }

    this.hintNudgeActive = true;
    this.hintNudgeElapsed = 0;
    this.hintNudgeDuration = this.reducedMotion ? 0.22 : 0.6;
    this.hintTimer = this.hintNudgeDuration;
    this.audio.playHintChime();
    this.emitHudSnapshot(true);
  }

  private maxHintsForLevel(): number {
    return this.currentLevel.id === 1 ? 5 : 3;
  }

  /** Seconds budget that still earns the third star on this level */
  private starSecondsForLevel(): number {
    return Math.round(45 + this.currentLevel.pieces.length * 5);
  }

  public setLockedAxis(axis: LockedAxis): void {
    if (this.currentLevel.controlMode !== 'SINGLE_2DOF') return;
    this.lockedAxis = axis;
    this.emitHudSnapshot(true);
  }

  /** Cycle none -> 左右 -> 上下 -> none (keyboard "L" / lock button) */
  public toggleLockedAxis(): void {
    if (this.currentLevel.controlMode !== 'SINGLE_2DOF') return;
    this.lockedAxis = this.lockedAxis === 'none' ? 'yaw' : this.lockedAxis === 'yaw' ? 'pitch' : 'none';
    this.emitHudSnapshot(true);
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (this.dustPoints) this.dustPoints.visible = !reduced;
  }

  /** Accessibility: widen the acceptance window for players who need a gentler target */
  public setToleranceBoost(extraDeg: number): void {
    this.toleranceBoost = Math.max(0, Math.min(6, extraDeg));
    this.emitHudSnapshot(true);
  }

  public setMuted(muted: boolean): void {
    this.audio.unlock();
    this.audio.setMuted(muted);
  }

  public isMuted(): boolean {
    return this.audio.isMuted();
  }

  /** Slider handler for Level 2 (Fisherman raft alignment) */
  public setLayer2AngleDeg(deg: number): void {
    this.audio.unlock();
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }
    if (this.phase !== 'PLAYING') return;
    this.layer2Deg = THREE.MathUtils.clamp(deg, -70, 70);
    // Soft magnetic pull near 0°
    if (Math.abs(this.layer2Deg) < 2.2) {
      this.layer2Deg *= 0.88;
    }
    this.applyLayer2Transform();
    this.emitHudSnapshot(true);
  }

  /** Slider handler for Level 3 (In-plane Roll fine-tuning) */
  public setRollDeltaDeg(targetRollDeg: number): void {
    this.audio.unlock();
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }
    if (this.phase !== 'PLAYING' || this.currentLevel.controlMode !== 'FULL_3DOF') return;
    const delta = targetRollDeg - this.lastRollSliderDeg;
    this.lastRollSliderDeg = targetRollDeg;
    this._dqZ.setFromAxisAngle(AXIS_Z, THREE.MathUtils.degToRad(delta));
    this.currentQuat.premultiply(this._dqZ).normalize();
    this.sculptureGroup.quaternion.copy(this.currentQuat);
    this.emitHudSnapshot(true);
  }

  private applyLayer2Transform(): void {
    if (!this.layer2Group.visible) return;
    const rad = THREE.MathUtils.degToRad(this.layer2Deg);
    this.layer2Group.rotation.set(rad * 0.22, rad, rad * 0.08);
    this.layer2Group.position.set(
      SCULPTURE_CENTER.x + Math.sin(rad) * 0.45,
      SCULPTURE_CENTER.y + (1 - Math.cos(rad)) * 0.09,
      SCULPTURE_CENTER.z
    );
  }

  private skipIntroToPlaying(): void {
    this.currentQuat.copy(this.initialQuat);
    this.sculptureGroup.quaternion.copy(this.initialQuat);
    this.layer2Deg = this.currentLevel.initialLayer2Deg ?? 0;
    this.applyLayer2Transform();
    this.setFragmentsAppearance(1.0, 0.0, 0.0);
    this.phase = 'PLAYING';
    this.phaseTime = 0;
  }

  private setFragmentsAppearance(opacity: number, explodeOffset: number, proximityGlow: number): void {
    const applyToGroup = (grp: THREE.Group) => {
      for (const obj of grp.children) {
        const mesh = obj as THREE.Mesh;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const isTransparent = opacity < 0.995;
        if (mat.transparent !== isTransparent) {
          mat.transparent = isTransparent;
          mat.needsUpdate = true;
        }
        mat.opacity = opacity;
        mat.depthWrite = !isTransparent;
        mesh.castShadow = opacity > 0.35;
        mesh.visible = opacity > 0.015;

        const basePos = mesh.userData.basePos as THREE.Vector3 | undefined;
        const sign = (mesh.userData.depthSign as number) ?? 1;
        if (basePos) {
          mesh.position.copy(basePos).addScaledVector(LIGHT_RAY_DIR, sign * explodeOffset * 0.45);
        }

        // Subtle ethereal glow brightening on shard edges when approaching alignment
        mat.emissiveIntensity = 0.05 + proximityGlow * 0.34;
      }
    };
    applyToGroup(this.sculptureGroup);
    applyToGroup(this.layer2Group);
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
    window.addEventListener('resize', this.onResize);
  }

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (this.phase === 'REVEAL') {
      // Impatient players can tap through the ink bloom
      this.skipRevealToPostcard();
      return;
    }
    if (this.phase === 'SNAPPING' || this.phase === 'POSTCARD') return;
    if (this.phase === 'INTRO') {
      this.skipIntroToPlaying();
    }

    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1) {
      this.isDragging = true;
      this.isSecondaryDrag = e.button === 2 || e.shiftKey;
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
      // Mobile Two-Finger Gestures: Pinch to Zoom + Vertical/Twist for Layer 2 or Roll!
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      const midY = (pts[0].y + pts[1].y) * 0.5;

      const dDist = dist - this.lastPinchDist;
      const dMidY = midY - this.lastTwoFingerY;
      let dAngle = angle - this.lastTwoFingerAngle;
      if (dAngle > Math.PI) dAngle -= Math.PI * 2;
      if (dAngle < -Math.PI) dAngle += Math.PI * 2;

      this.targetCamZoom = THREE.MathUtils.clamp(this.targetCamZoom - dDist * 0.012, -1.6, 2.1);

      if (this.currentLevel.controlMode === 'DUAL_LAYER') {
        this.layer2Deg = THREE.MathUtils.clamp(this.layer2Deg - dMidY * 0.35, -70, 70);
        this.applyLayer2Transform();
      } else if (this.currentLevel.controlMode === 'FULL_3DOF') {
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

    const secondary = this.isSecondaryDrag || e.shiftKey;
    if (secondary) {
      if (this.currentLevel.controlMode === 'DUAL_LAYER') {
        this.layer2Deg = THREE.MathUtils.clamp(this.layer2Deg + (dx - dy) * 0.28, -70, 70);
        this.applyLayer2Transform();
      } else if (this.currentLevel.controlMode === 'FULL_3DOF') {
        this.velZ = -dx * 0.0055;
        this._dqZ.setFromAxisAngle(AXIS_Z, this.velZ);
        this.currentQuat.premultiply(this._dqZ).normalize();
        this.sculptureGroup.quaternion.copy(this.currentQuat);
      } else {
        // Level 1 secondary drag: gentle light elevation inspection
        this.lightTiltY = THREE.MathUtils.clamp(this.lightTiltY - dy * 0.008, -0.65, 0.65);
      }
      return;
    }

    // Primary rotation with subtle precision slowdown when Δθ < 6° (no auto pull-in)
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
    if (this.activePointers.size === 0) {
      this.isDragging = false;
      this.isSecondaryDrag = false;
    } else if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0];
      this.lastPointerX = remaining.x;
      this.lastPointerY = remaining.y;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (this.phase === 'REVEAL' || this.phase === 'POSTCARD') return;
    this.targetCamZoom = THREE.MathUtils.clamp(this.targetCamZoom + e.deltaY * 0.0025, -1.6, 2.2);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const code = e.code;

    if (code === 'KeyR') {
      this.resetCurrentLevel();
      return;
    }
    if (code === 'KeyV') {
      this.toggleViewMode();
      return;
    }
    if (code === 'Space' || code === 'KeyH') {
      e.preventDefault();
      this.triggerHint();
      return;
    }
    if (code === 'KeyL') {
      this.audio.unlock();
      this.toggleLockedAxis();
      return;
    }
    if (code === 'Escape' && this.phase === 'REVEAL') {
      this.skipRevealToPostcard();
      return;
    }

    if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(
        code
      )
    ) {
      e.preventDefault();
      this.audio.unlock();
      if (this.phase === 'INTRO') this.skipIntroToPlaying();
      if (this.phase !== 'PLAYING') return;
      const firstPress = !this.keysDown.has(code);
      this.keysDown.add(code);
      if (firstPress) {
        this.keyHoldSince.set(code, performance.now());
        if (!e.repeat) this.applyKeyStep(code, e.shiftKey);
      }
    }
  };

  /** One discrete keypress should move a measurable, predictable amount. */
  private applyKeyStep(code: string, fine: boolean): void {
    const stepDeg = fine ? 1.2 : 0.35;
    const d = THREE.MathUtils.degToRad(stepDeg);
    switch (code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.applyPrimaryRotationDelta(-d, 0);
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.applyPrimaryRotationDelta(d, 0);
        break;
      case 'ArrowUp':
      case 'KeyW':
        this.applyPrimaryRotationDelta(0, -d);
        break;
      case 'ArrowDown':
      case 'KeyS':
        this.applyPrimaryRotationDelta(0, d);
        break;
      default:
        break;
    }
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
    this.keyHoldSince.delete(e.code);
  };

  /** Tap-to-skip for the ink bloom reveal */
  private skipRevealToPostcard(): void {
    if (this.phase !== 'REVEAL') return;
    this.revealMaterial.uniforms.uProgress.value = 1;
    this.phase = 'POSTCARD';
    this.phaseTime = 0;
    this.scrollRevealMode = 'photo';
    this.postcardBlend = 1;
    this.setFragmentsAppearance(0, 0.5, 1);
    this.emitHudSnapshot(true);
  }

  private onResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.updateCameraForAspect(aspect);
    this.renderer.setSize(w, h);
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
    // Manual player input immediately takes over from any gentle hint nudge
    if (this.hintNudgeActive) {
      this.hintNudgeActive = false;
      this.hintTimer = 0;
    }
    if (this.currentLevel.controlMode === 'SINGLE_2DOF') {
      // Axis lock lets players tune one axis at a time instead of chasing both at once
      const dYaw = this.lockedAxis === 'yaw' ? 0 : deltaYaw;
      const dPitch = this.lockedAxis === 'pitch' ? 0 : deltaPitch;
      // Level 1: 2DOF Yaw + Pitch (locks Roll so novice players never flip the mountain upside-down)
      this.yaw2D += dYaw;
      this.pitch2D = THREE.MathUtils.clamp(this.pitch2D + dPitch, -1.35, 1.35);
      this._euler.set(this.pitch2D, this.yaw2D, 0, 'YXZ');
      this.currentQuat.setFromEuler(this._euler);
    } else {
      // Levels 2 & 3: World/Camera-space trackball quaternion rotation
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

    // Update ambient uniforms
    this.waterMaterial.uniforms.uTime.value = this.totalTime;
    this.revealMaterial.uniforms.uTime.value = this.totalTime;

    // Gentle light-beam dust drift
    if (this.dustPoints) {
      this.dustPoints.rotation.y = Math.sin(this.totalTime * 0.08) * 0.06;
      this.dustPoints.position.y = Math.sin(this.totalTime * 0.25) * 0.12;
    }

    // Never show any silhouette hint outline on the Xuan paper
    this.revealMaterial.uniforms.uHintAlpha.value = 0;

    // Gentle directional hint nudge animation (pure physical fragment rotation, zero outline spoiler)
    if (this.hintNudgeActive && this.phase === 'PLAYING') {
      this.hintNudgeElapsed += dt;
      const t = Math.min(1, this.hintNudgeElapsed / this.hintNudgeDuration);
      const eased = easeInOutCubic(t);
      if (this.currentLevel.controlMode === 'SINGLE_2DOF') {
        this.yaw2D = THREE.MathUtils.lerp(this.hintStartYaw, this.hintTargetYaw, eased);
        this.pitch2D = THREE.MathUtils.lerp(this.hintStartPitch, this.hintTargetPitch, eased);
        this._euler.set(this.pitch2D, this.yaw2D, 0, 'YXZ');
        this.currentQuat.setFromEuler(this._euler);
      } else {
        this.currentQuat.copy(this.hintStartQuat).slerp(this.hintTargetQuat, eased);
      }
      this.sculptureGroup.quaternion.copy(this.currentQuat);
      this.hintTimer = Math.max(0, this.hintNudgeDuration - this.hintNudgeElapsed);
      if (t >= 1) {
        this.hintNudgeActive = false;
        this.hintTimer = 0;
        this.emitHudSnapshot(true);
      }
    } else if (this.hintTimer > 0) {
      this.hintTimer = Math.max(0, this.hintTimer - dt);
    }

    // Return gentle secondary light tilt smoothly toward optical axis when released
    if (!this.isSecondaryDrag && Math.abs(this.lightTiltY) > 0.001) {
      this.lightTiltY = THREE.MathUtils.damp(this.lightTiltY, 0, 5.5, dt);
    }
    this.keyLight.position.set(LIGHT_POS.x, LIGHT_POS.y + this.lightTiltY * 0.5, LIGHT_POS.z);

    let proximity = 0;
    let angularSpeed = 0;

    // Active play camera target based on Stage Tableau vs Frontal Scroll mode
    const activePlayPos = this.viewMode === 'scroll' ? this.camScrollPos : this.camStagePos;
    const activePlayTarget = this.viewMode === 'scroll' ? this.camScrollTarget : this.camStageTarget;

    // =========================================================================
    // STATE MACHINE UPDATE
    // =========================================================================
    if (this.phase === 'INTRO') {
      this.phaseTime += dt;
      // 0.0s - 0.65s: Scrambled fragments gently materialize & settle into place (zero silhouette spoiler!)
      const t = Math.min(1, this.phaseTime / 0.65);
      const eased = easeOutCubic(t);
      this.setFragmentsAppearance(0.05 + eased * 0.95, (1 - eased) * 0.28, 0.0);

      this.currentCamPos.lerp(activePlayPos, 1 - Math.exp(-5.0 * dt));
      this.currentCamTarget.lerp(activePlayTarget, 1 - Math.exp(-5.0 * dt));

      if (t >= 1) {
        this.setFragmentsAppearance(1.0, 0.0, 0.0);
        this.phase = 'PLAYING';
        this.phaseTime = 0;
        this.emitHudSnapshot(true);
      }
    } else if (this.phase === 'PLAYING') {
      this.elapsedSeconds += dt;

      // 1. Keyboard precision fine-tuning (WASD / Arrow keys / Q-E)
      const nowMs = performance.now();
      let keyHeldLongEnough = false;
      if (this.keysDown.size > 0) {
        keyHeldLongEnough = true;
        for (const key of this.keysDown) {
          if (nowMs - (this.keyHoldSince.get(key) ?? nowMs) < 260) {
            keyHeldLongEnough = false;
            break;
          }
        }
      }
      const keyRotSpeed = keyHeldLongEnough ? 0.105 * dt : 0;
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
        if (this.currentLevel.controlMode === 'DUAL_LAYER') {
          this.layer2Deg = THREE.MathUtils.clamp(this.layer2Deg + dir * 32 * dt, -70, 70);
          this.applyLayer2Transform();
        } else if (this.currentLevel.controlMode === 'FULL_3DOF') {
          this._dqZ.setFromAxisAngle(AXIS_Z, dir * keyRotSpeed);
          this.currentQuat.premultiply(this._dqZ).normalize();
          this.sculptureGroup.quaternion.copy(this.currentQuat);
        }
      }

      // 2. Momentum inertia damping after pointer release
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

      // 3. Strict quaternion angular distance check (no automatic post-release pull-in)
      const peaksErrDeg = angularDistanceDeg(this.currentQuat, IDENTITY_QUAT);
      const layer2ErrDeg = this.currentLevel.controlMode === 'DUAL_LAYER' ? Math.abs(this.layer2Deg) : 0;
      const combinedErrDeg = Math.max(peaksErrDeg, layer2ErrDeg);

      // 4. Progressive Feedback (Δθ < 22°) + measured optical fit
      proximity = THREE.MathUtils.clamp(1 - combinedErrDeg / 22.0, 0, 1);

      // Grade the actual cast shadow against the authored silhouette a few times per second.
      // This is what makes "looks right" and "is right" agree, and it gives the HUD a real
      // direction to point at instead of a guessed sign.
      if (nowMs >= this.nextGradeAt) {
        this.nextGradeAt = nowMs + 110;
        let yawRad = this.yaw2D;
        let pitchRad = this.pitch2D;
        if (this.currentLevel.controlMode !== 'SINGLE_2DOF') {
          this._euler.setFromQuaternion(this.currentQuat, 'YXZ');
          yawRad = this._euler.y;
          pitchRad = this._euler.x;
        }
        this.lastFit = this.grader.grade(yawRad, pitchRad).iou;

        // Direction comes from the signed residual: exact by construction and always in
        // agreement with the gauges. (A one-step IoU probe can flip sign while the shadow is
        // heavily distorted, which is worse than useless for the player.)
        const rawYawDeg = THREE.MathUtils.radToDeg(yawRad);
        const rawPitchDeg = THREE.MathUtils.radToDeg(pitchRad);
        if (Math.abs(rawYawDeg) < 0.35 && Math.abs(rawPitchDeg) < 0.35) {
          this.lastCue = null;
        } else if (Math.abs(rawYawDeg) >= Math.abs(rawPitchDeg)) {
          this.lastCue = rawYawDeg > 0 ? 'yaw-' : 'yaw+';
        } else {
          this.lastCue = rawPitchDeg > 0 ? 'pitch-' : 'pitch+';
        }
      }
      const fitProximity = THREE.MathUtils.clamp((this.lastFit - 0.62) / 0.38, 0, 1);
      proximity = Math.max(proximity, fitProximity);
      this.revealMaterial.uniforms.uProximityGlow.value = THREE.MathUtils.damp(
        this.revealMaterial.uniforms.uProximityGlow.value,
        Math.pow(proximity, 1.35),
        6.0,
        dt
      );
      this.waterMaterial.uniforms.uProximity.value = THREE.MathUtils.damp(
        this.waterMaterial.uniforms.uProximity.value,
        proximity,
        5.0,
        dt
      );
      this.setFragmentsAppearance(1.0, 0.0, proximity);

      // Compute angular speed for wood/stone audio friction + water ripple excitation
      const frameDeltaRad = 2 * Math.acos(Math.min(1, Math.abs(this._prevQuat.dot(this.currentQuat))));
      angularSpeed = frameDeltaRad / Math.max(dt, 0.008);
      this.waterMaterial.uniforms.uExcite.value = THREE.MathUtils.damp(
        this.waterMaterial.uniforms.uExcite.value,
        Math.min(1.0, angularSpeed * 0.55),
        4.5,
        dt
      );
      this.audio.updatePlaying(angularSpeed, proximity);

      // 5. Alignment Snap Trigger (Δθ <= toleranceDeg & released or held steady 0.35s)
      if (combinedErrDeg <= this.currentLevel.toleranceDeg + this.toleranceBoost) {
        this.holdAlignedTime += dt;
        if (!this.isDragging || this.holdAlignedTime >= 0.35) {
          this.phase = 'SNAPPING';
          this.phaseTime = 0;
          this.snapStartQuat.copy(this.currentQuat);
          this.snapStartLayer2Deg = this.layer2Deg;
          this.velX = 0;
          this.velY = 0;
          this.velZ = 0;
          this.isDragging = false;
          this.hintTimer = 0;
          this.stars = this.computeStars();
          this.audio.playRevealChord();
          this.emitHudSnapshot(true);
        }
      } else {
        this.holdAlignedTime = 0;
      }

      // Smooth Play Camera with zoom and stage/scroll preset transition
      this.camZoom = THREE.MathUtils.damp(this.camZoom, this.targetCamZoom, 7.0, dt);
      this._tmpVec.copy(activePlayPos);
      this._tmpVec.z += this.camZoom;
      this.currentCamPos.lerp(this._tmpVec, 1 - Math.exp(-5.5 * dt));
      this.currentCamTarget.lerp(activePlayTarget, 1 - Math.exp(-5.5 * dt));
    } else if (this.phase === 'SNAPPING') {
      this.phaseTime += dt;
      // Stage 1 (0.68s): Snap cleanly into exact identity so the restored silhouette locks razor-sharp on Xuan paper
      const t = Math.min(1, this.phaseTime / 0.68);
      const eased = easeInOutCubic(t);
      this.currentQuat.copy(this.snapStartQuat).slerp(IDENTITY_QUAT, eased);
      this.sculptureGroup.quaternion.copy(this.currentQuat);

      if (this.currentLevel.controlMode === 'DUAL_LAYER') {
        this.layer2Deg = THREE.MathUtils.lerp(this.snapStartLayer2Deg, 0, eased);
        this.applyLayer2Transform();
      }
      this.revealMaterial.uniforms.uProximityGlow.value = 1.0;
      this.waterMaterial.uniforms.uProximity.value = 1.0;

      // Gently start centering camera toward the completed silhouette
      this.currentCamPos.lerp(this.camRevealPos, 1 - Math.exp(-1.6 * dt));
      this.currentCamTarget.lerp(this.camRevealTarget, 1 - Math.exp(-1.8 * dt));

      if (t >= 1) {
        this.phase = 'REVEAL';
        this.phaseTime = 0;
        this.emitHudSnapshot(true);
      }
    } else if (this.phase === 'REVEAL') {
      this.phaseTime += dt;
      // Stage 2A (0.0s -> 0.40s): Hold crisp restored shadow silhouette before ink blooms into the real Guilin photo
      // Stage 2B (0.40s -> 1.85s): Ink-bleed GLSL reveal smoothly blooms from silhouette into real Guilin photograph
      const silhouetteHold = 0.4;
      const bloomDuration = 1.45;
      const bloomT = THREE.MathUtils.clamp((this.phaseTime - silhouetteHold) / bloomDuration, 0, 1);
      this.revealMaterial.uniforms.uProgress.value = easeInOutCubic(bloomT);

      // Fade 3D floating shards cleanly right as the ink-bleed starts blooming into the real photograph
      const fadeT = THREE.MathUtils.clamp((this.phaseTime - 0.35) / 0.95, 0, 1);
      const fragOpacity = 1 - easeOutCubic(fadeT);
      this.setFragmentsAppearance(fragOpacity, fadeT * 0.45, 1.0);

      // Camera glides smoothly to centered frontal gallery framing of the living Guilin scroll
      this.currentCamPos.lerp(this.camRevealPos, 1 - Math.exp(-3.4 * dt));
      this.currentCamTarget.lerp(this.camRevealTarget, 1 - Math.exp(-3.8 * dt));

      if (bloomT >= 1) {
        this.phase = 'POSTCARD';
        this.phaseTime = 0;
        this.scrollRevealMode = 'photo';
        this.postcardBlend = 1.0;
        this.setFragmentsAppearance(0, 0.5, 1.0);
        this.emitHudSnapshot(true);
      }
    } else if (this.phase === 'POSTCARD') {
      // Smoothly transition between real Guilin photo (1.0) and restored silhouette cast shadow (0.0) on the 3D scroll
      const targetBlend = this.scrollRevealMode === 'photo' ? 1.0 : 0.0;
      this.postcardBlend = THREE.MathUtils.damp(this.postcardBlend, targetBlend, 5.5, dt);
      this.revealMaterial.uniforms.uProgress.value = this.postcardBlend;
      this.revealMaterial.uniforms.uProximityGlow.value = 1.0;

      const fragOpacity = THREE.MathUtils.clamp(1 - this.postcardBlend * 1.4, 0, 1);
      this.setFragmentsAppearance(fragOpacity, (1 - fragOpacity) * 0.35, 1.0);

      this.currentCamPos.lerp(this.camRevealPos, 1 - Math.exp(-3.0 * dt));
      this.currentCamTarget.lerp(this.camRevealTarget, 1 - Math.exp(-3.0 * dt));
    }

    // Apply camera transform
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentCamTarget);

    // Render frame
    this.renderer.render(this.scene, this.camera);

    // Emit throttled HUD snapshots (~15Hz) so React UI updates smoothly without jank
    if (now - this.lastHudEmit > 68) {
      this.emitHudSnapshot(false);
      this.lastHudEmit = now;
    }

    this.scheduleNextFrame();
  }

  private computeStars(): number {
    // Time budget scales with the number of fragments, so dense levels are not punished twice.
    const budget = this.starSecondsForLevel();
    if (this.hintsUsed === 0 && this.elapsedSeconds <= budget) return 3;
    if (this.hintsUsed <= 1 && this.elapsedSeconds <= budget * 1.8) return 2;
    return 1;
  }

  private emitHudSnapshot(force: boolean): void {
    const peaksErrDeg = angularDistanceDeg(this.currentQuat, IDENTITY_QUAT);
    const layer2ErrDeg = this.currentLevel.controlMode === 'DUAL_LAYER' ? Math.abs(this.layer2Deg) : 0;
    const combinedErrDeg = Math.max(peaksErrDeg, layer2ErrDeg);
    const proximity =
      this.phase === 'SNAPPING' || this.phase === 'REVEAL' || this.phase === 'POSTCARD'
        ? 1
        : THREE.MathUtils.clamp(1 - combinedErrDeg / 22.0, 0, 1);

    this._euler.setFromQuaternion(this.currentQuat, 'YXZ');
    const rollDeg = Math.round(THREE.MathUtils.radToDeg(this._euler.z));

    if (force) {
      this.lastHudEmit = performance.now();
    }

    const revealStage: ScrollRevealMode =
      this.phase === 'POSTCARD'
        ? this.scrollRevealMode
        : this.phase === 'REVEAL' && this.phaseTime >= 0.4
          ? 'photo'
          : 'silhouette';

    this.onSnapshot({
      levelId: this.currentLevel.id,
      phase: this.phase,
      proximity,
      fit: this.phase === 'PLAYING' ? this.lastFit : proximity,
      cue: this.lastCue,
      yawResidualDeg:
        this.currentLevel.controlMode === 'SINGLE_2DOF'
          ? Math.round(THREE.MathUtils.radToDeg(this.yaw2D) * 10) / 10
          : Math.round(THREE.MathUtils.radToDeg(this._euler.y) * 10) / 10,
      pitchResidualDeg:
        this.currentLevel.controlMode === 'SINGLE_2DOF'
          ? Math.round(THREE.MathUtils.radToDeg(this.pitch2D) * 10) / 10
          : Math.round(THREE.MathUtils.radToDeg(this._euler.x) * 10) / 10,
      lockedAxis: this.currentLevel.controlMode === 'SINGLE_2DOF' ? this.lockedAxis : 'none',
      hintsRemaining: Math.max(0, this.maxHintsForLevel() - this.hintsUsed),
      starSeconds: this.starSecondsForLevel(),
      peaksAligned: peaksErrDeg <= this.currentLevel.toleranceDeg,
      layer2Aligned: layer2ErrDeg <= this.currentLevel.toleranceDeg,
      layer2Deg: Math.round(this.layer2Deg),
      rollDeg,
      elapsedSeconds: this.elapsedSeconds,
      hintsUsed: this.hintsUsed,
      stars: this.stars,
      hintActive: this.hintTimer > 0,
      revealStage,
      viewMode: this.viewMode,
      artworkVersion: this.artworkVersion,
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
    window.removeEventListener('resize', this.onResize);

    this.clearGroup(this.sculptureGroup);
    this.clearGroup(this.layer2Group);
    this.currentSilhouetteTex?.dispose();
    this.currentRealPhotoTex?.dispose();
    this.xuanPaperTex?.dispose();
    this.slateMaterial?.dispose();
    this.bronzeMaterial?.dispose();
    this.waterMaterial?.dispose();
    this.revealMaterial?.dispose();
    this.renderer?.dispose();
  }
}
