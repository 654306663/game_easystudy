import { AudioService } from "../core/audio";
import { CONTENT_VERSION, DIFFICULTY_LABELS, OBJECTIVES, SUBJECTS, ZONE_META } from "../core/content";
import { makeEvidence } from "../core/learning";
import type { Stage } from "../core/stage";
import type {
  EvidenceKind,
  EvidenceRecord,
  HintLevel,
  MissionDef,
  Profile,
  TemplateDef,
} from "../core/types";
import { $, escapeHtml } from "../core/util";
import type { GameContext, GameEvidenceOptions, GameInstance, GameModule } from "./kit";

export interface GameHostResult {
  template: TemplateDef;
  mission: MissionDef;
  evidence: EvidenceRecord[];
  hintsUsed: number;
  errors: number;
  startedAt: Date;
  finishedAt: Date;
}

export interface GameHostCallbacks {
  onFinish(result: GameHostResult): void;
  onExit(): void;
}

/**
 * Owns the DOM HUD around a mini-game, converts game events into evidence and
 * enforces hint bookkeeping. It never writes IndexedDB itself: App settles the
 * mission after onFinish.
 */
export class GameHost {
  private layer = $("#game-ui");
  private eyebrowEl = $("#game-eyebrow");
  private titleEl = $("#game-title");
  private roundsEl = $("#game-rounds");
  private hintBtn = $("#game-hint") as HTMLButtonElement;
  private exitBtn = $("#game-exit") as HTMLButtonElement;
  private hintBox = $("#game-hintbox");
  private feedbackEl = $("#game-feedback");
  private root = $("#game-root");
  private game: GameInstance | null = null;
  private cleanups: (() => void)[] = [];
  private evidence: EvidenceRecord[] = [];
  private hintsUsed = 0;
  private errors = 0;
  private hintUsedThisRound = false;
  private hintLevel: HintLevel = 1;
  private hintClicksThisRound = 0;
  private startedAt = new Date();
  private finished = false;
  private disposed = false;
  private feedbackTimer = 0;
  private readonly onExitClick = () => this.callbacks.onExit();
  private readonly onHintClick = () => this.showHint();

  constructor(
    private readonly stage: Stage,
    private readonly module: GameModule,
    private readonly template: TemplateDef,
    private readonly mission: MissionDef,
    private readonly profile: Profile,
    private readonly audio: AudioService,
    private readonly callbacks: GameHostCallbacks,
  ) {}

  get scene() {
    return this.game?.scene ?? null;
  }

  get camera() {
    return this.game?.camera ?? null;
  }

  get isFinished(): boolean {
    return this.finished;
  }

  start(): void {
    const subject = SUBJECTS[this.template.subject];
    const zone = ZONE_META[this.template.zone];
    this.eyebrowEl.textContent = `${subject.name} · ${zone.name} · ${DIFFICULTY_LABELS[this.mission.difficulty]} · ${this.mission.title}`;
    this.titleEl.textContent = this.template.title;
    this.root.innerHTML = "";
    this.hintBox.classList.add("hidden");
    this.feedbackEl.classList.remove("show", "good", "bad", "info");
    this.evidence = [];
    this.hintsUsed = 0;
    this.errors = 0;
    this.hintUsedThisRound = false;
    this.hintClicksThisRound = 0;
    this.hintLevel = 1;
    this.startedAt = new Date();
    this.finished = false;
    this.disposed = false;
    this.layer.classList.remove("hidden");
    this.exitBtn.disabled = false;
    this.hintBtn.disabled = false;
    this.renderRounds();
    this.exitBtn.addEventListener("click", this.onExitClick);
    this.hintBtn.addEventListener("click", this.onHintClick);

    const objective = OBJECTIVES[this.mission.objectiveId] ?? {
      id: this.mission.objectiveId,
      subject: this.template.subject,
      band: this.template.band,
      title: this.template.title,
      statement: this.template.summary,
    };
    const ctx: GameContext = {
      root: this.root,
      stage: this.stage,
      profile: this.profile,
      mission: this.mission,
      template: this.template,
      objective,
      onCleanup: (fn) => this.cleanups.push(fn),
      recordEvidence: (kind, options) => this.recordEvidence(kind, options),
      finish: () => this.finish(),
      feedback: (message, tone = "info") => this.feedback(message, tone),
      sfx: (name) => this.audio.sfx(name),
      speak: (text, lang) => this.audio.speak(text, lang),
    };
    this.game = this.module.create(ctx);
    this.game.start();
  }

