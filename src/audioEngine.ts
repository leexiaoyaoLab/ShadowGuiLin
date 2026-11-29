/**
 * Procedural Web Audio API synthesizer for Shadow of Guilin.
 * Zero external audio assets — generates:
 * 1. Wood/stone rotational friction noise tracking angular velocity
 * 2. Ethereal pentatonic Guqin harmonic resonance when Δθ < 20°
 * 3. Crisp temple bronze chime (磬声) + Guqin arpeggio + ink-wash noise bloom on lock/reveal
 */

// D Major Chinese Pentatonic frequencies (宫商角徵羽: D4, E4, F#4, A4, B4, D5, E5, F#5, A5)
const PENTATONIC_HZ = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0];

export class ZenAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private frictionGain: GainNode | null = null;
  private frictionFilter: BiquadFilterNode | null = null;
  private harmonicGain: GainNode | null = null;
  private harmonicOsc1: OscillatorNode | null = null;
  private harmonicOsc2: OscillatorNode | null = null;
  private muted = false;
  private initialized = false;
  private lastPluckTime = 0;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.72;
      master.connect(ctx.destination);
      this.masterGain = master;

      // 1. Stone/wood rotational friction loop (filtered brown-ish noise)
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = output[i];
        output[i] *= 2.8;
      }

      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const frictionFilter = ctx.createBiquadFilter();
      frictionFilter.type = 'bandpass';
      frictionFilter.frequency.value = 180;
      frictionFilter.Q.value = 2.4;

      const frictionGain = ctx.createGain();
      frictionGain.gain.value = 0.0001;

      noiseSource.connect(frictionFilter);
      frictionFilter.connect(frictionGain);
      frictionGain.connect(master);
      noiseSource.start();

      this.frictionFilter = frictionFilter;
      this.frictionGain = frictionGain;

      // 2. Continuous ethereal Guqin proximity harmonic drone (D5 + A5 fifth)
      const harmonicGain = ctx.createGain();
      harmonicGain.gain.value = 0.0001;

      const harmonicFilter = ctx.createBiquadFilter();
      harmonicFilter.type = 'lowpass';
      harmonicFilter.frequency.value = 1400;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.value = 587.33; // D5

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 880.0; // A5
      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.25;

      osc1.connect(harmonicFilter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(harmonicFilter);
      harmonicFilter.connect(harmonicGain);
      harmonicGain.connect(master);

      osc1.start();
      osc2.start();

      this.harmonicOsc1 = osc1;
      this.harmonicOsc2 = osc2;
      this.harmonicGain = harmonicGain;

      this.initialized = true;
    } catch {
      // Ignore if browser blocks audio context creation
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Called each frame during PLAYING to modulate wood-stone friction & Guqin proximity harmonics.
   * @param angularSpeed rad/s magnitude of rotation
   * @param proximity 0 (far) -> 1 (exact alignment, starts rising below ~20°)
   */
  public updatePlaying(angularSpeed: number, proximity: number): void {
    if (!this.initialized || !this.ctx || !this.frictionGain || !this.frictionFilter || !this.harmonicGain) {
      return;
    }
    const now = this.ctx.currentTime;

    // Wood-stone friction modulated by angular velocity
    const speedClamped = Math.min(angularSpeed, 4.5);
    const targetFrictionGain = speedClamped > 0.03 ? Math.min(0.24, speedClamped * 0.075) : 0.0001;
    const targetFrictionFreq = 140 + speedClamped * 95;
    this.frictionGain.gain.setTargetAtTime(targetFrictionGain, now, 0.06);
    this.frictionFilter.frequency.setTargetAtTime(targetFrictionFreq, now, 0.08);

    // Guqin harmonic swell when Δθ < 20° (proximity > 0)
    const targetHarmonic = proximity > 0.02 ? Math.pow(proximity, 1.5) * 0.14 : 0.0001;
    this.harmonicGain.gain.setTargetAtTime(targetHarmonic, now, 0.14);

    if (this.harmonicOsc1 && this.harmonicOsc2) {
      // Subtle pitch shimmer settling into pure fifth as proximity -> 1
      const detune = (1 - proximity) * 14;
      this.harmonicOsc1.detune.setTargetAtTime(detune, now, 0.12);
      this.harmonicOsc2.detune.setTargetAtTime(-detune * 0.7, now, 0.12);
    }

    // Gentle periodic Guqin harmonic pluck when very close (proximity > 0.55)
    if (proximity > 0.55 && !this.muted && now - this.lastPluckTime > 1.35) {
      this.lastPluckTime = now;
      const noteIdx = Math.min(
        PENTATONIC_HZ.length - 1,
        Math.floor(4 + proximity * 4)
      );
      this.playGuqinNote(PENTATONIC_HZ[noteIdx], 0.065 * proximity, 1.4);
    }
  }

  public silenceLoop(): void {
    if (!this.initialized || !this.ctx || !this.frictionGain || !this.harmonicGain) return;
    const now = this.ctx.currentTime;
    this.frictionGain.gain.setTargetAtTime(0.0001, now, 0.08);
    this.harmonicGain.gain.setTargetAtTime(0.0001, now, 0.15);
  }

  /** Crisp temple chime (磬声) + pentatonic Guqin sweep + ink-diffusion wash on puzzle solve */
  public playRevealChord(): void {
    this.unlock();
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    this.silenceLoop();

    const now = this.ctx.currentTime;

    // 1. Temple bronze chime (磬声): fundamental + metallic overtones
    const bellPartials = [
      { freq: 587.33, gain: 0.22, decay: 3.4 },
      { freq: 1174.66, gain: 0.10, decay: 2.5 },
      { freq: 1622.0, gain: 0.055, decay: 1.9 },
      { freq: 2349.3, gain: 0.03, decay: 1.2 },
    ];

    for (const p of bellPartials) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(p.gain, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + p.decay + 0.05);
    }

    // 2. Flowing Guqin pentatonic arpeggio
    const chord = [293.66, 440.0, 587.33, 739.99, 880.0];
    chord.forEach((freq, idx) => {
      this.playGuqinNote(freq, 0.11 - idx * 0.012, 2.6, now + 0.14 + idx * 0.12);
    });

    // 3. Soft ink-bleeding brush wash (filtered noise swell)
    const washDuration = 2.0;
    const bufLen = Math.floor(this.ctx.sampleRate * washDuration);
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.6;
    }
    const washSrc = this.ctx.createBufferSource();
    washSrc.buffer = buf;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(900, now + 0.1);
    lp.frequency.exponentialRampToValueAtTime(240, now + washDuration);
    lp.Q.value = 1.1;

    const washGain = this.ctx.createGain();
    washGain.gain.setValueAtTime(0.0001, now);
    washGain.gain.linearRampToValueAtTime(0.11, now + 0.45);
    washGain.gain.exponentialRampToValueAtTime(0.0001, now + washDuration);

    washSrc.connect(lp);
    lp.connect(washGain);
    washGain.connect(this.masterGain);
    washSrc.start(now + 0.05);
    washSrc.stop(now + washDuration + 0.1);
  }

  /** Subtle hint shimmer sound when pressing 灵犀 */
  public playHintChime(): void {
    this.unlock();
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playGuqinNote(659.25, 0.08, 1.3, now);
    this.playGuqinNote(880.0, 0.06, 1.5, now + 0.14);
  }

  /** Crisp ascending pentatonic jade chime when a fragment & its shadow lock into place */
  private lastLockChimeTime = 0;

  public playPieceLockChime(lockedRatio: number): void {
    this.unlock();
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLockChimeTime < 0.11) return;
    this.lastLockChimeTime = now;

    const clamped = Math.max(0, Math.min(1, lockedRatio));
    const idx = Math.min(
      PENTATONIC_HZ.length - 1,
      Math.floor(clamped * (PENTATONIC_HZ.length - 1))
    );
    const freq = PENTATONIC_HZ[idx];
    this.playGuqinNote(freq, 0.085, 0.95, now);

    // Subtle crystalline jade harmonic overtone
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 2.0, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.042, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  private playGuqinNote(freq: number, peakGain: number, duration: number, startTime?: number): void {
    if (!this.ctx || !this.masterGain) return;
    const t0 = startTime ?? this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const harmonic = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    const hGain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    // Gentle string bend settle
    osc.frequency.exponentialRampToValueAtTime(freq * 1.003, t0 + 0.06);
    osc.frequency.exponentialRampToValueAtTime(freq, t0 + 0.25);

    harmonic.type = 'sine';
    harmonic.frequency.setValueAtTime(freq * 2, t0);
    hGain.gain.value = 0.28;

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4.5, t0);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.4, t0 + duration);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(filter);
    harmonic.connect(hGain);
    hGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t0);
    harmonic.start(t0);
    osc.stop(t0 + duration + 0.04);
    harmonic.stop(t0 + duration + 0.04);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
