/**
 * 100% Procedural Web Audio synthesizer for the simple water sprayer:
 * - Pneumatic air-pump whoosh (modulated by piston motion)
 * - Crisp mechanical valve click on trigger open/close
 * - Fine pressurized water spray mist hiss (scaled by deltaP)
 */
export class SprayerAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sprayFilter: BiquadFilterNode | null = null;
  private sprayGain: GainNode | null = null;
  private pumpFilter: BiquadFilterNode | null = null;
  private pumpGain: GainNode | null = null;
  private enabled = false;
  private prevValveOpen = false;

  private ensureInitialized(): boolean {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return true;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    // 2-second white/pink noise loop buffer
    const sr = ctx.sampleRate;
    const len = sr * 2;
    const buffer = ctx.createBuffer(1, len, sr);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.32;
    }

    // Spray hiss channel (high-bandpass shimmering mist sound)
    const spraySource = ctx.createBufferSource();
    spraySource.buffer = buffer;
    spraySource.loop = true;

    const sprayFilter = ctx.createBiquadFilter();
    sprayFilter.type = 'bandpass';
    sprayFilter.frequency.value = 2600;
    sprayFilter.Q.value = 0.85;

    const sprayGain = ctx.createGain();
    sprayGain.gain.value = 0;

    spraySource.connect(sprayFilter);
    sprayFilter.connect(sprayGain);
    sprayGain.connect(masterGain);
    spraySource.start();

    // Pneumatic pump air-flow channel (mid-low airy swoosh)
    const pumpSource = ctx.createBufferSource();
    pumpSource.buffer = buffer;
    pumpSource.loop = true;

    const pumpFilter = ctx.createBiquadFilter();
    pumpFilter.type = 'bandpass';
    pumpFilter.frequency.value = 620;
    pumpFilter.Q.value = 1.6;

    const pumpGain = ctx.createGain();
    pumpGain.gain.value = 0;

    pumpSource.connect(pumpFilter);
    pumpFilter.connect(pumpGain);
    pumpGain.connect(masterGain);
    pumpSource.start();

    this.sprayFilter = sprayFilter;
    this.sprayGain = sprayGain;
    this.pumpFilter = pumpFilter;
    this.pumpGain = pumpGain;

    return true;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      this.ensureInitialized();
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(enabled ? 0.42 : 0, now, 0.06);
    }
  }

  private playValveClick(opening: boolean): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(opening ? 520 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.045);

    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public update(params: {
    valveOpen: boolean;
    sprayIntensity: number;
    pumpVelocity: number;
    isAirOnly: boolean;
  }): void {
    if (params.valveOpen !== this.prevValveOpen) {
      this.prevValveOpen = params.valveOpen;
      this.playValveClick(params.valveOpen);
    }

    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (this.sprayFilter && this.sprayGain) {
      const activeSpray = params.valveOpen ? params.sprayIntensity : 0;
      const targetFreq = params.isAirOnly
        ? 3800 + activeSpray * 1400
        : 2200 + activeSpray * 2400;
      const targetVol = activeSpray > 0.02 ? 0.08 + activeSpray * 0.48 : 0;
      this.sprayFilter.frequency.setTargetAtTime(targetFreq, now, 0.05);
      this.sprayGain.gain.setTargetAtTime(targetVol, now, 0.04);
    }

    if (this.pumpFilter && this.pumpGain) {
      const speed = Math.min(1, Math.abs(params.pumpVelocity) / 4.2);
      const isDown = params.pumpVelocity < 0;
      this.pumpFilter.frequency.setTargetAtTime(isDown ? 520 + speed * 420 : 780 + speed * 300, now, 0.04);
      this.pumpGain.gain.setTargetAtTime(speed > 0.05 ? speed * 0.36 : 0, now, 0.04);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
