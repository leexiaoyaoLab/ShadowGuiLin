/**
 * Procedural Background Soundscape Manager for 《寻影·桂林》.
 * Pure Web Audio API synthesis (zero external MP3/audio files) generating
 * scene-specific Guilin ambient soundscapes:
 * - Flowing Li River water / calm lake ripples / karst valley breeze
 * - Natural mountain & river birdsong chirps
 * - Gentle meditative Guqin (古琴) pentatonic phrases & soft distant chimes
 */

export type SoundscapeSceneId =
  | 'river_guqin'
  | 'mountain_birdsong'
  | 'lake_pagoda'
  | 'courtyard_guqin';

interface SceneProfile {
  id: SoundscapeSceneId;
  label: string;
  waterGain: number;
  waterFreq: number;
  waterLfoHz: number;
  breezeGain: number;
  breezeFreq: number;
  guqinScaleHz: number[];
  guqinVolume: number;
  guqinIntervalMs: [number, number];
  birdProbability: number;
  birdIntervalMs: [number, number];
  chimeProbability: number;
}

const SCENE_PROFILES: Record<SoundscapeSceneId, SceneProfile> = {
  // 象鼻山、兴坪佳境、富里桥：漓江轻流 + 清越古琴 + 偶发水鸟
  river_guqin: {
    id: 'river_guqin',
    label: '漓江流水 · 清越古琴',
    waterGain: 0.16,
    waterFreq: 420,
    waterLfoHz: 0.12,
    breezeGain: 0.045,
    breezeFreq: 900,
    guqinScaleHz: [146.83, 164.81, 196.0, 220.0, 246.94, 293.66, 329.63, 392.0, 440.0],
    guqinVolume: 0.075,
    guqinIntervalMs: [2400, 4600],
    birdProbability: 0.42,
    birdIntervalMs: [5500, 11500],
    chimeProbability: 0.08,
  },
  // 九马画山、阳朔大榕树：山谷竹风 + 清脆鸟鸣 + 稀疏琴韵
  mountain_birdsong: {
    id: 'mountain_birdsong',
    label: '空谷林风 · 山间鸟鸣',
    waterGain: 0.075,
    waterFreq: 320,
    waterLfoHz: 0.09,
    breezeGain: 0.11,
    breezeFreq: 760,
    guqinScaleHz: [164.81, 196.0, 220.0, 261.63, 293.66, 329.63, 392.0, 440.0],
    guqinVolume: 0.055,
    guqinIntervalMs: [3400, 6200],
    birdProbability: 0.85,
    birdIntervalMs: [3200, 7200],
    chimeProbability: 0.05,
  },
  // 日月双塔、逍遥楼、古南门：湖畔轻波 + 沉静古琴 + 远塔风铃
  lake_pagoda: {
    id: 'lake_pagoda',
    label: '杉湖夜韵 · 悠远琴磬',
    waterGain: 0.125,
    waterFreq: 360,
    waterLfoHz: 0.1,
    breezeGain: 0.055,
    breezeFreq: 680,
    guqinScaleHz: [130.81, 146.83, 164.81, 196.0, 220.0, 261.63, 293.66, 329.63],
    guqinVolume: 0.08,
    guqinIntervalMs: [2600, 5000],
    birdProbability: 0.25,
    birdIntervalMs: [7500, 14000],
    chimeProbability: 0.34,
  },
  // 东西巷、靖江王府：古巷幽琴 + 细微庭风
  courtyard_guqin: {
    id: 'courtyard_guqin',
    label: '古巷幽琴 · 疏风清韵',
    waterGain: 0.035,
    waterFreq: 280,
    waterLfoHz: 0.08,
    breezeGain: 0.065,
    breezeFreq: 620,
    guqinScaleHz: [146.83, 164.81, 185.0, 220.0, 246.94, 293.66, 329.63, 369.99, 440.0],
    guqinVolume: 0.09,
    guqinIntervalMs: [2100, 4100],
    birdProbability: 0.45,
    birdIntervalMs: [6000, 12000],
    chimeProbability: 0.18,
  },
};

