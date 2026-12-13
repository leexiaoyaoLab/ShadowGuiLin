import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  Columns2,
  Compass,
  Download,
  Eye,
  GraduationCap,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { BackgroundSoundscapeManager } from './backgroundSoundscape';
import { DifficultyTier, LEVELS, MAIN_LEVELS } from './levels';
import {
  createProceduralGuilinCanvas,
  createStyledSilhouetteCanvas,
  generatePostcardDataUrl,
} from './proceduralArt';
import { EngineHudSnapshot, ScrollRevealMode, ShadowPuzzleEngine } from './shadowPuzzleEngine';

const LEGACY_STORAGE_KEY = 'shadow_of_guilin_progress_v1';
const STORAGE_KEY_V2 = 'shadow_of_guilin_progress_v2';
const TUTORIAL_DONE_KEY = 'shadow_of_guilin_tutorial_done_v1';

function isTutorialCompleted(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

function markTutorialCompleted(): void {
  try {
    window.localStorage.setItem(TUTORIAL_DONE_KEY, '1');
  } catch {
    // Ignore storage quota errors
  }
}

function formatChapterIndex(levelId: number): string {
  if (levelId === 0) return '序';
  return String(levelId).padStart(2, '0');
}

function getShortLandmarkName(location: string): string {
  const parts = location.split('·').map((s) => s.trim());
  return parts[parts.length - 1] || location;
}

function getDifficultyAccentText(tier: DifficultyTier): string {
  switch (tier) {
    case 'TUTORIAL':
      return 'text-[#a8d8e6]';
    case 'NOVICE':
      return 'text-[#9bd0c2]';
    case 'ADEPT':
      return 'text-[#e5c57b]';
    case 'LAYERED':
      return 'text-[#e8b482]';
    case 'MASTER':
      return 'text-[#e39c90]';
  }
}

interface LevelProgressRecord {
  stars: number;
  bestSeconds: number | null;
  speedrun: boolean;
  noHint: boolean;
  perfect: boolean;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function loadSavedProgress(): Record<number, LevelProgressRecord> {
  try {
    const rawV2 = window.localStorage.getItem(STORAGE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Record<string, Partial<LevelProgressRecord>>;
      const out: Record<number, LevelProgressRecord> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const id = Number(k);
        if (Number.isFinite(id) && v && typeof v.stars === 'number') {
          out[id] = {
            stars: v.stars,
            bestSeconds: typeof v.bestSeconds === 'number' ? v.bestSeconds : null,
            speedrun: Boolean(v.speedrun),
            noHint: Boolean(v.noHint),
            perfect: Boolean(v.perfect) || v.stars >= 3,
          };
        }
      }
      return out;
    }

    const rawLegacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!rawLegacy) return {};
    const parsedLegacy = JSON.parse(rawLegacy) as Record<string, number>;
    const migrated: Record<number, LevelProgressRecord> = {};
    for (const [k, v] of Object.entries(parsedLegacy)) {
      const id = Number(k);
      if (Number.isFinite(id) && typeof v === 'number' && v > 0) {
        migrated[id] = {
          stars: v,
          bestSeconds: null,
          speedrun: false,
          noHint: v >= 3,
          perfect: v >= 3,
        };
      }
    }
    return migrated;
  } catch {
    return {};
  }
}

