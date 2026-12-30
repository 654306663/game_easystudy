import type { ProfileSettings } from "./types";

export type SfxName = "tap" | "pop" | "success" | "retry" | "win" | "star" | "whoosh";

/**
 * Tiny Web Audio sound design: all sound effects are synthesized at runtime,
 * so there are no audio downloads and no video containers.
 */
export class AudioService {
  private ctx: AudioContext | null = null;
  private soundOn = true;
  private voiceOn = true;
  private lastSpeech = 0;

  setSettings(settings: Pick<ProfileSettings, "sound" | "voice">): void {
    this.soundOn = settings.sound;
    this.voiceOn = settings.voice && settings.sound;
    if (!settings.sound) this.stopSpeech();
  }

  private context(): AudioContext | null {
    if (!this.soundOn) return null;
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return null;
        this.ctx = new Ctor();
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(freq: number, start: number, duration: number, type: OscillatorType = "sine", gain = 0.055): void {
    const ctx = this.context();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
      amp.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      amp.gain.exponentialRampToValueAtTime(gain, ctx.currentTime + start + 0.015);
      amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + duration);
      osc.connect(amp).connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + duration + 0.03);
    } catch {
      /* audio is an enhancement, never a blocker */
    }
  }

  sfx(name: SfxName): void {
    if (!this.soundOn) return;
    switch (name) {
      case "tap":
        this.tone(560, 0, 0.06, "sine", 0.035);
        break;
      case "pop":
        this.tone(680, 0, 0.07, "triangle", 0.04);
        this.tone(900, 0.045, 0.08, "sine", 0.025);
        break;
      case "success":
        this.tone(660, 0, 0.11, "sine", 0.045);
        this.tone(880, 0.1, 0.16, "sine", 0.045);
        break;
      case "retry":
        this.tone(330, 0, 0.12, "sine", 0.035);
        this.tone(280, 0.1, 0.16, "sine", 0.03);
        break;
      case "win":
        [523, 659, 784, 1046].forEach((f, i) => this.tone(f, i * 0.11, 0.28, "sine", 0.055));
        break;
      case "star":
        this.tone(1175, 0, 0.12, "triangle", 0.03);
        this.tone(1568, 0.09, 0.16, "triangle", 0.025);
        break;
      case "whoosh":
        this.tone(420, 0, 0.18, "sine", 0.025);
        this.tone(520, 0.07, 0.18, "sine", 0.02);
        break;
    }
  }

  stopSpeech(): void {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* noop */
    }
  }

  /**
   * Browser speech synthesis is used for short English listening prompts and
   * optional read-aloud. All prompts also have text on screen; the game never
   * depends on a particular voice being installed.
   */
  speak(text: string, lang: "en-US" | "zh-CN" = "en-US"): boolean {
    if (!this.voiceOn) return false;
    try {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return false;
      const now = Date.now();
      if (now - this.lastSpeech < 180) return false;
      this.lastSpeech = now;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang;
      utter.rate = lang === "en-US" ? 0.82 : 0.95;
      utter.pitch = lang === "en-US" ? 1.05 : 1.0;
      const voices = window.speechSynthesis.getVoices();
      const match = voices.find((v) => v.lang?.toLowerCase().startsWith(lang.toLowerCase().slice(0, 2)));
      if (match) utter.voice = match;
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  }
}