export function getSoundscapeSceneForLevel(levelId: number): SoundscapeSceneId {
  switch (levelId) {
    case 0: // 序章 · 漓江初影
    case 1: // 象鼻山
    case 2: // 斜阳映峰 · 兴坪佳境
    case 10: // 遇龙河富里桥
      return 'river_guqin';
    case 3: // 阳朔月亮山
    case 8: // 七星公园骆驼山
      return 'mountain_birdsong';
    case 5: // 古榕合门 · 古南门
    case 6: // 双塔斜照 · 日月双塔
    case 7: // 登楼望江 · 逍遥楼
      return 'lake_pagoda';
    case 4: // 穿梁入巷 · 东西巷
    case 9: // 靖江王府
    default:
      return 'courtyard_guqin';
  }
}

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export class BackgroundSoundscapeManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;

  // Continuous ambient beds (flowing water + soft valley breeze)
  private waterGain: GainNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private waterLfo: OscillatorNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;

  private initialized = false;
  private disposed = false;
  private muted = false;
  private ducked = false;
  private activeProfile: SceneProfile = SCENE_PROFILES.river_guqin;

  private guqinTimerId = 0;
  private birdTimerId = 0;
  private lastNoteIndex = 3;

  public unlock(): void {
    if (this.disposed) return;

    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.applyMasterGain(0.5);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.connect(ctx.destination);
      this.masterGain = master;

      const duck = ctx.createGain();
      duck.gain.setValueAtTime(this.ducked ? 0.42 : 1.0, ctx.currentTime);
      duck.connect(master);
      this.duckGain = duck;

      // Build seamless 4-second brown/pink ambient noise buffer for water & breeze
      const sampleRate = ctx.sampleRate;
      const len = sampleRate * 4;
      const brownBuf = ctx.createBuffer(1, len, sampleRate);
      const brownData = brownBuf.getChannelData(0);
      let bLast = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        bLast = (bLast + 0.032 * w) / 1.032;
        // Seamless loop fade near buffer boundaries
        const edge = Math.min(i / 2000, (len - 1 - i) / 2000, 1);
        brownData[i] = bLast * 3.1 * edge;
      }

      const pinkBuf = ctx.createBuffer(1, len, sampleRate);
      const pinkData = pinkBuf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        const edge = Math.min(i / 2000, (len - 1 - i) / 2000, 1);
        pinkData[i] = (b0 + b1 + b2 + white * 0.018) * 1.45 * edge;
      }

      // 1. Flowing Li River Water Bed (low-passed brown noise with slow organic ripple LFO)
      const waterSrc = ctx.createBufferSource();
      waterSrc.buffer = brownBuf;
      waterSrc.loop = true;

      const waterFilter = ctx.createBiquadFilter();
      waterFilter.type = 'bandpass';
      waterFilter.frequency.value = this.activeProfile.waterFreq;
      waterFilter.Q.value = 0.85;

      const waterGain = ctx.createGain();
      waterGain.gain.value = this.activeProfile.waterGain;

      const waterLfo = ctx.createOscillator();
      waterLfo.type = 'sine';
      waterLfo.frequency.value = this.activeProfile.waterLfoHz;
      const waterLfoDepth = ctx.createGain();
      waterLfoDepth.gain.value = 115;
      waterLfo.connect(waterLfoDepth);
      waterLfoDepth.connect(waterFilter.frequency);

      waterSrc.connect(waterFilter);
      waterFilter.connect(waterGain);
      waterGain.connect(duck);
      waterSrc.start();
      waterLfo.start();

      this.waterFilter = waterFilter;
      this.waterGain = waterGain;
      this.waterLfo = waterLfo;

      // 2. Soft Karst Breeze / Bamboo Leaves Bed (airy pink noise)
      const breezeSrc = ctx.createBufferSource();
      breezeSrc.buffer = pinkBuf;
      breezeSrc.loop = true;

      const breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = 'bandpass';
      breezeFilter.frequency.value = this.activeProfile.breezeFreq;
      breezeFilter.Q.value = 1.4;

      const breezeGain = ctx.createGain();
      breezeGain.gain.value = this.activeProfile.breezeGain;

      const breezeLfo = ctx.createOscillator();
      breezeLfo.type = 'sine';
      breezeLfo.frequency.value = 0.07;
      const breezeLfoDepth = ctx.createGain();
      breezeLfoDepth.gain.value = 160;
      breezeLfo.connect(breezeLfoDepth);
      breezeLfoDepth.connect(breezeFilter.frequency);

      breezeSrc.connect(breezeFilter);
      breezeFilter.connect(breezeGain);
      breezeGain.connect(duck);
      breezeSrc.start();
      breezeLfo.start();

      this.breezeFilter = breezeFilter;
      this.breezeGain = breezeGain;

      this.initialized = true;
      this.applySceneParameters(0.6);
      this.applyMasterGain(1.2);
      this.scheduleNextGuqinPhrase(1100);
      this.scheduleNextBirdsong(2800);
    } catch {
      // Gracefully ignore if Web Audio is unavailable
    }
  }

  public setLevelScene(levelId: number): void {
    const sceneId = getSoundscapeSceneForLevel(levelId);
    const nextProfile = SCENE_PROFILES[sceneId];
    if (this.activeProfile.id === nextProfile.id) return;
    this.activeProfile = nextProfile;
    this.applySceneParameters(1.1);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted && this.initialized && this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
    this.applyMasterGain(0.14);
  }

  public setDucked(ducked: boolean): void {
    this.ducked = ducked;
    if (!this.initialized || !this.ctx || !this.duckGain) return;
    this.duckGain.gain.setTargetAtTime(ducked ? 0.36 : 1.0, this.ctx.currentTime, 0.25);
  }

  public getActiveSceneLabel(): string {
    return this.activeProfile.label;
  }

  private applyMasterGain(timeConstant: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const target = this.muted ? 0.0001 : 0.78;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, timeConstant);
  }

  private applySceneParameters(timeConstant: number): void {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    const p = this.activeProfile;
    this.waterGain?.gain.setTargetAtTime(p.waterGain, now, timeConstant);
    this.waterFilter?.frequency.setTargetAtTime(p.waterFreq, now, timeConstant);
    this.waterLfo?.frequency.setTargetAtTime(p.waterLfoHz, now, timeConstant);
    this.breezeGain?.gain.setTargetAtTime(p.breezeGain, now, timeConstant);
    this.breezeFilter?.frequency.setTargetAtTime(p.breezeFreq, now, timeConstant);
  }

  private scheduleNextGuqinPhrase(initialDelayMs?: number): void {
    if (this.disposed) return;
    window.clearTimeout(this.guqinTimerId);
    const [minMs, maxMs] = this.activeProfile.guqinIntervalMs;
    const delay = initialDelayMs ?? randomBetween(minMs, maxMs);

    this.guqinTimerId = window.setTimeout(() => {
      if (this.disposed) return;
      if (this.initialized && this.ctx && this.ctx.state === 'running' && !this.muted && !this.ducked) {
        this.playAmbientGuqinPhrase();
      }
      this.scheduleNextGuqinPhrase();
    }, delay);
  }

  private scheduleNextBirdsong(initialDelayMs?: number): void {
    if (this.disposed) return;
    window.clearTimeout(this.birdTimerId);
    const [minMs, maxMs] = this.activeProfile.birdIntervalMs;
    const delay = initialDelayMs ?? randomBetween(minMs, maxMs);

    this.birdTimerId = window.setTimeout(() => {
      if (this.disposed) return;
      if (this.initialized && this.ctx && this.ctx.state === 'running' && !this.muted && !this.ducked) {
        if (Math.random() < this.activeProfile.birdProbability) {
          this.playNaturalBirdsong();
        } else if (Math.random() < this.activeProfile.chimeProbability) {
          this.playDistantPagodaChime();
        }
      }
      this.scheduleNextBirdsong();
    }, delay);
  }

  /** Plays a gentle 1–3 note traditional pentatonic Guqin phrase with natural string glide */
  private playAmbientGuqinPhrase(): void {
    if (!this.ctx || !this.duckGain) return;
    const scale = this.activeProfile.guqinScaleHz;
    const noteCount = Math.random() < 0.45 ? 1 : Math.random() < 0.78 ? 2 : 3;
    const now = this.ctx.currentTime;

    let offset = 0;
    for (let i = 0; i < noteCount; i++) {
      // Stepwise melodic motion in pentatonic scale feels calm and human
      const step = Math.floor(randomBetween(-2, 3));
      this.lastNoteIndex = Math.max(0, Math.min(scale.length - 1, this.lastNoteIndex + step));
      const freq = scale[this.lastNoteIndex];
      const slideIn = i === 0 && Math.random() < 0.45;
      const vol = this.activeProfile.guqinVolume * randomBetween(0.75, 1.05) * (i === 0 ? 1 : 0.82);
      const dur = randomBetween(2.6, 4.2);

      this.triggerGuqinPluck(freq, vol, dur, now + offset, slideIn);
      offset += randomBetween(0.45, 0.95);
    }
  }

  private triggerGuqinPluck(
    freq: number,
    peakGain: number,
    duration: number,
    startTime: number,
    withSlide: boolean
  ): void {
    if (!this.ctx || !this.duckGain) return;

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    const overtoneGain = this.ctx.createGain();

    osc.type = 'triangle';
    if (withSlide) {
      // Traditional Guqin "绰" (upward subtle slide into pitch)
      osc.frequency.setValueAtTime(freq * 0.94, startTime);
      osc.frequency.exponentialRampToValueAtTime(freq, startTime + 0.14);
    } else {
      osc.frequency.setValueAtTime(freq, startTime);
    }

    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2, startTime);
    overtoneGain.gain.value = 0.22;

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 3.8, startTime);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.25, startTime + duration);
    filter.Q.value = 0.9;

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.022);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    overtone.connect(overtoneGain);
    overtoneGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.duckGain);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + duration + 0.06);
    overtone.stop(startTime + duration + 0.06);
  }

  /** Soft mountain/riverside bird chirp using gentle frequency-glided sine syllables */
  private playNaturalBirdsong(): void {
    if (!this.ctx || !this.duckGain) return;
    const now = this.ctx.currentTime;
    const syllables = Math.random() < 0.55 ? 2 : 3;
    const baseFreq = randomBetween(2150, 3200);

    let t = now;
    for (let i = 0; i < syllables; i++) {
      const dur = randomBetween(0.09, 0.16);
      const fStart = baseFreq * randomBetween(0.92, 1.06);
      const fPeak = fStart * randomBetween(1.14, 1.32);
      const fEnd = fStart * randomBetween(0.96, 1.08);

      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(fStart, t);
      osc.frequency.exponentialRampToValueAtTime(fPeak, t + dur * 0.45);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t + dur);

      filter.type = 'bandpass';
      filter.frequency.value = fPeak;
      filter.Q.value = 1.6;

      const peak = randomBetween(0.014, 0.026);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + dur * 0.25);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.duckGain);

      osc.start(t);
      osc.stop(t + dur + 0.03);

      t += dur + randomBetween(0.06, 0.14);
    }
  }

  /** Distant delicate bronze wind-chime overtone for lakeside pagoda & pavilion chapters */
  private playDistantPagodaChime(): void {
    if (!this.ctx || !this.duckGain) return;
    const now = this.ctx.currentTime;
    const base = [523.25, 587.33, 659.25, 783.99][Math.floor(Math.random() * 4)];
    const partials = [
      { ratio: 1.0, gain: 0.022, decay: 2.8 },
      { ratio: 2.74, gain: 0.008, decay: 1.7 },
    ];

    for (const p of partials) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * p.ratio, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(p.gain, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

      osc.connect(gain);
      gain.connect(this.duckGain);

      osc.start(now);
      osc.stop(now + p.decay + 0.05);
    }
  }

  public dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.guqinTimerId);
    window.clearTimeout(this.birdTimerId);
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