/** Custom thin-stroke Hint lightbulb-question glyph matching the serene ink-mist UI aesthetic */
function HintBulbIcon({ className = 'w-[18px] h-[18px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M9.5 18h5" />
      <path d="M10.5 21h3" />
      <path d="M12 3a6.5 6.5 0 0 0-4.2 11.45c.72.62 1.2 1.48 1.33 2.43l.07.62h5.6l.07-.62c.13-.95.61-1.81 1.33-2.43A6.5 6.5 0 0 0 12 3Z" />
      <path d="M10.65 8.6a1.45 1.45 0 0 1 2.75.65c0 .95-1.4 1.35-1.4 2.25" />
      <circle cx="12" cy="14" r="0.55" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ShadowPuzzleEngine | null>(null);
  const soundscapeRef = useRef<BackgroundSoundscapeManager | null>(null);

  const [tutorialDone, setTutorialDone] = useState<boolean>(() => isTutorialCompleted());
  const initialLevelIdRef = useRef<number>(1);

  const [hud, setHud] = useState<EngineHudSnapshot>({
    levelId: initialLevelIdRef.current,
    phase: 'INTRO',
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
    hintsRemaining: 3,
    hintLimit: 3,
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
    webglUnavailable: false,
  });

  const [muted, setMuted] = useState(false);
  const [chapterPickerOpen, setChapterPickerOpen] = useState(false);
  const [hidePostcardModal, setHidePostcardModal] = useState(false);
  const [silhouettePreviewUrl, setSilhouettePreviewUrl] = useState<string>('');
  const [illustrationPreviewUrl, setIllustrationPreviewUrl] = useState<string>('');
  const [compareMode, setCompareMode] = useState<'single' | 'slider'>('single');
  const [compareSplit, setCompareSplit] = useState<number>(50);
  const [rollDialValue, setRollDialValue] = useState<number>(0);
  const rollDialPrevRef = useRef<number>(0);
  const [saveFeedback, setSaveFeedback] = useState(false);
  const [levelProgress, setLevelProgress] = useState<Record<number, LevelProgressRecord>>(() =>
    loadSavedProgress()
  );

  const currentLevel = useMemo(
    () => LEVELS.find((l) => l.id === hud.levelId) ?? LEVELS[0],
    [hud.levelId]
  );
  const tutorialLevel = LEVELS[0];

  // Mount Three.js WebGL engine once inside isolated ref container
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const engine = new ShadowPuzzleEngine(
      mountEl,
      (snapshot) => {
        setHud(snapshot);
      },
      initialLevelIdRef.current
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Mount scene-adaptive background soundscape manager
  useEffect(() => {
    const soundscape = new BackgroundSoundscapeManager();
    soundscapeRef.current = soundscape;

    const unlockOnGesture = () => {
      soundscape.unlock();
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
      soundscape.dispose();
      soundscapeRef.current = null;
    };
  }, []);

  useEffect(() => {
    soundscapeRef.current?.setLevelScene(hud.levelId);
  }, [hud.levelId]);

  useEffect(() => {
    const shouldDuck = hud.phase === 'SNAPPING' || hud.phase === 'REVEAL';
    soundscapeRef.current?.setDucked(shouldDuck);
  }, [hud.phase]);

  useEffect(() => {
    soundscapeRef.current?.setMuted(muted);
  }, [muted]);

  // Escape closes open gallery or postcard modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (chapterPickerOpen) {
        setChapterPickerOpen(false);
      } else if (hud.phase === 'POSTCARD' && !hidePostcardModal) {
        setHidePostcardModal(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chapterPickerOpen, hud.phase, hidePostcardModal]);

  useEffect(() => {
    if (hud.phase === 'POSTCARD') {
      const silCanvas =
        engineRef.current?.getCurrentSilhouetteCanvas() ??
        createStyledSilhouetteCanvas(currentLevel, 1024, 640);
      setSilhouettePreviewUrl(silCanvas.toDataURL('image/png'));
      setIllustrationPreviewUrl(currentLevel.illustrationAsset);
    }
  }, [hud.phase, hud.levelId, hud.artworkVersion, currentLevel]);

  useEffect(() => {
    if (hud.phase === 'POSTCARD') {
      setHidePostcardModal(false);
      setChapterPickerOpen(false);
      setCompareMode('single');
      setCompareSplit(50);
      if (hud.levelId === 0) {
        markTutorialCompleted();
        setTutorialDone(true);
      } else {
        setLevelProgress((prev) => {
          const existing = prev[hud.levelId];
          const runSec = Math.max(1, Math.round(hud.elapsedSeconds));
          const lvlSpeedrunLimit = LEVELS.find((l) => l.id === hud.levelId)?.speedrunSec ?? 30;
          const earnedSpeedrun = hud.elapsedSeconds <= lvlSpeedrunLimit;
          const earnedNoHint = hud.hintsUsed === 0;
          const earnedPerfect = hud.stars >= 3;

          const nextRecord: LevelProgressRecord = {
            stars: Math.max(existing?.stars ?? 0, hud.stars),
            bestSeconds:
              existing?.bestSeconds != null ? Math.min(existing.bestSeconds, runSec) : runSec,
            speedrun: Boolean(existing?.speedrun) || earnedSpeedrun,
            noHint: Boolean(existing?.noHint) || earnedNoHint,
            perfect: Boolean(existing?.perfect) || earnedPerfect,
          };

          if (
            existing &&
            existing.stars === nextRecord.stars &&
            existing.bestSeconds === nextRecord.bestSeconds &&
            existing.speedrun === nextRecord.speedrun &&
            existing.noHint === nextRecord.noHint &&
            existing.perfect === nextRecord.perfect
          ) {
            return prev;
          }

          const next = { ...prev, [hud.levelId]: nextRecord };
          try {
            window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(next));
          } catch {
            // Ignore storage quota errors
          }
          return next;
        });
      }
    } else {
      setHidePostcardModal(false);
    }
  }, [hud.phase, hud.levelId, hud.stars, hud.elapsedSeconds, hud.hintsUsed]);

  const handleSelectLevel = useCallback((levelId: number) => {
    setHidePostcardModal(false);
    setChapterPickerOpen(false);
    engineRef.current?.loadLevel(levelId);
  }, []);

  const handleSkipTutorial = useCallback(() => {
    markTutorialCompleted();
    setTutorialDone(true);
    handleSelectLevel(1);
  }, [handleSelectLevel]);

  const handleNextLevel = useCallback(() => {
    if (hud.levelId === 0) {
      markTutorialCompleted();
      setTutorialDone(true);
      handleSelectLevel(1);
      return;
    }
    const nextId = hud.levelId >= MAIN_LEVELS.length ? 1 : hud.levelId + 1;
    handleSelectLevel(nextId);
  }, [hud.levelId, handleSelectLevel]);

  const handleReset = useCallback(() => {
    setHidePostcardModal(false);
    engineRef.current?.resetCurrentLevel();
  }, []);

  const handleHint = useCallback(() => {
    engineRef.current?.triggerHint();
  }, []);

  const handleToggleViewMode = useCallback(() => {
    engineRef.current?.toggleViewMode();
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    engineRef.current?.setMuted(next);
    if (!next) {
      soundscapeRef.current?.unlock();
    }
    soundscapeRef.current?.setMuted(next);
  }, [muted]);

  const handleReplay = useCallback(() => {
    setHidePostcardModal(false);
    engineRef.current?.loadLevel(hud.levelId);
  }, [hud.levelId]);

  const handleSavePostcard = useCallback(() => {
    const artSource =
      engineRef.current?.getCurrentIllustrationCanvas() ??
      createProceduralGuilinCanvas(currentLevel, 1600, 1000);
    const silSource =
      engineRef.current?.getCurrentSilhouetteCanvas() ??
      createStyledSilhouetteCanvas(currentLevel, 1024, 640);
    const dataUrl = generatePostcardDataUrl({
      level: currentLevel,
      artworkSource: artSource,
      silhouetteSource: silSource,
      elapsedSeconds: hud.elapsedSeconds,
      stars: hud.stars,
    });
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `寻影桂林_${currentLevel.title}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setSaveFeedback(true);
    window.setTimeout(() => setSaveFeedback(false), 2000);
  }, [currentLevel, hud.elapsedSeconds, hud.stars]);

  const handleToggleScrollRevealMode = useCallback((mode: ScrollRevealMode) => {
    engineRef.current?.setScrollRevealMode(mode);
  }, []);

  const showPostcard = hud.phase === 'POSTCARD' && !hidePostcardModal;
  const isPlayingOrIntro = hud.phase === 'INTRO' || hud.phase === 'PLAYING';
  const proximityPct = Math.round(hud.proximity * 100);
  const solvedCount = MAIN_LEVELS.filter((l) => (levelProgress[l.id]?.stars ?? 0) > 0).length;
  const totalBadgesEarned = useMemo(
    () =>
      MAIN_LEVELS.reduce((sum, lvl) => {
        const rec = levelProgress[lvl.id];
        if (!rec) return sum;
        return sum + (rec.speedrun ? 1 : 0) + (rec.noHint ? 1 : 0) + (rec.perfect ? 1 : 0);
      }, 0),
    [levelProgress]
  );
  const totalBadgesPossible = MAIN_LEVELS.length * 3;
  const isTutorialLevel = currentLevel.id === 0;
  const tutorialStep: 1 | 2 | 3 =
    hud.proximity >= 0.52 ? 3 : hud.userMoved || hud.proximity >= 0.16 ? 2 : 1;
  const runEarnedSpeedrun = !isTutorialLevel && hud.elapsedSeconds <= currentLevel.speedrunSec;
  const runEarnedNoHint = !isTutorialLevel && hud.hintsUsed === 0;
  const runEarnedPerfect = !isTutorialLevel && hud.stars >= 3;
  const landmarkName = getShortLandmarkName(currentLevel.location);

  // Clean 3-dot main chapter progress rhythm in the top-right corner
  const mobileDotLevels = useMemo(() => {
    const idx = MAIN_LEVELS.findIndex((l) => l.id === hud.levelId);
    const safeIdx = idx >= 0 ? idx : 0;
    const start = Math.max(0, Math.min(MAIN_LEVELS.length - 3, safeIdx - 1));
    return MAIN_LEVELS.slice(start, start + 3);
  }, [hud.levelId]);

  const handleLayer2Slider = useCallback((deg: number) => {
    engineRef.current?.setLayer2AngleDeg(deg);
  }, []);

  const handleLightTiltSlider = useCallback((tiltY: number) => {
    engineRef.current?.setLightTiltY(tiltY);
  }, []);

  const handleRollDialChange = useCallback((nextVal: number) => {
    const delta = nextVal - rollDialPrevRef.current;
    rollDialPrevRef.current = nextVal;
    setRollDialValue(nextVal);
    if (Math.abs(delta) > 0.01) {
      engineRef.current?.rotateRollDeg(delta);
    }
  }, []);

  const handleRollDialRelease = useCallback(() => {
    rollDialPrevRef.current = 0;
    setRollDialValue(0);
  }, []);

  const handleStepRoll = useCallback((deltaDeg: number) => {
    engineRef.current?.rotateRollDeg(deltaDeg);
  }, []);

  // Sub-dimension alignment breakdown for multi-variable levels (zero opaque waiting)
  const subDimStatus = useMemo(() => {
    if (hud.phase !== 'PLAYING') return null;
    const isDual = currentLevel.controlMode === 'DUAL_LAYER';
    if (isDual && hud.hasLightTilt) {
      if (hud.peaksAligned && hud.layer2Aligned && hud.lightAligned) return '主副灯齐契 · 微调定影';
      if (hud.peaksAligned && hud.layer2Aligned && !hud.lightAligned) return '双影已稳 · 待调灯角';
      if (hud.peaksAligned && !hud.layer2Aligned && hud.lightAligned) return '主影灯正 · 待调副影';
      if (!hud.peaksAligned && hud.layer2Aligned && hud.lightAligned) return '副影灯正 · 待合主影';
      if (hud.peaksAligned) return '主影已稳 · 待调副影与灯角';
      if (hud.layer2Aligned) return '副影已稳 · 待合主影与灯角';
      if (hud.lightAligned) return '灯角已明 · 待合主副影';
      return '主影 · 副影 · 灯角 未契';
    }
    if (hud.hasLightTilt) {
      if (hud.peaksAligned && hud.lightAligned) return '主影灯正 · 微调定影';
      if (hud.peaksAligned && !hud.lightAligned) return '主影已稳 · 待调灯角';
      if (!hud.peaksAligned && hud.lightAligned) return '灯角已明 · 待合主影';
      return '主影 · 灯角 待合';
    }
    if (isDual) {
      if (hud.peaksAligned && hud.layer2Aligned) return '主副同契 · 微调定影';
      if (hud.peaksAligned && !hud.layer2Aligned) return '主影已合 · 待调副影';
      if (!hud.peaksAligned && hud.layer2Aligned) return '副影已稳 · 待合主影';
      return hud.requireSimultaneousDualLock ? '双影须同帧合契' : '主影 · 副影 未契';
    }
    return null;
  }, [
    hud.phase,
    hud.hasLightTilt,
    hud.peaksAligned,
    hud.layer2Aligned,
    hud.lightAligned,
    hud.requireSimultaneousDualLock,
    currentLevel.controlMode,
  ]);

  // Bottom poetic whisper caption matching the serene minimalist indie-art aesthetic
  const whisperCaption = useMemo(() => {
    if (hud.phase === 'INTRO') return '浮石初聚 · 旋石寻影';
    if (hud.phase === 'SNAPPING') return '石影归位 · 山色定格';
    if (hud.phase === 'REVEAL') {
      if (hud.revealStage === 'silhouette') return '墨影成山 · 烟岚初显';
      return '水墨晕染 · 绘本丹青入画';
    }
    if (hud.hintActive && hud.hintGuidanceText) {
      return hud.hintGuidanceText;
    }
    if (isTutorialLevel) {
      if (tutorialStep === 1) return '拖拽旋转视角 · 观影寻山';
      if (tutorialStep === 2) return '接近正确角度时，石缘将泛起微金共鸣';
      return '山影将成 · 轻按方向键细微调校';
    }
    if (subDimStatus && (hud.peaksAligned || hud.layer2Aligned || (hud.hasLightTilt && hud.lightAligned) || hud.proximity > 0.35)) {
      return subDimStatus;
    }
    if (hud.proximity > 0.72) return '金缘共鸣 · 细微调校即可定影';
    if (hud.lockedCount > 0) return '影石已定 · 续合余影';
    if (hud.proximity > 0.22) return '轮廓渐明 · 顺光寻影';
    return '拖拽旋转视角 · 寻觅桂林山水投影';
  }, [
    hud.phase,
    hud.revealStage,
    hud.hintActive,
    hud.hintGuidanceText,
    hud.proximity,
    hud.lockedCount,
    hud.peaksAligned,
    hud.layer2Aligned,
    hud.hasLightTilt,
    hud.lightAligned,
    subDimStatus,
    isTutorialLevel,
    tutorialStep,
  ]);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0c1114] text-[#ebe6da]">
      {/* Dedicated WebGL Mount Container */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 z-0 cursor-grab active:cursor-grabbing"
        aria-label="寻影·桂林 3D 光影解谜画布"
      />

      {/* Subtle Atmospheric Ink-Wash Edge Scrims (guarantees crisp legibility with zero center obstruction) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-10 h-28 bg-gradient-to-b from-[#090e11]/75 via-[#090e11]/25 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-10 h-32 bg-gradient-to-t from-[#090e11]/82 via-[#090e11]/30 to-transparent"
      />

      {/* Graceful WebGL Fallback */}
      {hud.webglUnavailable && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0c1114] p-6">
          <div className="max-w-md border border-[#d8d0be]/20 bg-[#12191d] p-8 text-center">
            <h1 className="font-serif-cn text-2xl font-normal tracking-widest text-[#f2ece0]">
              寻影 · 桂林
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#a8b3b1]">
              当前浏览器环境未启用 WebGL 渲染。请开启硬件加速或使用现代浏览器体验完整 3D 实时光影解谜。
            </p>
          </div>
        </div>
      )}

      {/* =====================================================================
          TOP BAR — Poetic Minimalist Ink-Wash Gallery Header
          Spacious 28px-36px edge breathing room, slender serif title, sleek 3-dot progress rhythm
      ===================================================================== */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-4 px-7 pt-7 sm:px-10 sm:pt-9">
        {/* Top-Left: Slender Editorial Serif Chapter Title + Quiet Unboxed Subline */}
        <div className="pointer-events-auto min-w-0">
          <button
            type="button"
            onClick={() => setChapterPickerOpen(true)}
            aria-label={`当前关卡 ${formatChapterIndex(currentLevel.id)} ${currentLevel.title}，点击打开桂林十景画册`}
            title="点击打开桂林十景画册"
            className="group flex items-baseline gap-2.5 sm:gap-3.5 text-left transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e6b86a]/70"
          >
            <span className="font-display-serif text-[24px] sm:text-[31px] leading-none font-light tracking-[0.08em] text-[#ece8de]/92 whitespace-nowrap shrink-0">
              {formatChapterIndex(currentLevel.id)}
            </span>
            <span
              aria-hidden="true"
              className="font-display-serif text-lg sm:text-[23px] leading-none font-extralight text-[#d8d3c3]/28 select-none"
            >
              /
            </span>
            <h1 className="font-serif-cn text-[18px] sm:text-[24px] leading-none font-light tracking-[0.14em] text-[#ece8de]/92 group-hover:text-[#faf4e4] transition-colors truncate">
              <span>{currentLevel.title}</span>
              <span aria-hidden="true" className="mx-1.5 sm:mx-2 text-[#d8d3c3]/40">
                ·
              </span>
              <span className="text-[#dad6cb]/85">{landmarkName}</span>
            </h1>
          </button>

          {/* Whisper-Quiet Unboxed Metadata Subline (Zero Pill Boxes) */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tracking-[0.08em] text-[#9aa8a9]/68">
            <span>桂林</span>
            <span aria-hidden="true" className="text-[#d8d3c3]/22">
              ·
            </span>
            <span className={getDifficultyAccentText(currentLevel.difficultyTier)}>
              {currentLevel.difficultyShortLabel} · {currentLevel.mechanicTag}
            </span>
            {hud.phase === 'PLAYING' && subDimStatus && (
              <>
                <span aria-hidden="true" className="text-[#d8d3c3]/22">
                  ·
                </span>
                <span
                  className={
                    (hud.peaksAligned && (!hud.hasLightTilt || hud.lightAligned) && (currentLevel.controlMode !== 'DUAL_LAYER' || hud.layer2Aligned))
                      ? 'text-[#e6b86a]'
                      : (hud.peaksAligned || (hud.hasLightTilt && hud.lightAligned) || hud.layer2Aligned)
                        ? 'text-[#9bd0c2]'
                        : 'text-[#9aa8a9]/78'
                  }
                >
                  {subDimStatus}
                </span>
              </>
            )}
            {hud.phase === 'PLAYING' && hud.totalCount > 0 && (
              <>
                <span aria-hidden="true" className="text-[#d8d3c3]/22">
                  ·
                </span>
                <span
                  className={hud.lockedCount > 0 ? 'text-[#e6b86a]' : 'text-[#9aa8a9]/68'}
                  title="到达正确位置的石影会自动定影共鸣"
                >
                  已定影{' '}
                  <span className="font-mono-num">
                    {hud.lockedCount}/{hud.totalCount}
                  </span>
                </span>
              </>
            )}
            <span aria-hidden="true" className="text-[#d8d3c3]/22">
              ·
            </span>
            <span className="font-mono-num text-[#9aa8a9]/62">{formatDuration(hud.elapsedSeconds)}</span>
            {isTutorialLevel && isPlayingOrIntro && (
              <>
                <span aria-hidden="true" className="text-[#d8d3c3]/22">
                  ·
                </span>
                <button
                  type="button"
                  onClick={handleSkipTutorial}
                  className="text-[#a8ccd6]/80 hover:text-[#f2eadb] underline underline-offset-4 transition-colors whitespace-nowrap"
                >
                  跳过引导 →
                </button>
              </>
            )}
          </div>
        </div>

        {/* Top-Right: Minimalist 3-Dot Chapter Rhythm + Hairline Divider + Crisp Utility Icons */}
        <div className="pointer-events-auto flex items-center gap-3.5 sm:gap-5 pt-1 shrink-0">
          <nav aria-label="快捷关卡切换" className="flex items-center gap-2.5">
            {mobileDotLevels.map((lvl) => {
              const active = lvl.id === hud.levelId;
              const solved = lvl.id > 0 && (levelProgress[lvl.id]?.stars ?? 0) > 0;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => handleSelectLevel(lvl.id)}
                  aria-label={`${formatChapterIndex(lvl.id)} ${lvl.title}`}
                  aria-current={active ? 'step' : undefined}
                  title={`${formatChapterIndex(lvl.id)} / ${lvl.title} · ${getShortLandmarkName(lvl.location)}`}
                  className="group flex items-center justify-center w-5 h-7 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e6b86a]/70"
                >
                  <span
                    className={`block rounded-full transition-all duration-200 ${
                      active
                        ? 'w-2.5 h-2.5 bg-[#e6b86a] shadow-[0_0_12px_rgba(230,184,106,0.72)]'
                        : solved
                          ? 'w-2 h-2 bg-[#b7c8c4]/70 group-hover:bg-[#e6b86a]/85 group-hover:scale-110'
                          : 'w-2 h-2 bg-[#6d8084]/42 group-hover:bg-[#b5c3c5]/75 group-hover:scale-110'
                    }`}
                  />
                </button>
              );
            })}
          </nav>

          {/* Hairline Vertical Divider */}
          <span aria-hidden="true" className="h-4 w-px bg-[#d8d3c3]/22" />

          {/* Unboxed Delicate Outline Utility Icons */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setChapterPickerOpen((v) => !v)}
              aria-label="打开桂林十景画册"
              title="桂林十景画册与成就"
              className={`flex items-center justify-center w-9 h-9 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ecc77a]/70 ${
                chapterPickerOpen
                  ? 'text-[#f0ca7d]'
                  : 'text-[#aebcbb]/75 hover:text-[#f2ece0]'
              }`}
            >
              <BookOpen className="w-[18px] h-[18px]" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={handleToggleViewMode}
              disabled={!isPlayingOrIntro}
              aria-label={hud.viewMode === 'scroll' ? '恢复全景视野' : '放大细观拼影'}
              title={hud.viewMode === 'scroll' ? '恢复全景视野 (V)' : '放大细观拼影 (V)'}
              className={`flex items-center justify-center w-9 h-9 rounded-full transition-colors disabled:opacity-30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ecc77a]/70 ${
                hud.viewMode === 'scroll'
                  ? 'text-[#f0ca7d]'
                  : 'text-[#aebcbb]/75 hover:text-[#f2ece0]'
              }`}
            >
              <Eye className="w-[18px] h-[18px]" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? '开启音效' : '静音'}
              title={muted ? '开启古琴与山水环境音效' : '静音'}
              className="flex items-center justify-center w-9 h-9 rounded-full text-[#aebcbb]/80 hover:text-[#f2ece0] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ecc77a]/70"
            >
              {muted ? (
                <VolumeX className="w-[19px] h-[19px] text-[#7c8c8e]" strokeWidth={1.5} />
              ) : (
                <Volume2 className="w-[19px] h-[19px]" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* =====================================================================
          BOTTOM HUD — Hairline Diamond Whisper Prompt + Right Twin Medallions
          Strictly mirrors the serene open-canvas composition of the reference
      ===================================================================== */}
      {hud.phase !== 'POSTCARD' && (
        <>
          {/* Dedicated Vertical「月灯仰角」Lever (Left Edge — zero conflict with Right-Click/Shift) */}
          {hud.phase === 'PLAYING' && hud.hasLightTilt && (
            <div
              className="pointer-events-auto fixed left-3.5 sm:left-8 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-2 select-none"
              aria-label="月灯仰角调节"
            >
              <span
                className={`font-serif-cn text-[11px] tracking-[0.14em] transition-colors ${
                  hud.hintActive && hud.hintDimTarget === 'light'
                    ? 'text-[#f0ca7d] animate-pulse'
                    : hud.lightAligned
                      ? 'text-[#e6b86a]'
                      : 'text-[#cfd8d6]/80'
                }`}
              >
                月灯仰角
              </span>

              {hud.hintActive && hud.hintDimTarget === 'light' && (
                <span className="text-[10px] tracking-wider text-[#f0ca7d]">
                  {hud.lightTiltY < hud.targetLightTiltY ? '↑ 上调' : '↓ 下调'}
                </span>
              )}

              <button
                type="button"
                onClick={() => handleLightTiltSlider(hud.lightTiltY + 0.05)}
                aria-label="调高月灯仰角"
                aria-keyshortcuts="]"
                title="调高月灯仰角 ( ] )"
                className="flex items-center justify-center w-9 h-9 rounded-full border border-[#d8d3c3]/22 bg-[#0e1518]/65 text-[11px] font-mono-num text-[#cfd8d6]/85 hover:border-[#ecc77a]/60 hover:text-[#f6edd9] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ecc77a]/80 transition-colors"
              >
                +
              </button>

              <div
                className={`relative w-11 h-36 sm:h-44 flex items-center justify-center rounded-full border transition-colors focus-within:ring-1 focus-within:ring-[#ecc77a]/80 ${
                  hud.hintActive && hud.hintDimTarget === 'light'
                    ? 'border-[#f0ca7d]/70 bg-[#1c1912]/72 shadow-[0_0_16px_rgba(240,202,125,0.28)]'
                    : hud.lightAligned
                      ? 'border-[#e6b86a]/45 bg-[#10181b]/55'
                      : 'border-[#d8d3c3]/16 bg-[#0d1417]/50'
                }`}
              >
                <input
                  type="range"
                  role="slider"
                  tabIndex={0}
                  min={-0.75}
                  max={0.75}
                  step={0.01}
                  value={hud.lightTiltY}
                  onChange={(e) => handleLightTiltSlider(Number(e.target.value))}
                  onKeyDown={(e) => {
                    let nextTilt: number | null = null;
                    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                      nextTilt = hud.lightTiltY + 0.02;
                    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                      nextTilt = hud.lightTiltY - 0.02;
                    } else if (e.key === 'PageUp') {
                      nextTilt = hud.lightTiltY + 0.1;
                    } else if (e.key === 'PageDown') {
                      nextTilt = hud.lightTiltY - 0.1;
                    } else if (e.key === 'Home') {
                      nextTilt = -0.75;
                    } else if (e.key === 'End') {
                      nextTilt = 0.75;
                    }
                    if (nextTilt !== null) {
                      e.preventDefault();
                      e.stopPropagation();
                      handleLightTiltSlider(nextTilt);
                    }
                  }}
                  aria-label="月灯仰角滑杆"
                  aria-orientation="vertical"
                  aria-valuemin={-0.75}
                  aria-valuemax={0.75}
                  aria-valuenow={Number(hud.lightTiltY.toFixed(2))}
                  aria-valuetext={`${Math.round(hud.lightTiltY * 28)}°`}
                  aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                  className="zen-slider w-32 sm:w-40 -rotate-90 cursor-ns-resize focus-visible:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => handleLightTiltSlider(hud.lightTiltY - 0.05)}
                aria-label="调低月灯仰角"
                aria-keyshortcuts="["
                title="调低月灯仰角 ( [ )"
                className="flex items-center justify-center w-9 h-9 rounded-full border border-[#d8d3c3]/22 bg-[#0e1518]/65 text-[11px] font-mono-num text-[#cfd8d6]/85 hover:border-[#ecc77a]/60 hover:text-[#f6edd9] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ecc77a]/80 transition-colors"
              >
                −
              </button>

              <span
                className={`font-mono-num text-[10px] transition-colors ${
                  hud.lightAligned ? 'text-[#e6b86a]' : 'text-[#9aa8a9]/80'
                }`}
              >
                {hud.lightAligned
                  ? '已明'
                  : `${Math.round(hud.lightTiltY * 28) > 0 ? '+' : ''}${Math.round(hud.lightTiltY * 28)}°`}
              </span>
              <span className="hidden sm:block text-[9px] tracking-[0.06em] text-[#839496]/72">
                [ / ] · Alt+拖
              </span>
            </div>
          )}

          {/* Contextual Minimalist Controls (Tutorial steps / DUAL_LAYER / FULL_3DOF) */}
          <div className="pointer-events-none fixed inset-x-0 bottom-[62px] sm:bottom-[68px] z-20 flex flex-col items-center gap-2 px-4">
            {/* Beginner Tutorial 3-Step Whisper Strip (Prologue Level 0 Only) */}
            {isTutorialLevel && isPlayingOrIntro && (
              <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] tracking-[0.06em]">
                {[
                  { num: 1, label: '拖拽旋石' },
                  { num: 2, label: '观影定石' },
                  { num: 3, label: '微调入画' },
                ].map((s, idx) => {
                  const done = tutorialStep > s.num;
                  const active = tutorialStep === s.num;
                  return (
                    <React.Fragment key={s.num}>
                      {idx > 0 && (
                        <span aria-hidden="true" className="text-[#d8d3c3]/25 text-[9px]">
                          ◇
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 transition-colors ${
                          done
                            ? 'text-[#9bd0c2]'
                            : active
                              ? 'text-[#f0ca7d]'
                              : 'text-[#89999b]/60'
                        }`}
                      >
                        {done ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <span className="font-mono-num text-[10px]">{s.num}.</span>
                        )}
                        <span className="font-serif-cn">{s.label}</span>
                      </span>
                    </React.Fragment>
                  );
                })}
              </div>
            )}

            {/* DUAL_LAYER Secondary Axis Strip */}
            {hud.phase === 'PLAYING' && currentLevel.controlMode === 'DUAL_LAYER' && (
              <div
                className={`pointer-events-auto flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-full border text-[11px] max-w-[600px] w-full transition-colors ${
                  hud.hintActive && hud.hintDimTarget === 'layer2'
                    ? 'border-[#f0ca7d]/70 bg-[#1c1912]/80 shadow-[0_0_16px_rgba(240,202,125,0.24)]'
                    : 'border-[#d8d3c3]/18 bg-[#0d1417]/72'
                }`}
              >
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-serif-cn text-[#e7dcc4]">
                    {hud.requireSimultaneousDualLock ? '同帧合契' : '副影旋轴'}
                  </span>
                  <span className="hidden sm:inline text-[10px] text-[#8b9b9d]">
                    Shift+拖 / 右键 / Q·E
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline text-[#d8d3c3]/25">
                    ·
                  </span>
                  <span className="text-[10px] text-[#9aa8a9]">
                    主影
                    <span className={hud.peaksAligned ? 'text-[#9bd0c2] ml-0.5' : 'text-[#7f8f91] ml-0.5'}>
                      {hud.peaksAligned ? '已稳' : '未合'}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-[#d8d3c3]/25">
                    ·
                  </span>
                  <span className="text-[10px] text-[#9aa8a9]">
                    副影
                    <span className={hud.layer2Aligned ? 'text-[#9bd0c2] ml-0.5' : 'text-[#7f8f91] ml-0.5'}>
                      {hud.layer2Aligned ? '已稳' : '未合'}
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-1 min-w-[165px]">
                  <button
                    type="button"
                    onClick={() => handleLayer2Slider(hud.layer2Deg - 2)}
                    aria-label="左旋副影"
                    aria-keyshortcuts="q"
                    className="w-6 h-6 rounded-full border border-[#d8d3c3]/20 text-[10px] text-[#cfc9b9] hover:border-[#ecc77a]/55 hover:text-[#f5ecd6] transition-colors"
                    title="左旋副影 (Q)"
                  >
                    Q
                  </button>
                  <input
                    type="range"
                    role="slider"
                    min={-70}
                    max={70}
                    step={0.5}
                    value={hud.layer2Deg}
                    onChange={(e) => handleLayer2Slider(Number(e.target.value))}
                    aria-label="副影旋轴角度"
                    aria-valuemin={-70}
                    aria-valuemax={70}
                    aria-valuenow={hud.layer2Deg}
                    className="zen-slider w-full"
                  />
                  <button
                    type="button"
                    onClick={() => handleLayer2Slider(hud.layer2Deg + 2)}
                    aria-label="右旋副影"
                    aria-keyshortcuts="e"
                    className="w-6 h-6 rounded-full border border-[#d8d3c3]/20 text-[10px] text-[#cfc9b9] hover:border-[#ecc77a]/55 hover:text-[#f5ecd6] transition-colors"
                    title="右旋副影 (E)"
                  >
                    E
                  </button>
                  <span className="font-mono-num text-[10px] text-[#a7b3b1] w-9 text-right shrink-0">
                    {hud.layer2Deg > 0 ? `+${hud.layer2Deg}°` : `${hud.layer2Deg}°`}
                  </span>
                </div>
              </div>
            )}

            {/* FULL_3DOF In-Plane Roll Jog Dial */}
            {hud.phase === 'PLAYING' && currentLevel.controlMode === 'FULL_3DOF' && (
              <div
                className={`pointer-events-auto flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-full border text-[11px] max-w-[500px] w-full transition-colors ${
                  hud.hintActive && hud.hintDimTarget === 'roll'
                    ? 'border-[#f0ca7d]/70 bg-[#1c1912]/80 shadow-[0_0_16px_rgba(240,202,125,0.24)]'
                    : 'border-[#d8d3c3]/18 bg-[#0d1417]/72'
                }`}
              >
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-serif-cn text-[#e7dcc4]">面内滚转</span>
                  <span className="text-[10px] text-[#8b9b9d]">右键 / Q·E</span>
                </div>

                <div className="flex items-center gap-2 flex-1 min-w-[165px]">
                  <button
                    type="button"
                    onClick={() => handleStepRoll(-4)}
                    className="px-2 h-6 rounded-full border border-[#d8d3c3]/20 text-[10px] text-[#cfc9b9] hover:border-[#ecc77a]/55 hover:text-[#f5ecd6] transition-colors whitespace-nowrap"
                    title="逆时针滚转 (Q)"
                  >
                    ↺ Q
                  </button>
                  <input
                    type="range"
                    min={-90}
                    max={90}
                    step={1}
                    value={rollDialValue}
                    onChange={(e) => handleRollDialChange(Number(e.target.value))}
                    onPointerUp={handleRollDialRelease}
                    onMouseUp={handleRollDialRelease}
                    onTouchEnd={handleRollDialRelease}
                    onBlur={handleRollDialRelease}
                    aria-label="面内滚转微调拨盘"
                    className="zen-slider w-full cursor-ew-resize"
                  />
                  <button
                    type="button"
                    onClick={() => handleStepRoll(4)}
                    className="px-2 h-6 rounded-full border border-[#d8d3c3]/20 text-[10px] text-[#cfc9b9] hover:border-[#ecc77a]/55 hover:text-[#f5ecd6] transition-colors whitespace-nowrap"
                    title="顺时针滚转 (E)"
                  >
                    E ↻
                  </button>
                  <span className="font-mono-num text-[10px] text-[#a7b3b1] w-10 text-right shrink-0">
                    {hud.rollDeg > 0 ? `+${hud.rollDeg}°` : `${hud.rollDeg}°`}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Bottom-Center Signature Hairline + Diamond Ornament Whisper Bar */}
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed inset-x-0 bottom-6 sm:bottom-8 z-20 flex flex-col items-center px-28 sm:px-40"
          >
            <div className="flex items-center justify-center gap-3 sm:gap-4 w-full max-w-[540px]">
              {/* Left Fading Hairline + Diamond */}
              <div aria-hidden="true" className="hidden xs:flex sm:flex items-center flex-1 min-w-[28px]">
                <span className="block h-px flex-1 bg-gradient-to-r from-transparent to-[#d8d3c3]/35" />
                <span className="block w-1.5 h-1.5 rotate-45 border border-[#d8d3c3]/45 ml-1" />
              </div>

              <span className="font-serif-cn text-xs sm:text-[13px] font-light tracking-[0.16em] text-[#dcd7ca]/74 whitespace-nowrap text-center">
                {whisperCaption}
              </span>

              {/* Right Diamond + Fading Hairline */}
              <div aria-hidden="true" className="hidden xs:flex sm:flex items-center flex-1 min-w-[28px]">
                <span className="block w-1.5 h-1.5 rotate-45 border border-[#d8d3c3]/45 mr-1" />
                <span className="block h-px flex-1 bg-gradient-to-l from-transparent to-[#d8d3c3]/35" />
              </div>
            </div>

            {/* Ultra-Fine Golden Resonance Thread (barely visible whisper when far, golden glow near alignment) */}
            <div
              role="progressbar"
              aria-label="影韵契合进度"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={proximityPct}
              className="mt-2 h-px w-36 sm:w-52 bg-[#d8d3c3]/12 overflow-hidden"
            >
              <div
                className="h-full transition-all duration-200 ease-out mx-auto"
                style={{
                  width: `${Math.max(hud.lockedCount > 0 ? 12 : 0, proximityPct)}%`,
                  background:
                    hud.proximity > 0.45 || hud.lockedCount > 0
                      ? 'linear-gradient(90deg, transparent 0%, #ecc77a 50%, transparent 100%)'
                      : 'linear-gradient(90deg, transparent 0%, rgba(164, 196, 190, 0.7) 50%, transparent 100%)',
                }}
              />
            </div>
          </div>

          {/* Bottom-Right Twin Circular Medallions — Reset & Hint (Exact Reference Motif) */}
          <div className="pointer-events-auto fixed right-5 bottom-4 sm:right-10 sm:bottom-6 z-20 flex items-end gap-3.5 sm:gap-4">
            <button
              type="button"
              onClick={handleReset}
              aria-label="重置"
              title="重置初始角度 (R)"
              className="group flex flex-col items-center gap-1.5 focus-visible:outline-none"
            >
              <span className="flex items-center justify-center w-11 h-11 rounded-full border border-[#d8d3c3]/24 bg-[#10181b]/65 text-[#cfd8d6]/85 transition-all duration-200 group-hover:border-[#ecc77a]/60 group-hover:bg-[#182226]/80 group-hover:text-[#f6edd9] group-focus-visible:ring-1 group-focus-visible:ring-[#ecc77a]">
                <RotateCcw className="w-[18px] h-[18px]" strokeWidth={1.5} />
              </span>
              <span className="text-[11px] tracking-[0.08em] text-[#92a2a4]/80 group-hover:text-[#e6dfcf] transition-colors">
                重置
              </span>
            </button>

            <button
              type="button"
              onClick={handleHint}
              disabled={!isPlayingOrIntro || hud.hintsRemaining <= 0}
              aria-label={`灵犀提示，剩余 ${hud.hintsRemaining} 次`}
              title={
                hud.hintsRemaining > 0
                  ? `灵犀显影 (剩余 ${hud.hintsRemaining}/${hud.hintLimit} 次 · Space)：2秒剥离显影，主角度＞45°可破冰轻拨≤12°`
                  : '本关灵犀次数已用罄'
              }
              className="group flex flex-col items-center gap-1.5 disabled:opacity-35 focus-visible:outline-none"
            >
              <span
                className={`flex items-center justify-center w-11 h-11 rounded-full border transition-all duration-200 group-focus-visible:ring-1 group-focus-visible:ring-[#ecc77a] ${
                  hud.hintActive
                    ? 'border-[#f0ca7d]/75 bg-[#241f14]/80 text-[#f5d891] shadow-[0_0_18px_rgba(240,202,125,0.32)]'
                    : 'border-[#d8d3c3]/24 bg-[#10181b]/65 text-[#cfd8d6]/85 group-hover:border-[#ecc77a]/60 group-hover:bg-[#182226]/80 group-hover:text-[#f6edd9]'
                }`}
              >
                <HintBulbIcon className="w-[19px] h-[19px]" />
              </span>
              <span
                className={`text-[11px] tracking-[0.08em] transition-colors whitespace-nowrap ${
                  hud.hintActive
                    ? 'text-[#f0ca7d]'
                    : 'text-[#92a2a4]/80 group-hover:text-[#e6dfcf]'
                }`}
              >
                {hud.hintsRemaining > 0 ? `灵犀 · 余${hud.hintsRemaining}` : '灵犀 · 已尽'}
              </span>
            </button>
          </div>
        </>
      )}

      {/* =====================================================================
          ADMIRE 3D SCROLL FLOATING BAR (Postcard Hidden)
      ===================================================================== */}
      {hud.phase === 'POSTCARD' && hidePostcardModal && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2.5 px-3">
          <div className="flex items-center border border-[#d8d3c3]/25 bg-[#0e1518]/85 p-1">
            {(
              [
                { id: 'silhouette', label: '剪影' },
                { id: 'illustration', label: '绘本手绘' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleToggleScrollRevealMode(opt.id)}
                className={`min-h-[34px] px-3.5 text-xs sm:text-sm font-serif-cn transition-colors whitespace-nowrap ${
                  hud.revealStage === opt.id
                    ? 'bg-[#2a3f3c] text-[#f5efe2]'
                    : 'text-[#9eadab] hover:text-[#f2ece0]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setHidePostcardModal(false)}
            className="min-h-[42px] px-4 text-xs sm:text-sm font-serif-cn border border-[#d8d3c3]/28 bg-[#0e1518]/85 text-[#ece6d8] hover:border-[#ecc77a]/55 transition-colors whitespace-nowrap"
          >
            查看明信片
          </button>
          <button
            type="button"
            onClick={handleNextLevel}
            className="min-h-[42px] px-5 rounded-full text-xs sm:text-sm font-serif-cn bg-[#d4b26c] text-[#111719] font-medium hover:bg-[#e4c685] transition-colors whitespace-nowrap"
          >
            {isTutorialLevel
              ? '开启第一关'
              : hud.levelId < MAIN_LEVELS.length
                ? '下一关'
                : '再游第一关'}
          </button>
        </div>
      )}

      {/* =====================================================================
          10-LEVEL CHAPTER GALLERY MODAL ("桂林十景画册")
          Harmonized with the atmospheric dark ink-mist & warm moonlight-gold palette
      ===================================================================== */}
      {chapterPickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="桂林十景选关画册"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#070b0d]/85 p-4 sm:p-6 overflow-y-auto"
          onClick={() => setChapterPickerOpen(false)}
        >
          <div
            className="w-full max-w-[760px] border border-[#d8d3c3]/18 bg-[#0d1417] p-6 sm:p-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#d8d3c3]/12">
              <div>
                <h2 className="font-serif-cn text-xl sm:text-2xl font-normal tracking-[0.1em] text-[#f2ece0]">
                  桂林十景 · 寻影画册
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#95a4a5]">
                  <span>
                    已点亮{' '}
                    <span className="font-mono-num text-[#ecc77a]">{solvedCount}</span> /{' '}
                    {MAIN_LEVELS.length} 处桂林名胜
                  </span>
                  <span aria-hidden="true" className="text-[#d8d3c3]/22">
                    ·
                  </span>
                  <span>
                    成就徽章{' '}
                    <span className="font-mono-num text-[#ecc77a]">{totalBadgesEarned}</span> /{' '}
                    {totalBadgesPossible}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#7a8a8c]">
                  <span className="inline-flex items-center gap-1">
                    <Zap className="w-3 h-3 text-[#d9b86c]" />
                    <span>神速寻影</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Compass className="w-3 h-3 text-[#7bc2b2]" />
                    <span>无提示通关</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Award className="w-3 h-3 text-[#d27b6f]" />
                    <span>影韵天成</span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChapterPickerOpen(false)}
                aria-label="关闭画册"
                className="flex items-center justify-center w-10 h-10 rounded-full border border-[#d8d3c3]/18 text-[#9fadaf] hover:text-[#f4eee0] hover:border-[#ecc77a]/50 transition-colors shrink-0"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            {/* Dedicated Beginner Tutorial Prologue Row */}
            <button
              type="button"
              onClick={() => handleSelectLevel(tutorialLevel.id)}
              className={`mt-4 w-full flex items-center justify-between gap-3 text-left px-4 py-3 border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ecc77a]/70 ${
                hud.levelId === 0
                  ? 'border-[#ecc77a]/45 bg-[#162024]'
                  : 'border-[#d8d3c3]/12 bg-[#11191d] hover:border-[#d8d3c3]/30 hover:bg-[#152024]'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="font-display-serif text-xl text-[#a8d8e6] w-7 text-center shrink-0">
                  序
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-serif-cn text-sm tracking-wide text-[#f0eae0] truncate">
                      {tutorialLevel.title} · {getShortLandmarkName(tutorialLevel.location)}
                    </span>
                    <span className="text-[11px] text-[#a8d8e6]/85 shrink-0">新手引导</span>
                  </div>
                  <div className="text-[11px] text-[#839496] truncate mt-0.5 flex items-center gap-1.5">
                    <GraduationCap className="w-3 h-3 shrink-0 text-[#a8d8e6]/75" />
                    <span>{tutorialLevel.pieceCount} 枚浮石 · 三步上手光影定石玩法</span>
                  </div>
                </div>
              </div>
              <span className="shrink-0 text-xs text-[#c7dce2] whitespace-nowrap">
                {hud.levelId === 0 ? '当前引导' : tutorialDone ? '重温 →' : '开始 →'}
              </span>
            </button>

            {/* 10 Formal Landmark Chapters */}
            <div className="ink-scroll mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[54vh] overflow-y-auto pr-1">
              {MAIN_LEVELS.map((lvl) => {
                const active = lvl.id === hud.levelId;
                const rec = levelProgress[lvl.id];
                const earned = rec?.stars ?? 0;
                const hasSpeedrun = Boolean(rec?.speedrun);
                const hasNoHint = Boolean(rec?.noHint);
                const hasPerfect = Boolean(rec?.perfect);

                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => handleSelectLevel(lvl.id)}
                    className={`flex flex-col gap-2.5 text-left px-4 py-3.5 border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ecc77a]/70 ${
                      active
                        ? 'border-[#ecc77a]/50 bg-[#182124]'
                        : 'border-[#d8d3c3]/12 bg-[#11191c] hover:border-[#d8d3c3]/28 hover:bg-[#152024]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 w-full">
                      <div className="flex items-baseline gap-3 min-w-0">
                        <span
                          className={`font-display-serif text-xl leading-none shrink-0 ${
                            active ? 'text-[#f0ca7d]' : 'text-[#8c9b9d]'
                          }`}
                        >
                          {formatChapterIndex(lvl.id)}
                        </span>
                        <div className="min-w-0">
                          <div className="font-serif-cn text-sm tracking-wide text-[#f0eae0] truncate">
                            {lvl.title}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#839496] truncate">
                            <span className="truncate">{getShortLandmarkName(lvl.location)}</span>
                            <span aria-hidden="true" className="text-[#d8d3c3]/22">
                              ·
                            </span>
                            <span className={getDifficultyAccentText(lvl.difficultyTier)}>
                              {lvl.difficultyShortLabel} · {lvl.mechanicTag}
                            </span>
                            <span aria-hidden="true" className="text-[#d8d3c3]/22">
                              ·
                            </span>
                            <span className="font-mono-num text-[10px] shrink-0" title={`判定：${lvl.judgmentVariables.join(' + ')} | 容差 ${lvl.toleranceDeg}° | 灵犀 ${lvl.hintRule.hintLimit} 次`}>
                              {lvl.toleranceDeg}°
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        {earned > 0 ? (
                          <div>
                            <div
                              className="text-xs tracking-wider text-[#ecc77a]"
                              aria-label={`已获 ${earned} 星`}
                            >
                              {'★'.repeat(earned)}
                              <span className="text-[#d8d3c3]/18">{'★'.repeat(3 - earned)}</span>
                            </div>
                            {rec?.bestSeconds != null && (
                              <div className="font-mono-num text-[10px] text-[#839496] mt-0.5">
                                {formatDuration(rec.bestSeconds)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span
                            className={`text-[11px] ${active ? 'text-[#f0ca7d]' : 'text-[#6c7c7e]'}`}
                          >
                            {active ? '寻影中' : '未入画'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Clean Unboxed Achievement Indicators Row */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-[#d8d3c3]/10 text-[10px]">
                      <span
                        title={`神速寻影：${lvl.speedrunSec} 秒内完成拼合`}
                        className={`inline-flex items-center gap-1 ${
                          hasSpeedrun ? 'text-[#ecc77a]' : 'text-[#5a696b]'
                        }`}
                      >
                        <Zap className="w-2.5 h-2.5" />
                        <span>神速寻影</span>
                      </span>
                      <span
                        title="无提示通关：全程未使用「灵犀」提示独立通关"
                        className={`inline-flex items-center gap-1 ${
                          hasNoHint ? 'text-[#9bd0c2]' : 'text-[#5a696b]'
                        }`}
                      >
                        <Compass className="w-2.5 h-2.5" />
                        <span>无提示</span>
                      </span>
                      <span
                        title="影韵天成：获得三星完美评价"
                        className={`inline-flex items-center gap-1 ${
                          hasPerfect ? 'text-[#e39c90]' : 'text-[#5a696b]'
                        }`}
                      >
                        <Award className="w-2.5 h-2.5" />
                        <span>影韵天成</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          POSTCARD DUAL REVEAL MODAL (Xuan-Paper Silhouette + Real Guilin Photo)
      ===================================================================== */}
      {showPostcard && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="postcard-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#070b0d]/85 p-3 sm:p-6 overflow-y-auto"
          onClick={() => setHidePostcardModal(true)}
        >
          <div
            className="relative my-auto w-full max-w-[780px] border border-[#cfc1a5] bg-[#f5efe2] text-[#1c2628] shadow-2xl p-4 sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border border-[#5c574b]/20 p-4 sm:p-6">
              {/* Top Showcase Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3.5 border-b border-[#3b4442]/12">
                <div className="text-xs text-[#5d6a66] flex items-center gap-1.5">
                  <span className="font-display-serif text-sm text-[#2c3a3a]">
                    {formatChapterIndex(currentLevel.id)}
                  </span>
                  <span aria-hidden="true">/</span>
                  <span>{currentLevel.location}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Two-way synchronized style switcher: 剪影 / 绘本手绘 */}
                  <div className="flex items-center border border-[#2b3738]/20 bg-[#efe7d7]">
                    {(
                      [
                        { id: 'silhouette', label: '剪影' },
                        { id: 'illustration', label: '绘本手绘' },
                      ] as const
                    ).map((opt, idx) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          handleToggleScrollRevealMode(opt.id);
                          setCompareMode('single');
                        }}
                        className={`min-h-[32px] px-3 text-xs font-serif-cn transition-colors whitespace-nowrap ${
                          idx > 0 ? 'border-l border-[#2b3738]/15' : ''
                        } ${
                          compareMode === 'single' && hud.revealStage === opt.id
                            ? 'bg-[#224740] text-[#f7f2e7]'
                            : 'text-[#394846] hover:bg-[#2b3738]/8'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setCompareMode((prev) => (prev === 'slider' ? 'single' : 'slider'))
                    }
                    className={`flex items-center gap-1.5 min-h-[32px] px-2.5 text-xs border border-[#2b3738]/20 transition-colors whitespace-nowrap ${
                      compareMode === 'slider'
                        ? 'bg-[#224740] text-[#f7f2e7] border-[#224740]'
                        : 'text-[#394846] hover:bg-[#2b3738]/8'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>叠影滑观</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHidePostcardModal(true)}
                    aria-label="收起明信片查看 3D 卷轴"
                    title="收起明信片 · 直接赏玩 3D 素绢画卷"
                    className="flex items-center justify-center w-8 h-8 border border-[#2b3738]/18 text-[#465452] hover:text-[#1a2325] hover:bg-[#2b3738]/8 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Artwork Showcase: 剪影 / 绘本手绘 OR 叠影滑观 */}
              {compareMode === 'single' ? (
                <figure className="m-0">
                  <div className="relative aspect-[16/10] w-full overflow-hidden border border-[#2a3334]/20 bg-[#ebe3d2]">
                    {hud.revealStage === 'silhouette' && silhouettePreviewUrl && (
                      <img
                        src={silhouettePreviewUrl}
                        alt={`${currentLevel.title} — 光影还原剪影`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                    {hud.revealStage === 'illustration' && illustrationPreviewUrl && (
                      <img
                        src={illustrationPreviewUrl}
                        alt={`${currentLevel.title} — 绘本手绘山水`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <figcaption className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[#5c6662]">
                    <span className="font-serif-cn text-[#273436] whitespace-nowrap">
                      {hud.revealStage === 'silhouette'
                        ? '寻影剪影 · 宣纸墨影还原'
                        : '绘本手绘 · 桂林丹青画卷'}
                    </span>
                    <span className="truncate text-[10px] text-[#747e7a]" title={currentLevel.location}>
                      {currentLevel.location}
                    </span>
                  </figcaption>
                </figure>
              ) : (
                <div>
                  <div className="relative aspect-[16/10] w-full overflow-hidden border border-[#2a3334]/20 bg-[#e6decb] select-none">
                    {illustrationPreviewUrl && (
                      <img
                        src={illustrationPreviewUrl}
                        alt={`${currentLevel.title} — 绘本手绘山水`}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                      />
                    )}
                    {silhouettePreviewUrl && (
                      <div
                        className="absolute inset-0 overflow-hidden pointer-events-none"
                        style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                      >
                        <img
                          src={silhouettePreviewUrl}
                          alt={`${currentLevel.title} — 光影还原剪影`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-0 w-[2px] bg-[#f5efe2] shadow-[0_0_10px_rgba(14,20,24,0.55)] pointer-events-none"
                      style={{ left: `${compareSplit}%`, transform: 'translateX(-50%)' }}
                    >
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border border-[#d8c399] bg-[#162326]/92 text-[#f4ede0] flex items-center justify-center text-xs shadow-md">
                        ↔
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={compareSplit}
                      onChange={(e) => setCompareSplit(Number(e.target.value))}
                      aria-label="拖动对比剪影与绘本手绘"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[#5c6662]">
                    <span>← 左：剪影</span>
                    <span className="text-[#747e7a]">拖动滑轴对比影画重合</span>
                    <span>右：绘本手绘 →</span>
                  </div>
                </div>
              )}

              {/* Editorial Header with Crimson Seal */}
              <div className="mt-5 pt-4 border-t border-[#3b4442]/14 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h2
                      id="postcard-title"
                      className="font-serif-cn text-2xl sm:text-3xl font-bold tracking-wide text-[#1a2325]"
                    >
                      {currentLevel.title}
                    </h2>
                    <div
                      aria-hidden="true"
                      className="shrink-0 w-9 h-9 bg-[#b03026] text-[#f7efe0] border border-[#b03026] flex flex-col items-center justify-center font-serif-cn text-[11px] leading-[1.08] font-semibold select-none"
                    >
                      <span>寻</span>
                      <span>影</span>
                    </div>
                  </div>
                  <p className="mt-2.5 font-serif-cn text-base sm:text-[17px] leading-relaxed text-[#223032]">
                    {currentLevel.poem}
                    <span className="ml-2 text-xs text-[#6f7874]">—— {currentLevel.poemAuthor}</span>
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-[#525d5a]">
                    {currentLevel.description}
                  </p>
                </div>
              </div>

              {/* Unboxed Stats Row + Earned Run Achievements */}
              <div className="mt-4 pt-4 border-t border-[#3b4442]/14 flex flex-wrap items-center justify-between gap-3 text-xs text-[#5c6662]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span>
                    寻影耗时{' '}
                    <strong className="font-mono-num text-[#1c2628] font-medium ml-1">
                      {formatDuration(hud.elapsedSeconds)}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-[#3b4442]/25">
                    ·
                  </span>
                  <span className="flex items-center gap-1" aria-label={`获得 ${hud.stars} 星`}>
                    <span>星级</span>
                    <span className="ml-1 tracking-widest text-sm">
                      {[1, 2, 3].map((n) => (
                        <span
                          key={n}
                          className={n <= hud.stars ? 'text-[#b3873f]' : 'text-[#3b4442]/20'}
                        >
                          ★
                        </span>
                      ))}
                    </span>
                  </span>

                  {(runEarnedSpeedrun || runEarnedNoHint || runEarnedPerfect) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      {runEarnedSpeedrun && (
                        <span className="inline-flex items-center gap-1 text-[#7d5b20]">
                          <Zap className="w-3 h-3" />
                          <span>神速寻影</span>
                        </span>
                      )}
                      {runEarnedNoHint && (
                        <span className="inline-flex items-center gap-1 text-[#265c50]">
                          <Compass className="w-3 h-3" />
                          <span>无提示通关</span>
                        </span>
                      )}
                      {runEarnedPerfect && (
                        <span className="inline-flex items-center gap-1 text-[#8f2e24]">
                          <Award className="w-3 h-3" />
                          <span>影韵天成</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setHidePostcardModal(true)}
                  className="text-xs text-[#4b6962] hover:text-[#1f3b35] underline underline-offset-4 transition-colors whitespace-nowrap"
                >
                  欣赏 3D 影境
                </button>
              </div>

              {/* Action Buttons */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleReplay}
                    className="min-h-[40px] px-3.5 text-xs sm:text-sm border border-[#2b3738]/25 text-[#2b3738] hover:bg-[#2b3738]/6 transition-colors whitespace-nowrap shrink-0"
                  >
                    重温光影
                  </button>
                  <button
                    type="button"
                    onClick={handleSavePostcard}
                    className="flex items-center gap-1.5 min-h-[40px] px-3.5 text-xs sm:text-sm border border-[#2b3738]/25 text-[#2b3738] hover:bg-[#2b3738]/6 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{saveFeedback ? '已保存' : '保存双景明信片'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleNextLevel}
                  className="min-h-[40px] px-5 text-xs sm:text-sm font-medium bg-[#224740] text-[#f7f2e7] hover:bg-[#1a3933] transition-colors whitespace-nowrap shrink-0"
                >
                  {isTutorialLevel
                    ? '开启第一关 · 水月洞天'
                    : hud.levelId < MAIN_LEVELS.length
                      ? '下一关'
                      : '再游第一关'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
