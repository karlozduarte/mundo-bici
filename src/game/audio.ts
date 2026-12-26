/**
 * Zero-dependency Web Audio synthesizer for cycling ambience & SFX.
 */
export class BikeAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private brakeGain: GainNode | null = null;
  private brakeFilter: BiquadFilterNode | null = null;
  private muted = false;
  private ready = false;
  private tickAccum = 0;
  private birdTimer = 3.5;

  public unlock() {
    if (this.ready) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.45;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Filtered noise buffer reused for wind & brakes
      const bufSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Wind rush
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = buffer;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 320;
      windFilter.Q.value = 0.8;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.015;
      windSrc.connect(windFilter).connect(windGain).connect(master);
      windSrc.start();
      this.windFilter = windFilter;
      this.windGain = windGain;

      // Brake pad swoosh
      const brakeSrc = ctx.createBufferSource();
      brakeSrc.buffer = buffer;
      brakeSrc.loop = true;
      const brakeFilter = ctx.createBiquadFilter();
      brakeFilter.type = 'bandpass';
      brakeFilter.frequency.value = 1400;
      brakeFilter.Q.value = 2.4;
      const brakeGain = ctx.createGain();
      brakeGain.gain.value = 0;
      brakeSrc.connect(brakeFilter).connect(brakeGain).connect(master);
      brakeSrc.start();
      this.brakeFilter = brakeFilter;
      this.brakeGain = brakeGain;

      this.ready = true;
    } catch {
      // Audio unavailable
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public update(dt: number, speedMps: number, isPedaling: boolean, isBraking: boolean, started: boolean) {
    if (!this.ready || !this.ctx || !this.windGain || !this.windFilter || !this.brakeGain || !this.brakeFilter) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const speedRatio = Math.min(1, Math.abs(speedMps) / 11);

    // Wind swells smoothly with speed
    const targetWindGain = started ? 0.018 + speedRatio * 0.14 : 0.012;
    const targetWindFreq = 260 + speedRatio * 820;
    this.windGain.gain.setTargetAtTime(targetWindGain, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.08);

    // Soft tire/rim brake swoosh
    const brakingStrength = isBraking && speedRatio > 0.08 ? Math.min(1, speedRatio * 1.1) : 0;
    this.brakeGain.gain.setTargetAtTime(brakingStrength * 0.11, now, 0.04);
    this.brakeFilter.frequency.setTargetAtTime(950 + speedRatio * 1200, now, 0.05);

    // Subtle freehub ratchet click when coasting forward
    if (started && !isPedaling && speedMps > 1.4 && !isBraking) {
      const clickRate = 6 + speedRatio * 20;
      this.tickAccum += dt * clickRate;
      if (this.tickAccum >= 1) {
        this.tickAccum -= Math.floor(this.tickAccum);
        this.playFreehubClick(0.022 + speedRatio * 0.02);
      }
    } else {
      this.tickAccum = 0;
    }

    // Occasional distant neighborhood bird chirp
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = 5.5 + Math.random() * 8;
      if (!this.muted) {
        this.playBirdChirp();
      }
    }
  }

  private playFreehubClick(vol: number) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650 + Math.random() * 250, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.012);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.016);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.018);
  }

  public playBell() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Double classic brass bicycle bell ring ("riing-riing")
    const hits = [0, 0.14];
    for (const offset of hits) {
      const t = now + offset;
      const freqs = [2280, 4590, 5820];
      const amps = [0.22, 0.11, 0.06];
      const decays = [0.65, 0.42, 0.25];
      freqs.forEach((f, i) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(amps[i], t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + decays[i]);
        osc.connect(g).connect(this.masterGain!);
        osc.start(t);
        osc.stop(t + decays[i] + 0.02);
      });
    }
  }

  public playDiscoveryChime() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.11;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(g).connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  public playBump(heavy = false) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = heavy ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(heavy ? 115 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 36 : 48, now + (heavy ? 0.22 : 0.12));
    g.gain.setValueAtTime(heavy ? 0.36 : 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (heavy ? 0.25 : 0.14));
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (heavy ? 0.26 : 0.15));
  }

  public playSpeedWarning() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [0, 0.11].forEach((offset) => {
      const t = now + offset;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(740, t);
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      osc.connect(g).connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.09);
    });
  }

  private playBirdChirp() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const base = 2400 + Math.random() * 900;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.13;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.38, t + 0.055);
      osc.frequency.exponentialRampToValueAtTime(base * 1.05, t + 0.1);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.022, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  public dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.ready = false;
  }
}
