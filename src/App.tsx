import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  Compass,
  Download,
  Eye,
  ImagePlus,
  Lock,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Unlock,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { BackgroundSoundscapeManager } from './backgroundSoundscape';
import { LEVELS } from './levels';
import {
  createProceduralGuilinCanvas,
  createStyledSilhouetteCanvas,
  generatePostcardDataUrl,
} from './proceduralArt';
import { EngineHudSnapshot, ScrollRevealMode, ShadowPuzzleEngine } from './shadowPuzzleEngine';

const CHAPTER_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const LEGACY_STORAGE_KEY = 'shadow_of_guilin_progress_v1';
const STORAGE_KEY_V2 = 'shadow_of_guilin_progress_v2';
const SETTINGS_KEY = 'shadow_of_guilin_settings_v1';
const LAST_LEVEL_KEY = 'shadow_of_guilin_last_level_v1';
const SPEEDRUN_THRESHOLD_SEC = 25;

interface UserSettings {
  /** Accessibility: widen the alignment window so the puzzle is gentler */
  lenient: boolean;
  /** Respect the OS reduce-motion preference (or a manual override) */
  reducedMotion: boolean;
}

function loadSettings(): UserSettings {
  let prefersReduced = false;
  try {
    prefersReduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    prefersReduced = false;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserSettings>;
      return {
        lenient: Boolean(parsed.lenient),
        reducedMotion: parsed.reducedMotion == null ? prefersReduced : Boolean(parsed.reducedMotion),
      };
    }
  } catch {
    // Ignore malformed settings payloads
  }
  return { lenient: false, reducedMotion: prefersReduced };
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

    // Migrate legacy star-only progress gracefully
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

