import type { AudioSettings } from './SaveStore.ts';

/**
 * Procedural Web Audio synthesizer (zero external MP3 weight, instant unlock on gesture):
 *  - Continuous engine RPM synth + exhaust rumble
 *  - Boost turbine whine
 *  - Crisp impact thuds, crate splinters, explosion boom
 *  - Coin & Star harmonic chimes + Finish fanfare
 *  - Subtle atmospheric biome ambient bed
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private ambientOsc: OscillatorNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private settings: AudioSettings = { master: 0.8, music: 0.45, sfx: 0.85, muted: false };
  private unlocked = false;

  unlock(): void {
    if (this.unlocked) {
      this.ctx?.resume().catch(() => {});
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Engine continuous synth
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      const engFilter = this.ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 420;
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 58;
      this.engineSub = this.ctx.createOscillator();
      this.engineSub.type = 'triangle';
      this.engineSub.frequency.value = 29;
      this.engineOsc.connect(engFilter);
      this.engineSub.connect(engFilter);
      engFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);
      this.engineOsc.start();
      this.engineSub.start();

      // Subtle atmospheric wind/hum bed
      this.ambientOsc = this.ctx.createOscillator();
      this.ambientOsc.type = 'triangle';
      this.ambientOsc.frequency.value = 65;
      this.ambientFilter = this.ctx.createBiquadFilter();
      this.ambientFilter.type = 'lowpass';
      this.ambientFilter.frequency.value = 180;
      const ambGain = this.ctx.createGain();
      ambGain.gain.value = 0.08;
      this.ambientOsc.connect(this.ambientFilter);
      this.ambientFilter.connect(ambGain);
      ambGain.connect(this.musicGain);
      this.ambientOsc.start();

      // Filtered pink-ish noise ambient wind bed synced to WeatherDirector gust envelope
      const noiseLen = Math.floor(this.ctx.sampleRate * 2.0);
      const noiseBuf = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < noiseLen; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.06) * 1.4));
      }
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 320;
      this.windFilter.Q.value = 0.85;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.0;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.musicGain);
      windSrc.start();

      this.unlocked = true;
      this.applySettings(this.settings);
    } catch {
      // Ignore if audio unavailable
    }
  }

  applySettings(settings: AudioSettings): void {
    this.settings = settings;
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(settings.muted ? 0 : settings.master, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(settings.sfx, now, 0.04);
    this.musicGain.gain.setTargetAtTime(settings.music, now, 0.04);
  }

  setBiomeAmbience(isFrozen: boolean, isIndustrial: boolean): void {
    if (!this.ctx || !this.ambientOsc || !this.ambientFilter) return;
    const now = this.ctx.currentTime;
    this.ambientOsc.frequency.setTargetAtTime(isFrozen ? 112 : isIndustrial ? 54 : 74, now, 0.35);
    this.ambientFilter.frequency.setTargetAtTime(isFrozen ? 320 : isIndustrial ? 140 : 210, now, 0.35);
  }

  /** Modulates the ambient filtered-noise wind bed from WeatherDirector's live gust envelope. */
  updateWind(active: boolean, windSpeed: number, gust: number, stormFactor: number): void {
    if (!this.ctx || !this.windGain || !this.windFilter) return;
    const now = this.ctx.currentTime;
    if (!active || this.settings.muted) {
      this.windGain.gain.setTargetAtTime(0, now, 0.25);
      return;
    }
    const normWind = Math.max(0.2, Math.min(2.6, windSpeed));
    const targetFreq = 200 + stormFactor * 260 + gust * 440 + (normWind - 0.5) * 90;
    const targetGain = 0.015 + stormFactor * 0.042 + gust * 0.055 * (0.55 + stormFactor * 0.45);
    this.windFilter.frequency.setTargetAtTime(Math.min(1400, targetFreq), now, 0.25);
    this.windGain.gain.setTargetAtTime(Math.min(0.14, targetGain), now, 0.25);
  }

  updateEngine(active: boolean, speedMps: number, boosting: boolean): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSub) return;
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const rpmHz = 52 + Math.min(speedMps, 48) * 3.8 + (boosting ? 38 : 0);
    this.engineOsc.frequency.setTargetAtTime(rpmHz, now, 0.05);
    this.engineSub.frequency.setTargetAtTime(rpmHz * 0.5, now, 0.05);
    this.engineGain.gain.setTargetAtTime(boosting ? 0.14 : 0.085, now, 0.06);
  }

  playImpact(intensity: number, heavy: boolean): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = heavy ? 'square' : 'triangle';
    osc.frequency.setValueAtTime(heavy ? 120 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + (heavy ? 0.28 : 0.14));
    g.gain.setValueAtTime(Math.min(0.32, 0.12 + intensity * 0.2), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.32 : 0.16));
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  playExplosion(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    // Low sub boom
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + 0.65);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(650, now);
    filt.frequency.exponentialRampToValueAtTime(90, now + 0.6);
    g.gain.setValueAtTime(0.4, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    osc.connect(filt);
    filt.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.72);
  }

  playCoin(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.setValueAtTime(1240, now + 0.055);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playStar(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.34);
    });
  }

  playClear(cleared: boolean): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const notes = cleared ? [440, 554.37, 659.25, 880] : [220, 196, 155.56];
    notes.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = cleared ? 'triangle' : 'sawtooth';
      const t = now + idx * (cleared ? 0.08 : 0.12);
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  playClick(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.04);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  dispose(): void {
    try {
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}