  update(dt: number, elapsed: number): void {
    if (!this.game || this.disposed) return;
    this.game.update(dt, elapsed);
  }

  resize(width: number, height: number): void {
    if (this.game?.camera) {
      this.game.camera.aspect = width / height;
      this.game.camera.updateProjectionMatrix();
    }
    this.game?.onResize?.(width, height);
  }

  private renderRounds(): void {
    const total = Math.max(1, this.mission.rounds);
    const done = Math.min(total, this.evidence.length);
    const dots = Array.from({ length: total }, (_, i) => {
      const state = i < done ? "is-done" : i === done ? "is-current" : "";
      return `<span class="round-dot ${state}" aria-hidden="true">${i < done ? "✓" : i + 1}</span>`;
    }).join("");
    this.roundsEl.innerHTML = `<div class="round-pips">${dots}</div><span class="round-label">${done} / ${total} 轮</span>`;
    this.roundsEl.setAttribute("aria-label", `本关共 ${total} 轮，已完成 ${done} 轮`);
  }

  private recordEvidence(kind: EvidenceKind, options: GameEvidenceOptions = {}): void {
    if (this.finished || this.disposed) return;
    if (this.evidence.length >= this.mission.rounds) return;
    let effectiveKind: EvidenceKind = kind;
    if (this.hintUsedThisRound && (kind === "independent" || kind === "corrected")) effectiveKind = "hinted";
    if (effectiveKind === "hinted") this.hintUsedThisRound = true;
    const ev = makeEvidence(this.evidence.length + 1, this.mission.objectiveId, effectiveKind, options.tags);
    this.evidence.push(ev);
    this.errors += options.errors ?? (effectiveKind === "corrected" ? 1 : 0);
    this.hintUsedThisRound = false;
    this.hintClicksThisRound = 0;
    this.hintLevel = 1;
    this.hintBox.classList.add("hidden");
    this.renderRounds();
  }

  private showHint(): void {
    if (this.finished || !this.game || this.disposed) return;
    this.hintsUsed += 1;
    this.hintUsedThisRound = true;
    this.hintClicksThisRound += 1;
    if (this.hintClicksThisRound > 1) {
      this.hintLevel = Math.min(3, this.hintLevel + 1) as HintLevel;
    }
    const prompt =
      this.game.requestHint?.(this.hintLevel) ??
      "先看看题目里已经告诉你的线索，再试一次。你可以的。";
    const labels: Record<HintLevel, string> = { 1: "指向", 2: "规则", 3: "示范" };
    this.hintBox.innerHTML = `<span class="hint-kicker">提示 ${this.hintLevel}/3 · ${labels[this.hintLevel]}</span><span>${escapeHtml(prompt)}</span>`;
    this.hintBox.classList.remove("hidden");
    this.audio.sfx("tap");
  }

  feedback(message: string, tone: "good" | "bad" | "info" = "info"): void {
    window.clearTimeout(this.feedbackTimer);
    this.feedbackEl.textContent = message;
    this.feedbackEl.classList.remove("good", "bad", "info");
    this.feedbackEl.classList.add("show", tone);
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackEl.classList.remove("show");
    }, 2200);
  }

  private finish(): void {
    if (this.finished || this.disposed) return;
    if (this.evidence.length === 0) {
      this.feedback("先完成一轮操作，再结束本关哦。", "info");
      return;
    }
    this.finished = true;
    this.hintBtn.disabled = true;
    this.exitBtn.disabled = true;
    this.hintBox.classList.add("hidden");
    this.audio.sfx("win");
    const result: GameHostResult = {
      template: this.template,
      mission: this.mission,
      evidence: this.evidence.map((e) => ({ ...e })),
      hintsUsed: this.hintsUsed,
      errors: this.errors,
      startedAt: this.startedAt,
      finishedAt: new Date(),
    };
    this.callbacks.onFinish(result);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.feedbackTimer);
    this.exitBtn.removeEventListener("click", this.onExitClick);
    this.hintBtn.removeEventListener("click", this.onHintClick);
    try {
      this.game?.dispose();
    } catch {
      /* keep tearing down */
    }
    for (const fn of this.cleanups.splice(0).reverse()) {
      try {
        fn();
      } catch {
        /* noop */
      }
    }
    this.game = null;
    this.root.innerHTML = "";
    this.hintBox.classList.add("hidden");
    this.feedbackEl.classList.remove("show");
    this.layer.classList.add("hidden");
    this.audio.stopSpeech();
    this.stage.renderer.domElement.style.cursor = "";
  }
}