/** Compact two-axis precision gauge: needle = how far the sculpture still has to turn. */
function AxisGauge({
  label,
  residual,
  locked,
  onToggle,
}: {
  label: string;
  residual: number;
  locked: boolean;
  onToggle: () => void;
}) {
  const norm = Math.max(-1, Math.min(1, residual / 15));
  const abs = Math.abs(residual);
  const hintText =
    abs < 0.25
      ? '已对齐'
      : label === '左右'
        ? residual > 0
          ? '往左'
          : '往右'
        : residual > 0
          ? '往上'
          : '往下';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={locked}
      aria-label={`${label}轴，还需${hintText} ${abs.toFixed(1)} 度${locked ? '，已锁定' : ''}`}
      title={`点按锁定${label}轴，只调另一根轴`}
      className={`flex min-w-0 flex-1 items-center gap-1.5 border px-1.5 py-1 text-left transition-colors ${
        locked
          ? 'border-[#dfc488]/55 bg-[#211d12]'
          : 'border-[#d6c6a5]/12 bg-[#0a1013] hover:border-[#d6c6a5]/30'
      }`}
    >
      <span className="shrink-0 text-[10px] text-[#93a09c]">{label}</span>
      <span className="relative h-[10px] flex-1 border border-[#d6c6a5]/12 bg-[#05080a]">
        <span aria-hidden="true" className="absolute left-1/2 top-0 h-full w-px bg-[#d6c6a5]/30" />
        <span
          aria-hidden="true"
          className={`absolute top-1/2 h-[10px] w-[2px] -translate-y-1/2 ${
            locked ? 'bg-[#e9d5a4]' : abs < 0.25 ? 'bg-[#7bc2b2]' : 'bg-[#d8c399]'
          }`}
          style={{ left: `calc(${50 + norm * 47}% - 1px)` }}
        />
      </span>
      <span className="font-mono-num w-[34px] shrink-0 text-right text-[10px] text-[#aab4b1]">
        {abs.toFixed(1)}°
      </span>
    </button>
  );
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ShadowPuzzleEngine | null>(null);
  const soundscapeRef = useRef<BackgroundSoundscapeManager | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [hud, setHud] = useState<EngineHudSnapshot>({
    levelId: 1,
    phase: 'INTRO',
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
    webglUnavailable: false,
  });

  const [muted, setMuted] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [chapterPickerOpen, setChapterPickerOpen] = useState(false);
  const [hidePostcardModal, setHidePostcardModal] = useState(false);
  const [customPhotoUrls, setCustomPhotoUrls] = useState<Record<number, string>>({});
  const [silhouettePreviewUrl, setSilhouettePreviewUrl] = useState<string>('');
  const [compareMode, setCompareMode] = useState<'dual' | 'slider'>('dual');
  const [compareSplit, setCompareSplit] = useState<number>(50);
  const [saveFeedback, setSaveFeedback] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [levelProgress, setLevelProgress] = useState<Record<number, LevelProgressRecord>>(() =>
    loadSavedProgress()
  );

  const currentLevel = useMemo(
    () => LEVELS.find((l) => l.id === hud.levelId) ?? LEVELS[0],
    [hud.levelId]
  );

  // Mount Three.js WebGL engine once inside isolated ref container
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const engine = new ShadowPuzzleEngine(mountEl, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Resume the chapter the visitor left off at (never jump to 1, that is already the default)
  useEffect(() => {
    let stored = 0;
    try {
      stored = Number(window.localStorage.getItem(LAST_LEVEL_KEY) ?? '0');
    } catch {
      stored = 0;
    }
    if (Number.isFinite(stored) && stored >= 2 && stored <= LEVELS.length) {
      engineRef.current?.loadLevel(stored);
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_LEVEL_KEY, String(hud.levelId));
    } catch {
      // Ignore storage failures
    }
  }, [hud.levelId]);

  // Apply comfort / accessibility settings to the renderer
  useEffect(() => {
    engineRef.current?.setReducedMotion(settings.reducedMotion);
    engineRef.current?.setToleranceBoost(settings.lenient ? 1.5 : 0);
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage failures
    }
  }, [settings]);

  // Esc closes whatever overlay is on top
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setSettingsOpen(false);
      setChapterPickerOpen(false);
      setHidePostcardModal(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Mount scene-adaptive background soundscape manager (Guqin + Li River water / birdsong)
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

  // Switch background ambient soundscape smoothly when entering a different Guilin landmark chapter
  useEffect(() => {
    soundscapeRef.current?.setLevelScene(hud.levelId);
  }, [hud.levelId]);

  // Gently duck background ambience during the solve temple-bell reveal chord
  useEffect(() => {
    const shouldDuck = hud.phase === 'SNAPPING' || hud.phase === 'REVEAL';
    soundscapeRef.current?.setDucked(shouldDuck);
  }, [hud.phase]);

  // Keep background soundscape strictly synchronized with mute toggle
  useEffect(() => {
    soundscapeRef.current?.setMuted(muted);
  }, [muted]);

  const postcardPreviewUrl = customPhotoUrls[currentLevel.id] ?? currentLevel.realPhotoAsset;

  // Ink-wash silhouette thumbnails used as gallery watermarks (generated once, lazily cheap)
  const silhouetteWatermarks = useMemo(() => {
    const out: Record<number, string> = {};
    for (const lvl of LEVELS) {
      try {
        out[lvl.id] = createStyledSilhouetteCanvas(lvl, 320, 200).toDataURL('image/png');
      } catch {
        out[lvl.id] = '';
      }
    }
    return out;
  }, []);

  // Capture crisp restored silhouette preview on POSTCARD entry
  useEffect(() => {
    if (hud.phase === 'POSTCARD') {
      const silCanvas =
        engineRef.current?.getCurrentSilhouetteCanvas() ??
        createStyledSilhouetteCanvas(currentLevel, 1024, 640);
      setSilhouettePreviewUrl(silCanvas.toDataURL('image/png'));
    }
  }, [hud.phase, hud.levelId, currentLevel]);

  // Reset modal presentation & persist solved stars + achievement badges on POSTCARD entry
  useEffect(() => {
    if (hud.phase === 'POSTCARD') {
      setHidePostcardModal(false);
      setChapterPickerOpen(false);
      setCompareMode('dual');
      setCompareSplit(50);
      setLevelProgress((prev) => {
        const existing = prev[hud.levelId];
        const runSec = Math.max(1, Math.round(hud.elapsedSeconds));
        const earnedSpeedrun = hud.elapsedSeconds <= SPEEDRUN_THRESHOLD_SEC;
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
    } else {
      setHidePostcardModal(false);
    }
  }, [hud.phase, hud.levelId, hud.stars, hud.elapsedSeconds, hud.hintsUsed]);

  const handleSelectLevel = useCallback((levelId: number) => {
    setHidePostcardModal(false);
    setChapterPickerOpen(false);
    engineRef.current?.loadLevel(levelId);
  }, []);

  const handlePrevLevel = useCallback(() => {
    const prevId = hud.levelId <= 1 ? LEVELS.length : hud.levelId - 1;
    handleSelectLevel(prevId);
  }, [hud.levelId, handleSelectLevel]);

  const handleNextLevel = useCallback(() => {
    const nextId = hud.levelId >= LEVELS.length ? 1 : hud.levelId + 1;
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
      engineRef.current?.getCurrentArtworkSource() ??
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

  const handleCustomPhotoUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const levelId = currentLevel.id;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const dataUrl = reader.result;
          engineRef.current?.setCustomPhotoForCurrentLevel(dataUrl);
          setCustomPhotoUrls((prev) => ({ ...prev, [levelId]: dataUrl }));
        }
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    },
    [currentLevel.id]
  );

  const showPostcard = hud.phase === 'POSTCARD' && !hidePostcardModal;
  const isPlayingOrIntro = hud.phase === 'INTRO' || hud.phase === 'PLAYING';
  const proximityPct = Math.round(hud.proximity * 100);
  const fitPct = Math.round(Math.max(0, Math.min(1, (hud.fit - 0.62) / 0.38)) * 100);
  const maxHints = currentLevel.id === 1 ? 5 : 3;
  const starOk = hud.hintsRemaining === maxHints && hud.elapsedSeconds <= hud.starSeconds;
  const cueArrow =
    hud.phase === 'PLAYING' && hud.cue && hud.fit < 0.985
      ? hud.cue === 'yaw-'
        ? '◀'
        : hud.cue === 'yaw+'
          ? '▶'
          : hud.cue === 'pitch-'
            ? '▲'
            : '▼'
      : '';
  const cueText =
    hud.phase === 'PLAYING' && hud.cue && hud.fit < 0.985
      ? hud.cue === 'yaw-'
        ? '影子偏了半寸 · 往左轻拨'
        : hud.cue === 'yaw+'
          ? '影子偏了半寸 · 往右轻拨'
          : hud.cue === 'pitch-'
            ? '影子偏了半寸 · 往上轻抬'
            : '影子偏了半寸 · 往下轻压'
      : currentLevel.hintText;
  const solvedCount = Object.keys(levelProgress).length;
  const totalBadgesEarned = useMemo(
    () =>
      Object.values(levelProgress).reduce(
        (sum, rec) => sum + (rec.speedrun ? 1 : 0) + (rec.noHint ? 1 : 0) + (rec.perfect ? 1 : 0),
        0
      ),
    [levelProgress]
  );
  const totalBadgesPossible = LEVELS.length * 3;
  const runEarnedSpeedrun = hud.elapsedSeconds <= SPEEDRUN_THRESHOLD_SEC;
  const runEarnedNoHint = hud.hintsUsed === 0;
  const runEarnedPerfect = hud.stars >= 3;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0d1215] text-[#ede7d9]">
      {/* Dedicated WebGL Mount Container */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 z-0 cursor-grab active:cursor-grabbing"
        aria-label="寻影·桂林 3D 光影解谜画布"
      />

      {/* Graceful WebGL Fallback */}
      {hud.webglUnavailable && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0d1215] p-6">
          <div className="max-w-md border border-[#d6c6a5]/20 bg-[#141c20] p-8 text-center">
            <h1 className="font-serif-cn text-2xl font-semibold text-[#f3ece0]">寻影 · 桂林</h1>
            <p className="mt-3 text-sm leading-relaxed text-[#b9c1be]">
              当前浏览器环境未启用 WebGL 渲染。请开启硬件加速或使用现代浏览器体验完整 3D 实时光影解谜。
            </p>
          </div>
        </div>
      )}

      {/* Hidden local photo upload input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleCustomPhotoUpload}
      />

      {/* Top Minimal Gallery Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 px-3 py-3 sm:px-7 sm:py-5">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        {/* Brand & Current Chapter Info */}
        <div className="pointer-events-auto flex items-center gap-2.5 sm:gap-4 min-w-0">
          <h1 className="font-serif-cn text-base sm:text-xl font-semibold tracking-wider text-[#f3ece0] whitespace-nowrap shrink-0">
            寻影·桂林
          </h1>
          <div className="flex items-center gap-1.5 min-w-0 text-[11px] sm:text-[13px] text-[#c7c2b6]">
            <span className="hidden sm:inline whitespace-nowrap">{currentLevel.chapter}</span>
            <span aria-hidden="true" className="hidden sm:inline text-[#d6c6a5]/30">
              ·
            </span>
            <span className="font-serif-cn text-[#ede6d6] whitespace-nowrap">{currentLevel.title}</span>
            <span aria-hidden="true" className="hidden md:inline text-[#d6c6a5]/35">
              ·
            </span>
            <span className="hidden md:inline text-[#9fa9a6] truncate">{currentLevel.location}</span>
          </div>
        </div>

        {/* Right Functional Utility Row */}
        <div className="pointer-events-auto flex w-full flex-wrap items-center justify-end gap-1 min-[360px]:gap-1.5 sm:w-auto sm:gap-2.5 min-w-0">
          {/* 10-Level Chapter Stepper + Gallery Picker Trigger */}
          <div className="flex items-center border border-[#d6c6a5]/18 bg-[#0e1418]/92">
            <button
              type="button"
              onClick={handlePrevLevel}
              aria-label="上一关"
              className="hidden sm:flex items-center justify-center min-w-[34px] min-h-[38px] text-[#aeb5b2] hover:text-[#f3ece0] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399]"
              title="上一关"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setChapterPickerOpen((v) => !v)}
              aria-label="打开十景画册选关"
              className="flex items-center gap-1.5 min-h-[38px] px-2.5 sm:px-3 text-xs sm:text-sm border-x border-[#d6c6a5]/14 text-[#ede6d6] hover:bg-[#1a282d] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399]"
              title="打开十景画册选关"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#c8b282]" />
              <span className="font-serif-cn hidden min-[360px]:inline">画册</span>
              <span className="font-mono-num text-[11px] text-[#b4bdb9]">
                {hud.levelId}/{LEVELS.length}
              </span>
            </button>
            <button
              type="button"
              onClick={handleNextLevel}
              aria-label="下一关"
              className="hidden sm:flex items-center justify-center min-w-[34px] min-h-[38px] text-[#aeb5b2] hover:text-[#f3ece0] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399]"
              title="下一关"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Camera View Preset Toggle ("正视卷轴" / "舞台全景") */}
          <button
            type="button"
            onClick={handleToggleViewMode}
            disabled={!isPlayingOrIntro}
            className={`flex items-center gap-1.5 min-h-[40px] px-3 sm:px-3.5 text-xs sm:text-sm border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399] ${
              hud.viewMode === 'scroll'
                ? 'border-[#7bc2b2]/60 bg-[#1d3935]/95 text-[#eef7f4]'
                : 'border-[#d6c6a5]/18 bg-[#0e1418]/92 text-[#e4dccb] hover:border-[#d6c6a5]/40 hover:text-white disabled:opacity-40'
            }`}
            title="切换舞台全景 / 正视卷轴视角 (V)"
          >
            <Eye className="w-3.5 h-3.5 text-[#c8b282]" />
            <span className="hidden sm:inline">
              {hud.viewMode === 'scroll' ? '舞台全景' : '正视卷轴'}
            </span>
          </button>

          {/* Hint ("灵犀") */}
          <button
            type="button"
            onClick={handleHint}
            disabled={!isPlayingOrIntro || hud.hintsRemaining === 0}
            className={`flex items-center gap-1.5 min-h-[40px] px-3 sm:px-3.5 text-xs sm:text-sm border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399] ${
              hud.hintActive
                ? 'border-[#66b0a1]/60 bg-[#1e3c37]/95 text-[#e9f5f2]'
                : 'border-[#d6c6a5]/18 bg-[#0e1418]/92 text-[#e4dccb] hover:border-[#d6c6a5]/40 hover:text-white disabled:opacity-40'
            }`}
            title={`朝正确的方向偏转一点，每关 ${maxHints} 次，绝不会直接替你解开 (Space)`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#c8b282]" />
            <span>灵犀</span>
            <span className="font-mono-num text-[10px] text-[#9fb0ab]">{hud.hintsRemaining}</span>
          </button>

          {/* Reset ("归位") — hidden on phones to keep the utility row on one line */}
          <button
            type="button"
            onClick={handleReset}
            className="hidden sm:flex items-center gap-1.5 min-h-[40px] px-3 sm:px-3.5 text-xs sm:text-sm border border-[#d6c6a5]/18 bg-[#0e1418]/92 text-[#e4dccb] hover:border-[#d6c6a5]/40 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399]"
            title="重置初始乱序角度 (R)"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#b5bebc]" />
            <span className="hidden sm:inline">归位</span>
          </button>

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? '开启音效' : '静音'}
            className="flex items-center justify-center min-w-[40px] min-h-[40px] border border-[#d6c6a5]/18 bg-[#0e1418]/92 text-[#d4cec0] hover:border-[#d6c6a5]/40 hover:text-white transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399]"
            title={muted ? '开启古琴与山水环境音效' : '静音（关闭古琴与自然环境音）'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#8c9694]" /> : <Volume2 className="w-4 h-4 text-[#c8b282]" />}
          </button>

          {/* Settings / Accessibility / Photo Swap (keeps the header and dock clean) */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-expanded={settingsOpen}
              aria-label="设置与辅助选项"
              className={`flex items-center justify-center min-w-[40px] min-h-[40px] border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399] ${
                settingsOpen
                  ? 'border-[#7bc2b2]/60 bg-[#1d3935]/95 text-[#eef7f4]'
                  : 'border-[#d6c6a5]/18 bg-[#0e1418]/92 text-[#d4cec0] hover:border-[#d6c6a5]/40 hover:text-white'
              }`}
              title="设置、换实景图与辅助选项"
            >
              <Settings2 className="w-4 h-4 text-[#c8b282]" />
            </button>

            {settingsOpen && (
              <>
                <button
                  type="button"
                  aria-hidden="true"
                  tabIndex={-1}
                  onClick={() => setSettingsOpen(false)}
                  className="fixed inset-0 z-20 cursor-default"
                />
                <div className="absolute right-0 top-full z-30 mt-2 w-[252px] border border-[#d6c6a5]/22 bg-[#0e1418]/97 p-2 text-xs shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      fileInputRef.current?.click();
                      setSettingsOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-2 py-2 text-left text-[#e4dccb] transition-colors hover:bg-[#182228]"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#c8b282]" />
                    <span>换实景图（当前关）</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, lenient: !s.lenient }))}
                    aria-pressed={settings.lenient}
                    className="flex w-full items-center justify-between gap-2 px-2 py-2 text-left text-[#e4dccb] transition-colors hover:bg-[#182228]"
                  >
                    <span>宽容容差（+1.5°）</span>
                    <span
                      className={`flex h-4 w-7 items-center border px-0.5 transition-colors ${
                        settings.lenient
                          ? 'justify-end border-[#7bc2b2]/60 bg-[#2a4a44]'
                          : 'justify-start border-[#d6c6a5]/25 bg-[#121a1e]'
                      }`}
                    >
                      <span className={`h-3 w-3 ${settings.lenient ? 'bg-[#9fe0d1]' : 'bg-[#6d7876]'}`} />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, reducedMotion: !s.reducedMotion }))}
                    aria-pressed={settings.reducedMotion}
                    className="flex w-full items-center justify-between gap-2 px-2 py-2 text-left text-[#e4dccb] transition-colors hover:bg-[#182228]"
                  >
                    <span>减弱动效</span>
                    <span
                      className={`flex h-4 w-7 items-center border px-0.5 transition-colors ${
                        settings.reducedMotion
                          ? 'justify-end border-[#7bc2b2]/60 bg-[#2a4a44]'
                          : 'justify-start border-[#d6c6a5]/25 bg-[#121a1e]'
                      }`}
                    >
                      <span
                        className={`h-3 w-3 ${settings.reducedMotion ? 'bg-[#9fe0d1]' : 'bg-[#6d7876]'}`}
                      />
                    </span>
                  </button>

                  <div className="mt-1 border-t border-[#d6c6a5]/12 px-2 pt-2 text-[10px] leading-relaxed text-[#8b9794]">
                    方向键 / WASD 单步 0.35°（Shift 1.2°）· L 锁轴 · Space 灵犀 · V 视角 · R 归位
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
        </div>
      </header>

      {/* 10-Level Chapter Gallery Modal ("桂林十景画册") */}
      {chapterPickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="桂林十景选关画册"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#080c0e]/84 p-4 sm:p-6 overflow-y-auto"
          onClick={() => setChapterPickerOpen(false)}
        >
          <div
            className="w-full max-w-[740px] border border-[#d6c6a5]/25 bg-[#10171b] p-5 sm:p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#d6c6a5]/14">
              <div>
                <h2 className="font-serif-cn text-xl sm:text-2xl font-semibold text-[#f4ede0]">
                  桂林十景 · 寻影画册
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9ca7a4]">
                  <span>
                    已点亮 <span className="font-mono-num text-[#dfd0ae]">{solvedCount}</span> / {LEVELS.length} 处桂林名胜
                  </span>
                  <span aria-hidden="true" className="text-[#d6c6a5]/25">
                    ·
                  </span>
                  <span>
                    成就徽章 <span className="font-mono-num text-[#dfd0ae]">{totalBadgesEarned}</span> / {totalBadgesPossible}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#7f8c89]">
                  <span className="inline-flex items-center gap-1">
                    <Zap className="w-3 h-3 text-[#d4b472]" />
                    <span>神速寻影（{SPEEDRUN_THRESHOLD_SEC}秒内）</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Compass className="w-3 h-3 text-[#7bc2b2]" />
                    <span>无提示通关（0次灵犀）</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Award className="w-3 h-3 text-[#d27b6f]" />
                    <span>影韵天成（三星）</span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChapterPickerOpen(false)}
                aria-label="关闭画册"
                className="flex items-center justify-center min-w-[40px] min-h-[40px] border border-[#d6c6a5]/18 text-[#b4bdb9] hover:text-white hover:border-[#d6c6a5]/40 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="ink-scroll mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[62vh] overflow-y-auto pr-0.5">
              {LEVELS.map((lvl, idx) => {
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
                    className={`relative flex flex-col gap-2.5 overflow-hidden text-left px-3.5 py-3 border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d8c399] ${
                      active
                        ? 'border-[#7ac4b2]/60 bg-[#19302e]'
                        : 'border-[#d6c6a5]/14 bg-[#141d22] hover:border-[#d6c6a5]/35 hover:bg-[#19242a]'
                    }`}
                  >
                    {silhouetteWatermarks[lvl.id] && (
                      <img
                        src={silhouetteWatermarks[lvl.id]}
                        alt=""
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover opacity-[0.08]"
                      />
                    )}
                    <div className="relative z-10 flex items-center justify-between gap-3 w-full">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`flex items-center justify-center w-8 h-8 shrink-0 font-serif-cn text-sm border ${
                            active
                              ? 'border-[#8ad2c2]/50 bg-[#254944] text-[#f5efe2]'
                              : 'border-[#d6c6a5]/18 bg-[#0e1418] text-[#c7beaa]'
                          }`}
                        >
                          {CHAPTER_NUMERALS[idx]}
                        </span>
                        <div className="min-w-0">
                          <div className="font-serif-cn text-sm font-medium text-[#f3ece0] truncate">
                            {lvl.title}
                          </div>
                          <div className="text-[11px] text-[#9aa5a2] truncate mt-0.5">
                            {lvl.location}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        {earned > 0 ? (
                          <div>
                            <div className="text-xs tracking-wider text-[#d4b472]" aria-label={`已获 ${earned} 星`}>
                              {'★'.repeat(earned)}
                              <span className="text-[#d6c6a5]/20">{'★'.repeat(3 - earned)}</span>
                            </div>
                            {rec?.bestSeconds != null && (
                              <div className="font-mono-num text-[10px] text-[#8fa09c] mt-0.5">
                                {formatDuration(rec.bestSeconds)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#7a8683]">
                            {active ? '寻影中' : '未入画'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Per-Level Achievement Badges Row */}
                    <div className="relative z-10 flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#d6c6a5]/10">
                      <span
                        title={`神速寻影：${SPEEDRUN_THRESHOLD_SEC} 秒内完成拼合`}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border transition-colors ${
                          hasSpeedrun
                            ? 'border-[#c9a35b]/45 bg-[#292214] text-[#e6c988]'
                            : 'border-[#d6c6a5]/10 bg-[#0e1417]/60 text-[#5d6866]'
                        }`}
                      >
                        <Zap className="w-2.5 h-2.5" />
                        <span>神速寻影</span>
                      </span>

                      <span
                        title="无提示通关：全程未使用「灵犀」提示独立通关"
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border transition-colors ${
                          hasNoHint
                            ? 'border-[#68b3a2]/45 bg-[#142926] text-[#a5dcd0]'
                            : 'border-[#d6c6a5]/10 bg-[#0e1417]/60 text-[#5d6866]'
                        }`}
                      >
                        <Compass className="w-2.5 h-2.5" />
                        <span>无提示通关</span>
                      </span>

                      <span
                        title="影韵天成：获得三星完美评价"
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border transition-colors ${
                          hasPerfect
                            ? 'border-[#c86255]/45 bg-[#2a1715] text-[#e6a49a]'
                            : 'border-[#d6c6a5]/10 bg-[#0e1417]/60 text-[#5d6866]'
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

      {/* Subtle Floating Action When Admiring Revealed 3D Scroll Without Postcard Modal */}
      {hud.phase === 'POSTCARD' && hidePostcardModal && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2.5 px-3">
          <div className="flex items-center border border-[#d8c399]/35 bg-[#0e1418]/95">
            <button
              type="button"
              onClick={() => handleToggleScrollRevealMode('silhouette')}
              className={`min-h-[40px] px-3.5 text-xs sm:text-sm font-serif-cn transition-colors whitespace-nowrap ${
                hud.revealStage === 'silhouette'
                  ? 'bg-[#2a4a44] text-[#f7f2e7]'
                  : 'text-[#aeb7b4] hover:text-[#f4ede0]'
              }`}
            >
              还原剪影
            </button>
            <button
              type="button"
              onClick={() => handleToggleScrollRevealMode('photo')}
              className={`min-h-[40px] px-3.5 text-xs sm:text-sm font-serif-cn border-l border-[#d8c399]/20 transition-colors whitespace-nowrap ${
                hud.revealStage === 'photo'
                  ? 'bg-[#2a4a44] text-[#f7f2e7]'
                  : 'text-[#aeb7b4] hover:text-[#f4ede0]'
              }`}
            >
              桂林实景
            </button>
          </div>
          <button
            type="button"
            onClick={() => setHidePostcardModal(false)}
            className="min-h-[40px] px-4 text-xs sm:text-sm font-serif-cn border border-[#d8c399]/40 bg-[#10181b]/95 text-[#f4ede0] hover:bg-[#1a282c] transition-colors whitespace-nowrap"
          >
            查看明信片
          </button>
          <button
            type="button"
            onClick={handleNextLevel}
            className="min-h-[40px] px-4 text-xs sm:text-sm font-serif-cn bg-[#2e5b52] text-[#f7f2e7] hover:bg-[#386d63] transition-colors whitespace-nowrap"
          >
            {hud.levelId < LEVELS.length ? '下一关' : '再游第一关'}
          </button>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Center Viewport Occlusion) */}
      {hud.phase !== 'POSTCARD' && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-3 sm:bottom-5 z-20 flex flex-col items-center px-3 transition-transform duration-300 ease-out"
          style={{
            transform: dockCollapsed ? 'translateY(calc(100% - 30px))' : 'translateY(0)',
          }}
        >
          {/* Contextual guidance pill — sits above the dock, keeps the sculpture unobstructed */}
          <div className="mb-1 flex max-w-[680px] items-center gap-1.5 bg-[#0a1013]/85 px-2.5 py-1 text-[11px] leading-none text-[#c9d3cf]">
            {cueArrow && (
              <span aria-hidden="true" className="text-[#dfc488]">
                {cueArrow}
              </span>
            )}
            <span className="truncate">{cueText}</span>
          </div>

          {/* Compact Bottom Dock Surface */}
          <div className="pointer-events-auto w-full max-w-[680px] border border-[#d6c6a5]/18 bg-[#0e1418]/93 px-3 py-1.5">
            <div className="flex items-center justify-between gap-3 text-[11px] sm:text-xs">
              <span className="font-serif-cn min-w-0 truncate text-[#e8dfc9]" aria-live="polite">
                {hud.phase === 'INTRO' && '浮石初聚 · 旋石寻影'}
                {hud.phase === 'SNAPPING' && '光影已合 · 剪影定格'}
                {hud.phase === 'REVEAL' &&
                  (hud.revealStage === 'silhouette' ? '剪影成画 · 墨韵初显' : '水墨晕染 · 桂林实景入卷')}
                {hud.phase === 'PLAYING' &&
                  (hud.proximity > 0.72
                    ? '影韵将成 · 细微调校'
                    : hud.proximity > 0.22
                      ? '轮廓渐明 · 顺势寻影'
                      : '旋石寻影')}
              </span>

              <div className="flex shrink-0 items-center gap-2 text-[#9aa4a1]">
                <span
                  className={`whitespace-nowrap ${starOk ? 'text-[#d8c399]' : 'text-[#78827f]'}`}
                  title="三星条件：不使用灵犀，并在时限内完成"
                >
                  {starOk ? '★★★' : `★★★ ≤ ${formatDuration(hud.starSeconds)}`}
                </span>
                <span className="font-mono-num text-[11px] text-[#8f9a97]">{formatDuration(hud.elapsedSeconds)}</span>
                <span
                  className="font-mono-num text-[11px] text-[#cbb98d]"
                  title="影子的贴合程度：投影与母题剪影的重合比例"
                >
                  {fitPct}%
                </span>
              </div>
            </div>

            {/* Two-axis precision gauges — click an axis to pin it and tune one axis at a time */}
            <div className="mt-1.5 flex items-center gap-1.5">
              <AxisGauge
                label="左右"
                residual={hud.yawResidualDeg}
                locked={hud.lockedAxis === 'yaw'}
                onToggle={() =>
                  engineRef.current?.setLockedAxis(hud.lockedAxis === 'yaw' ? 'none' : 'yaw')
                }
              />
              <AxisGauge
                label="上下"
                residual={hud.pitchResidualDeg}
                locked={hud.lockedAxis === 'pitch'}
                onToggle={() =>
                  engineRef.current?.setLockedAxis(hud.lockedAxis === 'pitch' ? 'none' : 'pitch')
                }
              />
              <button
                type="button"
                onClick={() => engineRef.current?.toggleLockedAxis()}
                aria-label={hud.lockedAxis === 'none' ? '锁定一根轴' : '解除锁轴'}
                title="锁轴：只转一个方向 (L)"
                className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center border transition-colors ${
                  hud.lockedAxis === 'none'
                    ? 'border-[#d6c6a5]/18 text-[#8d9794] hover:text-[#e9ddc4]'
                    : 'border-[#dfc488]/55 bg-[#2a2415] text-[#e9d5a4]'
                }`}
              >
                {hud.lockedAxis === 'none' ? (
                  <Unlock className="h-3 w-3" />
                ) : (
                  <Lock className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setDockCollapsed((c) => !c)}
                aria-label={dockCollapsed ? '展开控制栏' : '收起控制栏'}
                className="flex h-[26px] w-[26px] shrink-0 items-center justify-center border border-[#d6c6a5]/18 text-[#8d9794] transition-colors hover:text-[#e9ddc4]"
              >
                {dockCollapsed ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>

            {/* Minimalist Ink Resonance Progress Bar */}
            <div
              role="progressbar"
              aria-label="剪影契合度"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={proximityPct}
              className="mt-1.5 h-[2px] w-full overflow-hidden bg-[#d6c6a5]/14"
            >
              <div
                className="h-full transition-all duration-150 ease-out"
                style={{
                  width: `${Math.max(4, proximityPct)}%`,
                  background:
                    hud.proximity > 0.55
                      ? 'linear-gradient(90deg, #4b9485 0%, #dfc488 100%)'
                      : '#588c80',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* POSTCARD Dual Reveal Settlement Modal (Silhouette + Real Guilin Scenery Photo) */}
      {showPostcard && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="postcard-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#090d0f]/84 p-3 sm:p-6 overflow-y-auto"
          onClick={() => setHidePostcardModal(true)}
        >
          <div
            className="relative my-auto w-full max-w-[780px] border border-[#cfc1a5] bg-[#f5efe2] text-[#1c2628] shadow-2xl p-4 sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setHidePostcardModal(true)}
              aria-label="关闭明信片，继续欣赏 3D 卷轴"
              className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center text-[#5d6a66] transition-colors hover:text-[#1c2628] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#224740]"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="border border-[#5c574b]/20 p-4 sm:p-6">
              {/* Top Showcase Toolbar: Switch between Side-by-Side Dual View and Curtain Slider */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3.5 border-b border-[#3b4442]/12">
                <div className="text-xs text-[#5d6a66] flex items-center gap-1.5">
                  <span>{currentLevel.chapter}</span>
                  <span aria-hidden="true">·</span>
                  <span>{currentLevel.location}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#35524b] font-medium">剪影与实景对照</span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center border border-[#2b3738]/20 bg-[#efe7d7]">
                    <button
                      type="button"
                      onClick={() => setCompareMode('dual')}
                      className={`flex items-center gap-1.5 min-h-[32px] px-2.5 text-xs transition-colors whitespace-nowrap ${
                        compareMode === 'dual'
                          ? 'bg-[#224740] text-[#f7f2e7]'
                          : 'text-[#394846] hover:bg-[#2b3738]/8'
                      }`}
                    >
                      <Columns2 className="w-3.5 h-3.5" />
                      <span>双画对照</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareMode('slider')}
                      className={`flex items-center gap-1.5 min-h-[32px] px-2.5 text-xs border-l border-[#2b3738]/15 transition-colors whitespace-nowrap ${
                        compareMode === 'slider'
                          ? 'bg-[#224740] text-[#f7f2e7]'
                          : 'text-[#394846] hover:bg-[#2b3738]/8'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>叠影滑观</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1 min-h-[32px] px-2.5 text-xs border border-[#2b3738]/20 text-[#394846] hover:bg-[#2b3738]/8 transition-colors whitespace-nowrap"
                    title="上传本地桂林实景摄影照片替换当前实景"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">换实景图</span>
                  </button>
                </div>
              </div>

              {/* Dual Reveal Visual Showcase */}
              {compareMode === 'dual' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                  {/* Left Plate: Restored Shadow Silhouette */}
                  <figure className="m-0">
                    <div className="relative aspect-[16/10] w-full overflow-hidden border border-[#2a3334]/20 bg-[#ebe3d2]">
                      {silhouettePreviewUrl && (
                        <img
                          src={silhouettePreviewUrl}
                          alt={`${currentLevel.title} — 光影还原剪影`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <figcaption className="mt-2 flex items-center justify-between text-[11px] text-[#5c6662]">
                      <span className="font-serif-cn text-[#273436]">寻影剪影 · 投影还原</span>
                      <span>宣纸墨影</span>
                    </figcaption>
                  </figure>

                  {/* Right Plate: Real-Life Guilin Scenery Photograph */}
                  <figure className="m-0">
                    <div className="relative aspect-[16/10] w-full overflow-hidden border border-[#2a3334]/20 bg-[#e2d9c6]">
                      {postcardPreviewUrl && (
                        <img
                          src={postcardPreviewUrl}
                          alt={`${currentLevel.location} — 实景照片`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <figcaption className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[#5c6662]">
                      <span className="font-serif-cn text-[#273436] whitespace-nowrap">
                        桂林实景 · 实景照片
                      </span>
                      <span className="truncate text-[10px] text-[#747e7a]" title={currentLevel.photoCredit}>
                        {customPhotoUrls[currentLevel.id] ? currentLevel.location : currentLevel.photoCredit}
                      </span>
                    </figcaption>
                  </figure>
                </div>
              ) : (
                /* Interactive Curtain Reveal Slider (Drag to wipe between Silhouette & Real Photo) */
                <div>
                  <div className="relative aspect-[16/10] w-full overflow-hidden border border-[#2a3334]/20 bg-[#e6decb] select-none">
                    {/* Underlying Real-Life Guilin Photo */}
                    {postcardPreviewUrl && (
                      <img
                        src={postcardPreviewUrl}
                        alt={`${currentLevel.location} — 实景照片`}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                      />
                    )}

                    {/* Clipped Restored Silhouette Layer on Left */}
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

                    {/* Vertical Brass Hairline Divider */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-0 w-[2px] bg-[#f5efe2] shadow-[0_0_10px_rgba(14,20,24,0.55)] pointer-events-none"
                      style={{ left: `${compareSplit}%`, transform: 'translateX(-50%)' }}
                    >
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 border border-[#d8c399] bg-[#162326]/92 text-[#f4ede0] flex items-center justify-center text-xs shadow-md">
                        ↔
                      </div>
                    </div>

                    {/* Accessible Range Overlay for Mouse + Touch Scrubbing */}
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={compareSplit}
                      onChange={(e) => setCompareSplit(Number(e.target.value))}
                      aria-label="拖动对比剪影与实景照片"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[#5c6662]">
                    <span>← 左：还原剪影</span>
                    <span>拖动滑块对照虚实光影</span>
                    <span>右：桂林实景 →</span>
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

              {/* Unboxed Stats Row + Earned Run Achievement Stamps */}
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
                    <div className="flex flex-wrap items-center gap-1.5">
                      {runEarnedSpeedrun && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border border-[#9f7a38]/40 bg-[#efe3c8] text-[#6d4f1c]">
                          <Zap className="w-2.5 h-2.5" />
                          <span>神速寻影</span>
                        </span>
                      )}
                      {runEarnedNoHint && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border border-[#3a7568]/40 bg-[#dfece8] text-[#225247]">
                          <Compass className="w-2.5 h-2.5" />
                          <span>无提示通关</span>
                        </span>
                      )}
                      {runEarnedPerfect && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border border-[#a43e32]/35 bg-[#f2dfdc] text-[#83281e]">
                          <Award className="w-2.5 h-2.5" />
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
                  欣赏 3D 卷轴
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
                  {hud.levelId < LEVELS.length ? '下一关' : '再游第一关'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
