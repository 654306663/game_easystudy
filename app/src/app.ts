import { AppDB } from "./core/db";
import { AudioService } from "./core/audio";
import {
  APP_VERSION,
  AVATARS,
  BAND_DESCRIPTIONS,
  BAND_LABELS,
  DIFFICULTY_LABELS,
  MAX_PROFILES,
  OBJECTIVES,
  SUBJECTS,
  SUBJECT_ORDER,
  TEMPLATES,
  TEMPLATES_BY_ID,
  TEMPLATES_BY_SUBJECT,
  ZONE_META,
  avatarById,
  avatarFaceUrl,
  avatarPortraitUrl,
  normalizeAvatarId,
  type AvatarDef,
} from "./core/content";
import { applyEvidenceToProgress, buildAttempt, evidenceSummary, isReviewDue } from "./core/learning";
import { Stage } from "./core/stage";
import type {
  AttemptRecord,
  BackupFile,
  Band,
  EvidenceKind,
  EvidenceRecord,
  MasteryLevel,
  MissionDef,
  MissionProgressRecord,
  Profile,
  ProfileSettings,
  ProgressRecord,
  SubjectId,
  TemplateDef,
  WorldState,
  ZoneId,
} from "./core/types";
import { $, $$, downloadText, escapeHtml, formatDate, formatDateTime, formatMinutes, isAppleMobile, isCoarsePointer, isStandalonePWA, sleep } from "./core/util";
import { GAME_MODULES, getMissions } from "./games";
import type { GameModule } from "./games/kit";
import { GameHost, type GameHostResult } from "./games/host";
import { brandMark, icon } from "./ui/icons";
import { preloadCharacterAssets } from "./world/characterModel";
import { WorldEngine, type NpcTalkInfo, type WorldNearby } from "./world/world";

type ModalType = "map" | "mission" | "parentGate" | "parent" | "result" | "exit" | "saveError" | "character" | "npc";

interface ModalInfo {
  type: ModalType;
  templateId?: string;
  missionId?: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface SaveDraft {
  profileId: string;
  attempt: AttemptRecord;
  progressAfter: ProgressRecord;
  missionProgress: MissionProgressRecord;
  world: WorldState;
  objectiveId: string;
  beforeLevel: MasteryLevel;
  beforeMastery: number;
  unlockedNext: MissionDef | null;
  template: TemplateDef;
  mission: MissionDef;
  result: GameHostResult;
  firstCompletion: boolean;
}

const PARENT_GATE_ANSWER = 56;
const FALLBACK_NAME = "小探索者";

export class App {
  private db!: AppDB;
  private stage: Stage | null = null;
  private world!: WorldEngine;
  private audio = new AudioService();
  private host: GameHost | null = null;
  private profile: Profile | null = null;
  private worldState: WorldState | null = null;
  private progressList: ProgressRecord[] = [];
  private missionProgressList: MissionProgressRecord[] = [];
  private attempts: AttemptRecord[] = [];
  private mode: "boot" | "onboarding" | "world" | "game" | "error" = "boot";
  private onboardingMode: "first" | "add" = "first";
  private modal: ModalInfo | null = null;
  private modalCloseCb: (() => void) | null = null;
  private modalReturnFocus: HTMLElement | null = null;
  private currentNearby: WorldNearby | null = null;
  private transitioning = false;
  private gameTemplate: TemplateDef | null = null;
  private gameMission: MissionDef | null = null;
  private saveTimer = 0;
  private saveInFlight = false;
  private saveQueued = false;
  private ribbonTimer = 0;
  private ribbonFadeTimer = 0;
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private bootDone = false;
  private lastTs = 0;
  private elapsed = 0;
  private raf = 0;
  private gameScrollRaf = 0;

  async boot(): Promise<void> {
    this.fillIcons(document);
    const bootLogo = document.getElementById("boot-logo");
    if (bootLogo) bootLogo.innerHTML = brandMark(84);
    this.bindStaticUI();
    try {
      this.setBootStatus("正在打开你的本地档案…");
      this.db = await AppDB.open();
      this.setBootStatus("正在种下星芽树…");
      this.stage = new Stage($("#scene-canvas") as HTMLCanvasElement);
      this.world = new WorldEngine(this.stage, {
        onNearby: (info) => this.handleNearby(info),
        onEnterSubject: (subject) => void this.enterSubjectByWorld(subject),
        onEnterStation: (templateId) => this.openStationBoard(templateId),
        onReturnHub: () => void this.returnHubByWorld(),
        onStateDirty: () => this.scheduleWorldSave(),
        onTalkNpc: (npc) => this.openNpcDialogue(npc),
      });
      this.setBootStatus("正在铺好通往学科的小路…");
      this.setBootStatus("正在请出小岛上的伙伴…");
      await preloadCharacterAssets();
      const profiles = await this.db.listProfiles();
      let active: Profile | undefined;
      if (profiles.length) active = await this.db.getActiveProfile();
      this.startLoop();
      if (active) {
        await this.activateProfile(active, { restore: true, fromBoot: true });
      } else {
        this.world.setProfile(null);
        this.world.enterHub();
        this.world.setInputEnabled(false);
        this.openOnboarding("first");
      }
      this.finishBoot();
    } catch (err) {
      console.error(err);
      this.showBootError(err);
    }
  }

  // -------------------------------------------------------------------------
  // Boot / loop / static UI
  // -------------------------------------------------------------------------

  private fillIcons(root: ParentNode): void {
    $$("[data-icon]", root).forEach((el) => {
      const name = el.getAttribute("data-icon") || "";
      el.innerHTML = icon(name, 18);
    });
  }

  private setBootStatus(text: string): void {
    const el = document.getElementById("boot-status");
    if (el) el.textContent = text;
  }

  private finishBoot(): void {
    this.bootDone = true;
    const boot = document.getElementById("boot-screen");
    if (boot) {
      boot.classList.add("is-leaving");
      window.setTimeout(() => boot.classList.add("hidden"), 420);
    }
  }

  private showBootError(err: unknown): void {
    this.mode = "error";
    const app = $("#app");
    app.dataset.mode = "error";
    const msg = err instanceof Error ? err.message : String(err);
    const is3d = /webgl|context|three/i.test(msg);
    this.setBootStatus(
      is3d
        ? "3D 画面启动失败。请使用支持 WebGL2 的现代浏览器（Chrome、Edge、Safari 或 Firefox），并确认已开启硬件加速。"
        : msg || "启动时遇到了一点问题，请重新加载后再试。",
    );
    const loader = document.querySelector(".boot-loader");
    loader?.classList.add("hidden");
    $("#boot-retry").classList.remove("hidden");
    const boot = document.getElementById("boot-screen");
    if (boot) boot.classList.remove("hidden", "is-leaving");
  }

  private bindStaticUI(): void {
    $("#btn-map").addEventListener("click", () => this.openMapModal());
    $("#btn-parent").addEventListener("click", () => this.openParentGate());
    $("#btn-character").addEventListener("click", () => this.openCharacterModal());
    $("#btn-sound").addEventListener("click", () => void this.toggleSound());
    $("#prompt-btn").addEventListener("click", () => this.world?.interact());
    $("#btn-jump").addEventListener("click", (ev) => {
      ev.preventDefault();
      this.world?.jump();
    });
    $("#tutorial-close").addEventListener("click", () => this.dismissTutorial());
    $("#btn-back-hub").addEventListener("click", () => this.world?.goToHub());
    $("#boot-retry").addEventListener("click", () => location.reload());
    $("#game-root").addEventListener("scroll", () => this.scheduleGameScrollHint(), { passive: true });
    $("#game-scroll-hint").addEventListener("click", () => this.scrollGamePanel());
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(() => this.scheduleGameScrollHint()).observe($("#game-root"), {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
    }
    $("#modal-root").addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest("[data-close-modal]")) this.closeModal();
    });
    window.addEventListener("keydown", (ev) => {
      if (ev.key === "Tab" && this.modal) {
        this.trapModalFocus(ev);
        return;
      }
      if (ev.key === "Escape") {
        if (this.onboardingMode === "add" && !$("#onboarding").classList.contains("hidden")) {
          this.cancelOnboarding();
          ev.preventDefault();
        } else if (this.modal) {
          this.closeModal();
          ev.preventDefault();
        } else if (this.mode === "game") {
          this.requestExitGame();
          ev.preventDefault();
        }
      }
    });
    window.addEventListener("resize", () => this.handleResize());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        void this.saveWorldNow();
        this.audio.stopSpeech();
      }
    });
    window.addEventListener("pagehide", () => {
      void this.saveWorldNow();
    });
    window.addEventListener("online", () => this.toast("已恢复网络连接。", "info"));
    window.addEventListener("offline", () => this.toast("已离线：已缓存的内容和本机进度仍然可用。", "info"));
    window.addEventListener("beforeinstallprompt", (ev) => {
      ev.preventDefault();
      this.deferredPrompt = ev as BeforeInstallPromptEvent;
    });
    window.addEventListener("appinstalled", () => {
      this.deferredPrompt = null;
      this.toast("星芽岛已安装到桌面。", "success");
    });
    const canvas = document.getElementById("scene-canvas");
    canvas?.addEventListener("webglcontextlost", (ev) => {
      ev.preventDefault();
      this.toast("3D 画面暂时中断了，学习进度已经保存。请稍等或刷新页面。", "error");
    });
    canvas?.addEventListener("webglcontextrestored", () => {
      location.reload();
    });
  }

  private startLoop(): void {
    this.lastTs = performance.now();
    const frame = (ts: number) => {
      this.raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this.elapsed += dt;
      try {
        if (this.mode === "game" && this.host && this.host.scene && this.host.camera) {
          this.host.update(dt, this.elapsed);
          this.stage?.render(this.host.scene, this.host.camera);
        } else if (this.world && this.world.scene && this.world.camera) {
          this.world.update(dt, this.elapsed);
          this.stage?.render(this.world.scene, this.world.camera);
        }
      } catch (err) {
        console.error("render loop error", err);
      }
    };
    this.raf = requestAnimationFrame(frame);
  }

  private handleResize(): void {
    if (!this.stage || !this.world) return;
    this.stage.resize();
    this.world.resize(this.stage.width, this.stage.height);
    this.host?.resize(this.stage.width, this.stage.height);
    this.scheduleGameScrollHint();
  }

  // -------------------------------------------------------------------------
  // Onboarding and profiles
  // -------------------------------------------------------------------------

  private openOnboarding(mode: "first" | "add"): void {
    this.onboardingMode = mode;
    this.world.setInputEnabled(false);
    this.hideTutorial();
    const root = $("#onboarding");
    root.innerHTML = this.onboardingHTML(mode);
    this.fillIcons(root);
    root.classList.remove("hidden");
    $("#world-ui").classList.add("hidden");
    $("#game-ui").classList.add("hidden");
    this.app().dataset.mode = "onboarding";
    if (this.onboardingMode === "first") this.mode = "onboarding";
    this.bindOnboarding(root);
    window.setTimeout(() => root.querySelector<HTMLInputElement>("#profile-name")?.focus({ preventScroll: true }), 220);
  }

  private onboardingHTML(mode: "first" | "add"): string {
    const avatars = AVATARS.map(
      (a, i) =>
        `<label class="avatar-option" title="${escapeHtml(a.tagline)}"><input type="radio" name="avatar" value="${a.id}" ${i === 0 ? "checked" : ""}><span class="avatar-option-inner" style="--avatar-color:${a.color};--avatar-soft:${a.soft}"><span class="avatar-portrait"><img src="${avatarPortraitUrl(a)}" alt="" loading="eager" decoding="async"></span><span class="avatar-option-name">${escapeHtml(a.label)}</span></span></label>`,
    ).join("");
    const bands = (Object.keys(BAND_LABELS) as Band[])
      .map(
        (band, i) =>
          `<label class="band-option"><input type="radio" name="band" value="${band}" ${band === "3-4" && mode === "first" ? "checked" : ""} ${mode === "add" && i === 1 ? "checked" : ""}><span class="band-option-inner"><strong>${BAND_LABELS[band]}</strong><span>${BAND_DESCRIPTIONS[band]}</span></span></label>`,
      )
      .join("");
    return `
      <div class="onboarding-shell">
        <div class="onboarding-hero">
          <div class="hero-brand"><span class="hero-logo">${brandMark(42)}</span><span>星芽岛<small>XINGYA ISLAND</small></span></div>
          <p class="eyebrow light">给 6–12 岁孩子的 3D 探索学园</p>
          <h1>在可探索的<br><em>3D 小岛</em>里，<br>把知识做出来。</h1>
          <p class="hero-lead">操控探索者走进字林书院、齿轮工坊、回声码头和万象实验室，在 3D 小游戏里学语文、数学、英语和科学。</p>
          <ul class="hero-points">
            <li><span>${icon("compass", 18)}</span><div><strong>走进场景，亲手去学</strong><small>12 个 3D 玩法 · 36 个关卡 · 1–6 年级三个学段</small></div></li>
            <li><span>${icon("book", 18)}</span><div><strong>每一步都有学习记录</strong><small>掌握度、复习计划与成长手册，只保存在这台设备</small></div></li>
            <li><span>${icon("sparkle", 18)}</span><div><strong>没有视频，也没有广告</strong><small>用观察、搭建、实验和思考来玩，不用被动看课</small></div></li>
          </ul>
          <div class="hero-signature">${isCoarsePointer() ? "平板与手机横屏体验更佳" : "支持 PC 浏览器、Android 与 iOS 浏览器"} · 可安装到桌面离线使用</div>
        </div>
        <form id="onboard-form" class="onboarding-card" novalidate>
          <div class="card-kicker">${mode === "first" ? "第一次来到小岛" : "新建探索者档案"}</div>
          <h2>${mode === "first" ? "创建你的探索者" : "换一位小岛民出发"}</h2>
          <p class="card-lead">不用注册、不用手机号。给你在小岛上的角色起个名字吧。</p>
          <label class="field-label" for="profile-name">怎么称呼你？</label>
          <input id="profile-name" name="name" class="text-input" type="text" maxlength="12" autocomplete="off" placeholder="可以留空，叫“${FALLBACK_NAME}”">
          <div class="field-label">选择你的探索者形象</div>
          <div class="avatar-grid">${avatars}</div>
          <p class="avatar-note">每位探索者都有独立的 3D 模型；进岛后点右上角“换角色”可以随时切换。</p>
          <div class="field-label">你现在读几年级？</div>
          <div class="band-grid">${bands}</div>
          <label class="consent-line"><input type="checkbox" id="onboard-consent"><span>我知道：学习进度只保存在这台设备的浏览器里，清除站点数据或更换设备后不会自动恢复，家长可以在“成长手册”里导出备份。</span></label>
          <p id="onboard-error" class="form-error hidden" role="alert"></p>
          <button type="submit" class="btn primary xl full">开始探索 ${icon("arrow", 18)}</button>
          ${mode === "add" ? `<button type="button" id="onboard-cancel" class="btn ghost full">先不创建，继续当前档案</button>` : ""}
          <p class="form-note">本地档案 · 无广告 · 无内购 · 无视频 · 进度可导出</p>
        </form>
      </div>`;
  }

  private bindOnboarding(root: HTMLElement): void {
    const form = root.querySelector<HTMLFormElement>("#onboard-form");
    form?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const nameInput = root.querySelector<HTMLInputElement>("#profile-name");
      const consent = root.querySelector<HTMLInputElement>("#onboard-consent");
      const error = root.querySelector<HTMLElement>("#onboard-error");
      if (!consent?.checked) {
        if (error) {
          error.textContent = "请先勾选上面的说明，让我们知道进度保存在本机。";
          error.classList.remove("hidden");
        }
        this.audio.sfx("retry");
        return;
      }
      const avatar = normalizeAvatarId(root.querySelector<HTMLInputElement>('input[name="avatar"]:checked')?.value ?? "fox");
      const band = (root.querySelector<HTMLInputElement>('input[name="band"]:checked')?.value ?? "3-4") as Band;
      const name = (nameInput?.value ?? "").trim().slice(0, 12) || FALLBACK_NAME;
      void this.createProfile({ name, avatar, band, mode: this.onboardingMode });
    });
    root.querySelector<HTMLButtonElement>("#onboard-cancel")?.addEventListener("click", () => this.cancelOnboarding());
    // keyboard-friendly radio cards already use real inputs.
  }

  private async createProfile(input: { name: string; avatar: Profile["avatar"]; band: Band; mode: "first" | "add" }): Promise<void> {
    const now = new Date().toISOString();
    const profile: Profile = {
      id: crypto.randomUUID(),
      name: input.name,
      avatar: input.avatar,
      band: input.band,
      createdAt: now,
      lastActiveAt: now,
      settings: { sound: true, voice: true, reduceMotion: false, textScale: 100 },
    };
    try {
      const existing = await this.db.listProfiles();
      if (existing.length >= MAX_PROFILES) {
        this.toast(`最多可以保存 ${MAX_PROFILES} 个本地档案。`, "error");
        return;
      }
      await this.db.putProfile(profile);
      await this.db.setActiveProfile(profile.id);
      $("#onboarding").classList.add("hidden");
      $("#onboarding").innerHTML = "";
      await this.activateProfile(profile, { fresh: true, fromBoot: false });
      this.audio.sfx("win");
    } catch (err) {
      console.error(err);
      const error = document.getElementById("onboard-error");
      if (error) {
        error.textContent = "档案创建失败，请检查浏览器是否允许保存本地数据后再试。";
        error.classList.remove("hidden");
      }
    }
  }

  private cancelOnboarding(): void {
    if (this.onboardingMode !== "add" || !this.profile) return;
    $("#onboarding").classList.add("hidden");
    $("#onboarding").innerHTML = "";
    this.mode = "world";
    $("#world-ui").classList.remove("hidden");
    this.app().dataset.mode = "world";
    this.world.setInputEnabled(true);
    this.updateWorldHUD();
    this.updatePrompt();
  }

  private async activateProfile(profile: Profile, opts: { restore?: boolean; fresh?: boolean; fromBoot?: boolean } = {}): Promise<void> {
    window.clearTimeout(this.saveTimer);
    this.profile = profile;
    this.audio.setSettings(profile.settings);
    this.applyVisualSettings();
    this.world.setProfile(profile);
    this.progressList = await this.db.getProgressList(profile.id);
    this.missionProgressList = await this.db.getMissionProgressList(profile.id);
    this.attempts = await this.db.getAttempts(profile.id, 100);
    let savedWorld = await this.db.getWorld(profile.id);
    if (!savedWorld) {
      savedWorld = this.createDefaultWorld(profile.id);
      await this.db.putWorld(savedWorld);
    }
    this.worldState = savedWorld;
    if (opts.fresh) {
      this.world.enterHub();
    } else if (opts.restore !== false) {
      this.world.restore(savedWorld.sceneId, savedWorld.position, savedWorld.facing);
    } else {
      this.world.enterHub();
    }
    this.worldState = this.snapshotWorldState(profile.id);
    if (!this.worldState.visitedZones.includes(this.world.currentZone)) {
      this.worldState.visitedZones.push(this.world.currentZone);
    }
    await this.db.setActiveProfile(profile.id);
    profile.lastActiveAt = new Date().toISOString();
    await this.db.putProfile(profile);
    this.mode = "world";
    this.host?.dispose();
    this.host = null;
    $("#game-ui").classList.add("hidden");
    $("#onboarding").classList.add("hidden");
    $("#modal-root").classList.add("hidden");
    this.modal = null;
    this.modalCloseCb = null;
    $("#world-ui").classList.remove("hidden");
    this.app().dataset.mode = "world";
    this.updateWorldHUD();
    this.updatePrompt();
    this.world.setInputEnabled(true);
    this.setSavePill("进度保存在本机");
    if (this.world.currentZone !== "hub") this.showZoneRibbon(this.world.currentZone);
    this.handleResize();
  }

  private createDefaultWorld(profileId: string): WorldState {
    return {
      profileId,
      sceneId: "hub",
      position: { x: 0, z: 8.2 },
      facing: Math.PI,
      lastStationId: null,
      visitedZones: ["hub"],
      badges: [],
      tutorialSeen: false,
      updatedAt: new Date().toISOString(),
    };
  }

  private async switchProfile(id: string): Promise<void> {
    if (!this.profile || id === this.profile.id) return;
    await this.saveWorldNow();
    const target = await this.db.getProfile(id);
    if (!target) {
      this.toast("没有找到这个本地档案。", "error");
      return;
    }
    this.hideModalSilent();
    await this.db.setActiveProfile(id);
    await this.activateProfile(target, { restore: true });
    this.toast(`已切换到 ${target.name} 的档案。`, "success");
  }

  private async deleteCurrentProfile(): Promise<void> {
    if (!this.profile) return;
    const name = this.profile.name;
    if (!window.confirm(`确定删除“${name}”的本地档案吗？\n\n其中的学习进度、徽章与位置记录都会被清除，且无法恢复。建议先导出备份。`)) return;
    const id = this.profile.id;
    await this.db.deleteProfile(id);
    const remaining = await this.db.listProfiles();
    if (remaining.length) {
      const next = remaining[remaining.length - 1];
      await this.db.setActiveProfile(next.id);
      this.hideModalSilent();
      await this.activateProfile(next, { restore: true });
      this.toast(`已删除档案“${name}”，现在使用“${next.name}”。`, "info");
    } else {
      this.hideModalSilent();
      this.profile = null;
      this.worldState = null;
      this.progressList = [];
      this.missionProgressList = [];
      this.attempts = [];
      this.world.setProfile(null);
      this.world.enterHub();
      this.world.setInputEnabled(false);
      $("#world-ui").classList.add("hidden");
      this.openOnboarding("first");
    }
  }

  // -------------------------------------------------------------------------
  // World HUD, tutorial, prompt and saving
  // -------------------------------------------------------------------------

  private app(): HTMLElement {
    return $("#app");
  }

  private updateWorldHUD(): void {
    const profile = this.profile;
    if (!profile) return;
    const avatar = avatarById(profile.avatar);
    const avatarEl = $("#hud-avatar");
    avatarEl.innerHTML = `<img class="avatar-img" src="${avatarFaceUrl(avatar)}" alt="">`;
    avatarEl.style.background = `linear-gradient(145deg, ${avatar.soft}, ${avatar.color}66)`;
    avatarEl.title = avatar.label;
    $("#profile-chip").setAttribute("data-character", avatar.id);
    $("#hud-name").textContent = profile.name;
    $("#hud-band").textContent = `${BAND_LABELS[profile.band]} · 本地档案`;
    const zone = this.world.currentZone;
    const isHub = zone === "hub";
    const meta = isHub ? null : SUBJECTS[zone];
    $("#hud-zone").textContent = isHub ? "星芽广场" : `${meta!.name} · ${ZONE_META[zone as SubjectId].name}`;
    ($("#zone-dot") as HTMLElement).style.background = isHub ? "#F2C66D" : meta!.color;
    $("#btn-back-hub").classList.toggle("hidden", isHub);
    this.updateSoundButton();
    this.updateTutorial();
    this.updatePrompt();
    $("#world-ui").classList.remove("hidden");
    this.app().dataset.mode = this.mode === "game" ? "game" : "world";
  }

  private updateSoundButton(): void {
    if (!this.profile) return;
    const btn = $("#btn-sound");
    const on = this.profile.settings.sound;
    btn.innerHTML = icon(on ? "volume" : "volumeOff", 18);
    btn.setAttribute("aria-label", on ? "关闭声音" : "打开声音");
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("is-off", !on);
  }

  /** Circular face thumbnail for profile lists and the handbook. */
  private avatarFaceMarkup(avatar: AvatarDef, extraClass = ""): string {
    return `<span class="avatar ${extraClass}" style="background:linear-gradient(145deg, ${avatar.soft}, ${avatar.color}66)"><img class="avatar-img" src="${avatarFaceUrl(avatar)}" alt=""></span>`;
  }

  private tutorialCopy(): { title: string; text: string } {
    const touch = isCoarsePointer();
    if (this.world.currentZone === "hub") {
      return {
        title: "欢迎来到星芽岛",
        text: touch
          ? "拖动左下角的摇杆在广场上走动，点地面也能自动走过去。走到发光的学科门进入学习场景；点「跳跃」蹦一下，走近岛上的伙伴聊聊天。右上角“学科地图”也能带你前往。"
          : "用 WASD / 方向键移动，空格跳跃，拖动画面转视角，点击地面自动走过去。走近发光的学科门或岛上的伙伴按 E；右上角“学科地图”也能带你前往。",
      };
    }
    const meta = SUBJECTS[this.world.currentZone];
    const zone = ZONE_META[this.world.currentZone];
    return {
      title: `这里是 ${meta.zoneName}`,
      text: touch
        ? `点一下发光的站点，角色会自己走过去，再点“查看”就能开始玩法；也可以走近站点后点屏幕下方的按钮。路过的伙伴可以聊聊天，点「跳跃」还能蹦一蹦。${zone.description}`
        : `走近发光的站点按 E，或直接点击站点；数字键 1–3 也能自动走向对应站点。空格跳一跳，走近伙伴按 E 聊聊。完成一关会获得学习证据并保存在本机。${zone.description}`,
    };
  }

  private updateTutorial(): void {
    // A zone ribbon occupies the same top-centre slot; keep the tutorial in
    // reserve until the transient ribbon has fully left the screen.
    const ribbonBusy = !$("#zone-ribbon").classList.contains("hidden");
    const show = this.mode === "world" && this.profile && !this.worldState?.tutorialSeen && !this.modal && !ribbonBusy;
    const card = $("#tutorial-card");
    card.classList.toggle("hidden", !show);
    if (show) {
      const copy = this.tutorialCopy();
      $("#tutorial-title").textContent = copy.title;
      $("#tutorial-text").textContent = copy.text;
    }
    this.positionToastRoot();
  }

  /**
   * Toasts normally sit below the HUD. While a tutorial or zone ribbon is open
   * they would cover its title, so drop the toast stack just beneath it for
   * the duration of the hint.
   */
  private positionToastRoot(): void {
    const root = $("#toast-root");
    if (!root) return;
    const tutorial = $("#tutorial-card");
    const ribbon = $("#zone-ribbon");
    const anchor =
      !this.modal && tutorial && !tutorial.classList.contains("hidden")
        ? tutorial
        : !this.modal && ribbon && !ribbon.classList.contains("hidden")
          ? ribbon
          : null;
    const rect = anchor?.getBoundingClientRect();
    if (rect && rect.height > 0) root.style.top = `${Math.round(rect.bottom + 10)}px`;
    else root.style.removeProperty("top");
  }

  private hideTutorial(): void {
    $("#tutorial-card").classList.add("hidden");
  }

  private dismissTutorial(): void {
    $("#tutorial-card").classList.add("hidden");
    if (this.profile && this.worldState) {
      this.worldState.tutorialSeen = true;
      void this.db.putWorld(this.worldState).catch(() => undefined);
      this.audio.sfx("tap");
      this.updateTutorial();
    }
  }

  private handleNearby(info: WorldNearby | null): void {
    this.currentNearby = info;
    this.updatePrompt();
  }

  private updatePrompt(): void {
    const el = $("#world-prompt");
    const show = this.mode === "world" && !this.modal && this.currentNearby && !this.transitioning;
    el.classList.toggle("hidden", !show);
    if (show && this.currentNearby) {
      $("#prompt-action").textContent = this.currentNearby.action;
      $("#prompt-title").textContent = this.currentNearby.title;
      const hasTouch = isCoarsePointer();
      $("#prompt-key").classList.toggle("hidden", hasTouch);
    }
  }

  private showZoneRibbon(zone: SubjectId): void {
    window.clearTimeout(this.ribbonTimer);
    window.clearTimeout(this.ribbonFadeTimer);
    const meta = SUBJECTS[zone];
    const z = ZONE_META[zone];
    const el = $("#zone-ribbon");
    $("#zone-ribbon-eyebrow").textContent = `正在探索 · ${meta.name}`;
    $("#zone-ribbon-title").textContent = z.name;
    $("#zone-ribbon-text").textContent = z.description;
    el.style.setProperty("--ribbon-color", meta.color);
    el.classList.remove("hidden");
    el.classList.add("show");
    this.updateTutorial();
    this.ribbonTimer = window.setTimeout(() => {
      el.classList.remove("show");
      this.ribbonFadeTimer = window.setTimeout(() => {
        el.classList.add("hidden");
        this.updateTutorial();
      }, 400);
    }, 3200);
  }

  private hideZoneRibbon(): void {
    window.clearTimeout(this.ribbonTimer);
    window.clearTimeout(this.ribbonFadeTimer);
    $("#zone-ribbon").classList.add("hidden");
    $("#zone-ribbon").classList.remove("show");
    this.updateTutorial();
  }

  private setSavePill(text: string): void {
    const el = $("#save-text");
    if (el) el.textContent = text;
    const pill = $("#save-pill");
    pill?.classList.toggle("saving", /中/.test(text));
  }

  private snapshotWorldState(profileId: string): WorldState {
    const snap = this.world.getSnapshot();
    const base = this.worldState ?? this.createDefaultWorld(profileId);
    const visited = Array.from(new Set([...(base.visitedZones ?? []), snap.sceneId]));
    return {
      ...base,
      profileId,
      sceneId: snap.sceneId,
      position: snap.position,
      facing: snap.facing,
      visitedZones: visited,
      updatedAt: new Date().toISOString(),
    };
  }

  private scheduleWorldSave(delay = 650): void {
    if (!this.profile || this.mode !== "world") return;
    window.clearTimeout(this.saveTimer);
    this.setSavePill("保存中…");
    this.saveTimer = window.setTimeout(() => {
      void this.saveWorldNow();
    }, delay);
  }

  private async saveWorldNow(): Promise<void> {
    if (!this.profile || this.mode === "boot" || this.mode === "onboarding" || !this.world?.scene) return;
    if (this.saveInFlight) {
      this.saveQueued = true;
      return;
    }
    if (!this.profile) return;
    this.saveInFlight = true;
    const ws = this.snapshotWorldState(this.profile.id);
    this.worldState = ws;
    try {
      await this.db.putWorld(ws);
      this.setSavePill("已保存到本机");
    } catch (err) {
      console.error("save world failed", err);
      this.setSavePill("保存失败");
      this.toast("进度保存失败，请检查浏览器存储空间。", "error");
    } finally {
      this.saveInFlight = false;
      if (this.saveQueued) {
        this.saveQueued = false;
        this.scheduleWorldSave(150);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Scene transitions
  // -------------------------------------------------------------------------

  private async withFade(action: () => void | Promise<void>): Promise<void> {
    if (this.transitioning) return;
    this.transitioning = true;
    this.world.setInputEnabled(false);
    this.updatePrompt();
    const fade = $("#fade");
    fade.classList.add("show");
    this.audio.sfx("whoosh");
    await sleep(270);
    try {
      await action();
    } catch (err) {
      console.error("transition failed", err);
      this.toast("切换场景时遇到了一点问题，请再试一次。", "error");
    }
    await sleep(100);
    fade.classList.remove("show");
    await sleep(330);
    this.transitioning = false;
    if (this.mode === "world" && !this.modal) {
      this.world.setInputEnabled(true);
      this.updatePrompt();
    }
  }

  private async enterSubjectByWorld(subject: SubjectId): Promise<void> {
    if (!this.profile || this.transitioning) return;
    await this.withFade(() => {
      this.world.enterZone(subject);
      this.worldState = this.snapshotWorldState(this.profile!.id);
      this.updateWorldHUD();
      this.showZoneRibbon(subject);
      this.scheduleWorldSave(80);
    });
  }

  private async returnHubByWorld(): Promise<void> {
    if (!this.profile || this.transitioning) return;
    await this.withFade(() => {
      this.world.enterHub();
      this.worldState = this.snapshotWorldState(this.profile!.id);
      this.hideZoneRibbon();
      this.updateWorldHUD();
      this.scheduleWorldSave(80);
    });
  }

  private async mapGoSubject(subject: SubjectId): Promise<void> {
    this.hideModalSilent();
    if (!this.profile || this.transitioning) return;
    const zone = this.world.currentZone;
    if (zone === subject) {
      this.world.setInputEnabled(true);
      this.updatePrompt();
      return;
    }
    if (zone === "hub") {
      this.world.setInputEnabled(true);
      this.world.goToSubject(subject);
      return;
    }
    await this.withFade(() => {
      this.world.enterHub();
      this.worldState = this.snapshotWorldState(this.profile!.id);
      this.hideZoneRibbon();
      this.updateWorldHUD();
      this.scheduleWorldSave(80);
    });
    this.world.goToSubject(subject);
  }

  private mapGoStation(templateId: string): void {
    this.hideModalSilent();
    this.world.setInputEnabled(true);
    this.updatePrompt();
    this.world.goToStation(templateId);
  }

  // -------------------------------------------------------------------------
  // Modals
  // -------------------------------------------------------------------------

  private openModal(html: string, info: ModalInfo, opts: { className?: string; onClose?: () => void } = {}): HTMLElement {
    const root = $("#modal-root");
    if (!this.modal) {
      const active = document.activeElement;
      this.modalReturnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    }
    this.modal = info;
    this.modalCloseCb = opts.onClose ?? null;
    root.className = `modal-root ${opts.className ?? ""}`;
    root.innerHTML = html;
    this.wrapModalScroll(root);
    root.classList.remove("hidden");
    this.setModalBackgroundInert(true);
    this.fillIcons(root);
    if (this.mode === "world") {
      this.world.setInputEnabled(false);
      this.updatePrompt();
    }
    window.requestAnimationFrame(() => {
      const target = root.querySelector<HTMLElement>("[data-autofocus]") ?? this.modalFocusables()[0];
      target?.focus({ preventScroll: true });
    });
    return root;
  }

  /**
   * Keep the close button and glow pinned while only the dialog body scrolls.
   * Without this, long modals (handbook, map, mission board) let the close button
   * scroll out of sight on phones. Every modal is wrapped centrally here.
   */
  private wrapModalScroll(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>(".modal-card").forEach((card) => {
      const pinned = card.querySelector<HTMLElement>(":scope > .modal-close");
      const glow = card.querySelector<HTMLElement>(":scope > .result-glow");
      if (card.querySelector(":scope > .modal-scroll")) return;
      // On the result card the primary actions must stay visible on short
      // landscape screens; promote them to a fixed footer below the scroller.
      const isResult = card.classList.contains("result-modal");
      const scroller = document.createElement("div");
      scroller.className = "modal-scroll";
      const footer = isResult ? document.createElement("div") : null;
      if (footer) footer.className = "modal-footer";
      for (const node of Array.from(card.childNodes)) {
        if (node === pinned || node === glow) continue;
        if (footer && node instanceof HTMLElement && node.matches(".result-actions, .result-saved")) {
          footer.appendChild(node);
          continue;
        }
        scroller.appendChild(node);
      }
      card.appendChild(scroller);
      if (footer && footer.childNodes.length) card.appendChild(footer);
    });
  }

  private hideModalSilent(): void {
    const root = $("#modal-root");
    const wasOpen = Boolean(this.modal) || !root.classList.contains("hidden");
    root.classList.add("hidden");
    root.innerHTML = "";
    this.modal = null;
    this.modalCloseCb = null;
    this.setModalBackgroundInert(false);
    if (wasOpen) {
      const returnTo = this.modalReturnFocus;
      this.modalReturnFocus = null;
      this.focusAfterModal(returnTo);
    }
  }

  private closeModal(): void {
    if (!this.modal) return;
    const callback = this.modalCloseCb;
    this.modal = null;
    this.modalCloseCb = null;
    const root = $("#modal-root");
    root.classList.add("hidden");
    root.innerHTML = "";
    this.setModalBackgroundInert(false);
    if (this.mode === "world") {
      this.world.setInputEnabled(true);
      this.updatePrompt();
    }
    const returnTo = this.modalReturnFocus;
    this.modalReturnFocus = null;
    callback?.();
    this.focusAfterModal(returnTo);
  }

  /** Make the HUD / game layer inert while a modal is open. */
  private setModalBackgroundInert(on: boolean): void {
    for (const sel of ["#world-ui", "#game-ui"]) {
      const el = document.querySelector<HTMLElement>(sel);
      if (!el) continue;
      el.toggleAttribute("inert", on);
      if (on) el.setAttribute("aria-hidden", "true");
      else el.removeAttribute("aria-hidden");
    }
  }

  private modalFocusables(): HTMLElement[] {
    const root = $("#modal-root");
    return Array.from(
      root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.getClientRects().length > 0 && !el.closest(".hidden") && getComputedStyle(el).visibility !== "hidden");
  }

  /** Keep Tab / Shift+Tab cycling inside the open dialog. */
  private trapModalFocus(ev: KeyboardEvent): void {
    const items = this.modalFocusables();
    if (!items.length) {
      ev.preventDefault();
      return;
    }
    const active = document.activeElement as HTMLElement | null;
    const index = active ? items.indexOf(active) : -1;
    if (ev.shiftKey) {
      if (index <= 0) {
        ev.preventDefault();
        items[items.length - 1]!.focus({ preventScroll: true });
      }
    } else if (index === -1 || index === items.length - 1) {
      ev.preventDefault();
      items[0]!.focus({ preventScroll: true });
    }
  }

  /** Return focus to the trigger, or to a stable control if it disappeared. */
  private focusAfterModal(target: HTMLElement | null): void {
    if (target && target.isConnected && target.getClientRects().length > 0 && !target.closest("[inert]")) {
      target.focus({ preventScroll: true });
      return;
    }
    const fallback = this.mode === "world" ? $("#btn-map") : this.mode === "game" ? $("#game-exit") : null;
    if (fallback && fallback.getClientRects().length > 0) fallback.focus({ preventScroll: true });
  }

  private modalBackdrop(): string {
    return `<div class="modal-backdrop" data-close-modal></div>`;
  }

  private closeButton(label = "关闭"): string {
    return `<button class="modal-close" type="button" aria-label="${label}" data-close-modal>${icon("close", 20)}</button>`;
  }

  // -------------------------------------------------------------------------
  // Character switcher
  // -------------------------------------------------------------------------

  private openCharacterModal(): void {
    if (!this.profile || this.mode !== "world") return;
    const current = avatarById(this.profile.avatar);
    const cards = AVATARS.map((a) => {
      const active = a.id === current.id;
      return `<button class="character-card${active ? " is-current" : ""}" type="button" data-character="${a.id}"${active ? ' aria-current="true" data-autofocus' : ""} style="--char-color:${a.color};--char-soft:${a.soft}">
        <span class="character-card-art">
          <img src="${avatarPortraitUrl(a)}" alt="" loading="eager" decoding="async">
          <span class="character-card-trait">${escapeHtml(a.trait)}</span>
          ${active ? `<span class="character-card-current">${icon("check", 13)} 当前</span>` : ""}
        </span>
        <span class="character-card-copy">
          <strong>${escapeHtml(a.label)}</strong>
          <small>${escapeHtml(a.tagline)}</small>
        </span>
        <span class="character-card-cta">${active ? "正在使用" : `换上这位 ${icon("arrow", 14)}`}</span>
      </button>`;
    }).join("");
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card character-modal" role="dialog" aria-modal="true" aria-label="切换探索者角色">
        ${this.closeButton()}
        <div class="modal-kicker">${icon("user", 16)} 探索者 · 换角色</div>
        <h2 class="modal-title">今天想和哪位伙伴一起出发？</h2>
        <p class="modal-lead">当前是「${escapeHtml(current.label)}」。选一位新的探索者，会立刻在当前场景出现；选择会保存在本机档案里。</p>
        <div class="character-grid">${cards}</div>
        <p class="character-foot">${icon("info", 14)} 四套角色共享动作、位置、学习进度与关卡解锁；切换角色不会改变任何学习记录。</p>
      </div>`;
    const root = this.openModal(html, { type: "character" }, { className: "modal-character" });
    root.querySelectorAll<HTMLButtonElement>("[data-character]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextId = normalizeAvatarId(btn.dataset.character);
        if (nextId === this.profile?.avatar) this.closeModal();
        else void this.switchCharacter(nextId);
      });
    });
  }

  private async switchCharacter(id: Profile["avatar"]): Promise<void> {
    if (!this.profile) return;
    const current = this.profile;
    if (current.avatar === id) {
      this.closeModal();
      return;
    }
    const next = avatarById(id);
    const updated: Profile = { ...current, avatar: next.id, lastActiveAt: new Date().toISOString() };
    try {
      await this.db.putProfile(updated);
    } catch (err) {
      console.error(err);
      this.toast("角色切换没有保存成功，请再试一次。", "error");
      return;
    }
    this.profile = updated;
    this.world.setProfile(updated);
    this.world.refreshCharacter();
    this.closeModal();
    this.updateWorldHUD();
    this.audio.sfx("pop");
    this.toast(`换上「${next.label}」啦，继续出发吧！`, "success");
  }

  // -------------------------------------------------------------------------
  // Random island villager dialogue
  // -------------------------------------------------------------------------

  private openNpcDialogue(info: NpcTalkInfo): void {
    if (this.mode !== "world" || !info.lines.length) return;
    let index = 0;
    const dots = info.lines.map(() => "<i></i>").join("");
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card npc-modal" role="dialog" aria-modal="true" aria-label="与${escapeHtml(info.name)}对话" style="--npc-accent:${escapeHtml(info.accent)}">
        ${this.closeButton("结束对话")}
        <div class="npc-dialog-head">
          <span class="npc-dialog-badge" aria-hidden="true">${escapeHtml(info.glyph)}</span>
          <div class="npc-dialog-who">
            <div class="modal-kicker">${icon("chat", 16)} 星芽岛伙伴 · ${escapeHtml(info.role)}</div>
            <h2 class="modal-title">${escapeHtml(info.name)}</h2>
          </div>
        </div>
        <div class="npc-dialog-bubble">
          <p id="npc-dialog-line"></p>
        </div>
        <div class="npc-dialog-meta">
          <span id="npc-dialog-step"></span>
          <span class="npc-dialog-dots" id="npc-dialog-dots" aria-hidden="true">${dots}</span>
        </div>
        <div class="npc-dialog-actions">
          <button type="button" class="btn primary" id="npc-dialog-next" data-autofocus></button>
        </div>
        <p class="npc-dialog-note">${icon("info", 14)} 和伙伴聊天不会影响学习进度；随时可以按 Esc 或右上角结束对话。</p>
      </div>`;
    const root = this.openModal(html, { type: "npc" }, { className: "modal-npc" });
    const lineEl = root.querySelector<HTMLElement>("#npc-dialog-line");
    const stepEl = root.querySelector<HTMLElement>("#npc-dialog-step");
    const dotsEl = root.querySelectorAll<HTMLElement>("#npc-dialog-dots i");
    const nextBtn = root.querySelector<HTMLButtonElement>("#npc-dialog-next");
    if (!lineEl || !stepEl || !nextBtn) return;
    const render = (): void => {
      lineEl.textContent = info.lines[index] ?? "";
      stepEl.textContent = `第 ${index + 1} / ${info.lines.length} 句`;
      dotsEl.forEach((dot, i) => dot.classList.toggle("is-active", i === index));
      const last = index === info.lines.length - 1;
      nextBtn.innerHTML = last ? `${icon("check", 18)} 知道啦` : `继续 ${icon("arrow", 18)}`;
      nextBtn.setAttribute("aria-label", last ? "结束对话" : "继续对话");
    };
    nextBtn.addEventListener("click", () => {
      if (index < info.lines.length - 1) {
        index += 1;
        render();
        this.audio.sfx("tap");
      } else {
        this.audio.sfx("tap");
        this.closeModal();
      }
    });
    render();
  }

  // -------------------------------------------------------------------------
  // Station mission board
  // -------------------------------------------------------------------------

  private isCompleted(m: MissionDef, list: MissionProgressRecord[] = this.missionProgressList): boolean {
    return list.some((r) => r.missionId === m.id);
  }

  private isMissionUnlocked(m: MissionDef, list: MissionProgressRecord[] = this.missionProgressList): boolean {
    const missions = getMissions(m.templateId);
    const completedByDifficulty = (d: number) => {
      const target = missions.find((x) => x.difficulty === d);
      return target ? this.isCompleted(target, list) : false;
    };
    if (m.difficulty === 1) return true;
    if (m.difficulty === 2) return completedByDifficulty(1);
    return completedByDifficulty(1) && completedByDifficulty(2);
  }

  private openStationBoard(templateId: string): void {
    const template = TEMPLATES_BY_ID[templateId];
    if (!template || !this.profile) return;
    const missions = getMissions(templateId);
    if (!missions.length) {
      this.toast("这个玩法正在准备中，稍后再来看看吧。", "error");
      return;
    }
    const subject = SUBJECTS[template.subject];
    const objective = OBJECTIVES[template.objectiveId];
    const isOwnBand = template.band === this.profile.band;
    const cards = missions
      .slice()
      .sort((a, b) => a.difficulty - b.difficulty)
      .map((m) => {
        const unlocked = this.isMissionUnlocked(m);
        const done = this.isCompleted(m);
        const record = this.missionProgressList.find((r) => r.missionId === m.id);
        const stars = done
          ? `<span class="mission-stars">${[0, 1, 2].map(() => icon("star", 17)).join("")}</span>`
          : "";
        return `
          <article class="mission-card ${unlocked ? "" : "is-locked"} ${done ? "is-done" : ""}">
            <div class="mission-diff">${DIFFICULTY_LABELS[m.difficulty]}</div>
            <div class="mission-main">
              <div class="mission-head"><h3>${escapeHtml(m.title)}</h3>${stars}</div>
              <p>${escapeHtml(m.summary)}</p>
              <div class="mission-meta">${icon("clock", 15)} 约 ${m.estimatedMinutes} 分钟 · ${m.rounds} 轮${record ? ` · 已完成 ${record.attemptsCount} 次` : ""}</div>
            </div>
            <button class="btn ${unlocked ? "primary" : "locked"} mission-action" type="button"
              ${unlocked ? `data-start-mission="${m.id}"` : "disabled"}
              aria-label="${unlocked ? (done ? "再玩一次" : "开始") + m.title : m.title + "尚未解锁"}">
              ${unlocked ? (done ? "再玩一次" : "开始") + icon("arrow", 16) : icon("lock", 16) + "未解锁"}
            </button>
          </article>`;
      })
      .join("");
    const doneCount = missions.filter((m) => this.isCompleted(m)).length;
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card mission-board" role="dialog" aria-modal="true" aria-label="${escapeHtml(template.title)}关卡选择"
        style="--accent:${subject.color};--accent-deep:${subject.colorDeep};--accent-soft:${subject.colorSoft};">
        ${this.closeButton()}
        <div class="mission-intro">
          <div class="mission-badge">${escapeHtml(template.icon)}</div>
          <div>
            <div class="eyebrow" style="color:${subject.colorDeep}">${subject.name} · ${ZONE_META[template.zone].name} · ${escapeHtml(template.place)}</div>
            <h2 class="modal-title">${escapeHtml(template.title)}</h2>
            <p class="modal-lead">${escapeHtml(template.description)}</p>
            <div class="chip-row">
              <span class="chip" style="background:${subject.colorSoft};color:${subject.colorDeep}">${BAND_LABELS[template.band]}</span>
              <span class="chip">${isOwnBand ? "本学段推荐" : "跨学段探索"}</span>
              <span class="chip">已完成 ${doneCount} / ${missions.length} 关</span>
            </div>
          </div>
        </div>
        <div class="objective-box">
          <div class="objective-label">${icon("sparkle", 16)} 本关学什么</div>
          <strong>${escapeHtml(objective.title)}</strong>
          <p>${escapeHtml(objective.statement)}</p>
        </div>
        <div class="mission-list">${cards}</div>
        <div class="board-note">${icon("info", 16)} 完成基础关解锁进阶关，完成前两关解锁挑战关。用提示不会扣奖励；每关都有 3D 动手操作，移动端也能用按钮完成。</div>
      </div>`;
    const root = this.openModal(html, { type: "mission", templateId }, { className: "modal-mission" });
    root.querySelectorAll<HTMLButtonElement>("[data-start-mission]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const missionId = btn.dataset.startMission;
        const mission = missions.find((m) => m.id === missionId);
        if (!mission) return;
        this.hideModalSilent();
        this.startMission(template, mission);
      });
    });
  }

  // -------------------------------------------------------------------------
  // Map
  // -------------------------------------------------------------------------

  private openMapModal(): void {
    if (!this.profile || this.mode !== "world") return;
    const zone = this.world.currentZone;
    const cards = SUBJECT_ORDER.map((subjectId) => {
      const subject = SUBJECTS[subjectId];
      const tpls = TEMPLATES_BY_SUBJECT[subjectId];
      const objectiveCount = tpls.filter((t) => this.missionProgressList.some((r) => r.templateId === t.id)).length;
      const missionCount = tpls.reduce((sum, t) => sum + getMissions(t.id).filter((m) => this.isCompleted(m)).length, 0);
      const isHere = zone === subjectId;
      const rows = tpls
        .map((t) => {
          const count = getMissions(t.id).filter((m) => this.isCompleted(m)).length;
          const here = isHere
            ? `<button class="mini-action" type="button" data-go-station="${t.id}">走向站点 ${icon("arrow", 14)}</button>`
            : "";
          return `<div class="map-game-row"><span class="map-game-icon" style="background:${subject.colorSoft};color:${subject.colorDeep}">${escapeHtml(t.icon)}</span><div><strong>${escapeHtml(t.title)}</strong><small>${BAND_LABELS[t.band]} · 已完成 ${count} / 3 关</small></div>${here}</div>`;
        })
        .join("");
      const action =
        zone === subjectId
          ? `<div class="map-here">${icon("flag", 15)} 你正在这里 · 选择站点，角色会自动走过去</div>`
          : `<button class="btn small primary map-go" type="button" data-go-subject="${subjectId}">${zone === "hub" ? "走进" + subject.zoneName : "先回广场，再去" + subject.zoneName} ${icon("arrow", 15)}</button>`;
      return `
        <article class="map-subject-card ${isHere ? "is-here" : ""}" style="--accent:${subject.color};--accent-deep:${subject.colorDeep};--accent-soft:${subject.colorSoft};">
          <div class="map-subject-head">
            <span class="map-subject-badge">${escapeHtml(subject.badge)}</span>
            <div><div class="eyebrow" style="color:${subject.colorDeep}">${subject.name}</div><h3>${ZONE_META[subjectId].name}</h3><p>${subject.tagline}</p></div>
            <span class="map-progress-pill">${missionCount} / 9 关</span>
          </div>
          <div class="map-game-list">${rows}</div>
          <div class="map-card-foot"><span>${objectiveCount} / 3 个玩法已开始</span>${action}</div>
        </article>`;
    }).join("");
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card map-modal" role="dialog" aria-modal="true" aria-label="星芽岛学科地图">
        ${this.closeButton()}
        <div class="modal-kicker">${icon("map", 16)} 星芽岛 · 学科地图</div>
        <h2 class="modal-title">今天想去哪座知识小屋？</h2>
        <p class="modal-lead">${zone === "hub" ? "点一下“走进”，探索者会自己走到发光的学科门再穿过去。也可以直接点场景里的学科门。" : "你正在当前学科场景。可以直接走向任意站点，也可以先回广场再前往其他学科。"}</p>
        <div class="map-grid">${cards}</div>
      </div>`;
    const root = this.openModal(html, { type: "map" }, { className: "modal-map" });
    root.querySelectorAll<HTMLButtonElement>("[data-go-subject]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const subject = btn.dataset.goSubject as SubjectId;
        if (subject) void this.mapGoSubject(subject);
      });
    });
    root.querySelectorAll<HTMLButtonElement>("[data-go-station]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.goStation;
        if (id) this.mapGoStation(id);
      });
    });
  }

  // -------------------------------------------------------------------------
  // Mini-game lifecycle
  // -------------------------------------------------------------------------

  private startMission(template: TemplateDef, mission: MissionDef): void {
    if (!this.profile) return;
    this.hideTutorial();
    this.hideModalSilent();
    this.host?.dispose();
    this.host = null;
    this.currentNearby = null;
    this.updatePrompt();
    const module = GAME_MODULES[template.id];
    if (!module) {
      this.toast("这个玩法模块暂时没有准备好。", "error");
      this.updateWorldHUD();
      return;
    }
    this.mode = "game";
    this.gameTemplate = template;
    this.gameMission = mission;
    this.world.setInputEnabled(false);
    $("#world-ui").classList.add("hidden");
    $("#tutorial-card").classList.add("hidden");
    $("#game-ui").classList.remove("hidden");
    this.app().dataset.mode = "game";
    try {
      this.host = new GameHost(this.stage!, module, template, mission, this.profile, this.audio, {
        onFinish: (result) => void this.handleGameFinish(result),
        onExit: () => this.requestExitGame(),
      });
      this.host.start();
      this.scheduleGameScrollHint();
    } catch (err) {
      console.error("game start failed", err);
      this.toast("这个玩法没有顺利打开，返回小岛再试一次吧。", "error");
      this.leaveGameToWorld();
    }
  }

  /** Coalesce DOM mutations / scroll events into one hint-layout pass. */
  private scheduleGameScrollHint(): void {
    if (this.gameScrollRaf) return;
    this.gameScrollRaf = window.requestAnimationFrame(() => {
      this.gameScrollRaf = 0;
      this.updateGameScrollHint();
    });
  }

  /**
   * Show a tappable "scroll for more" pill over the lower edge of the
   * mini-game panel whenever its content is taller than the visible panel.
   */
  private updateGameScrollHint(): void {
    const root = $("#game-root");
    const hint = $("#game-scroll-hint");
    if (!root || !hint) return;
    const inGame = this.mode === "game" && !$("#game-ui").classList.contains("hidden");
    const canScroll = inGame && root.scrollHeight > root.clientHeight + 6;
    const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 6;
    const show = canScroll && !atEnd;
    hint.classList.toggle("hidden", !show);
    if (!show) return;
    const rect = root.getBoundingClientRect();
    // Park the pill on the panel's lower edge so it never covers the 3D clues
    // floating above the panel.
    hint.style.top = `${Math.max(56, Math.round(rect.bottom - 52))}px`;
  }

  private scrollGamePanel(): void {
    const root = $("#game-root");
    if (!root) return;
    // A direct page jump is easier to follow for young children (and reliable
    // when reduced motion is on): one tap always reveals the next block.
    root.scrollBy({ top: Math.max(88, root.clientHeight * 0.72), behavior: "auto" });
  }

  private requestExitGame(): void {
    if (this.mode !== "game" || !this.host || this.host.isFinished) return;
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card confirm-modal" role="dialog" aria-modal="true" aria-label="确认退出关卡">
        <div class="confirm-icon">${icon("info", 28)}</div>
        <h2 class="modal-title">要先离开这一关吗？</h2>
        <p class="modal-lead">这一关还没有完成，本轮操作不会记入学习记录。已经完成的其他关卡和进度不受影响。</p>
        <div class="confirm-actions">
          <button class="btn primary" type="button" data-continue-game data-autofocus>继续闯关</button>
          <button class="btn ghost" type="button" data-confirm-exit>退出这一关</button>
        </div>
      </div>`;
    const root = this.openModal(html, { type: "exit" }, { className: "modal-confirm" });
    root.querySelector<HTMLButtonElement>("[data-continue-game]")?.addEventListener("click", () => this.closeModal());
    root.querySelector<HTMLButtonElement>("[data-confirm-exit]")?.addEventListener("click", () => {
      this.hideModalSilent();
      this.leaveGameToWorld();
    });
  }

  private leaveGameToWorld(): void {
    this.hideModalSilent();
    if (this.host) {
      this.host.dispose();
      this.host = null;
    }
    this.gameTemplate = null;
    this.gameMission = null;
    this.mode = "world";
    this.app().dataset.mode = "world";
    $("#game-ui").classList.add("hidden");
    $("#game-scroll-hint").classList.add("hidden");
    this.updateWorldHUD();
    this.updatePrompt();
    this.world.setInputEnabled(true);
    this.scheduleWorldSave(300);
  }

  private async handleGameFinish(result: GameHostResult): Promise<void> {
    if (!this.profile || !this.gameTemplate || !this.gameMission) return;
    const profile = this.profile;
    const template = result.template;
    const mission = result.mission;
    const objective = OBJECTIVES[mission.objectiveId] ?? {
      id: mission.objectiveId,
      subject: template.subject,
      band: template.band,
      title: template.title,
      statement: template.summary,
    };
    const before = await this.db.getProgress(profile.id, objective.id);
    const beforeMissionList = await this.db.getMissionProgressList(profile.id);
    const beforeMission = beforeMissionList.find((r) => r.missionId === mission.id);
    const now = new Date();
    const progressAfter = applyEvidenceToProgress(before, {
      profileId: profile.id,
      objective,
      mission,
      evidence: result.evidence,
      now,
    });
    const attempt = buildAttempt(profile.id, mission, template.id, "2026.12.0", result.evidence, {
      hintsUsed: result.hintsUsed,
      errors: result.errors,
      startedAt: result.startedAt,
      completedAt: result.finishedAt,
    });
    const missionProgress: MissionProgressRecord = {
      profileId: profile.id,
      missionId: mission.id,
      templateId: template.id,
      difficulty: mission.difficulty,
      firstCompletedAt: beforeMission?.firstCompletedAt ?? now.toISOString(),
      lastCompletedAt: now.toISOString(),
      completionStars: 3,
      bestResult: {
        independent: Boolean(beforeMission?.bestResult.independent || attempt.result.independent),
        hintsUsed: Math.min(beforeMission?.bestResult.hintsUsed ?? attempt.result.hintsUsed, attempt.result.hintsUsed),
        errors: Math.min(beforeMission?.bestResult.errors ?? attempt.result.errors, attempt.result.errors),
      },
      attemptsCount: (beforeMission?.attemptsCount ?? 0) + 1,
    };
    const worldAfter = this.snapshotWorldState(profile.id);
    worldAfter.lastStationId = template.id;
    const nextMission = getMissions(template.id).find((m) => m.difficulty === mission.difficulty + 1) ?? null;
    const beforeList = beforeMissionList;
    const afterList = [...beforeMissionList.filter((r) => r.missionId !== mission.id), missionProgress];
    const unlockedNext = nextMission && !this.isMissionUnlocked(nextMission, beforeList) && this.isMissionUnlocked(nextMission, afterList) ? nextMission : null;
    const draft: SaveDraft = {
      profileId: profile.id,
      attempt,
      progressAfter,
      missionProgress,
      world: worldAfter,
      objectiveId: objective.id,
      beforeLevel: before?.level ?? "探索中",
      beforeMastery: before?.mastery ?? 0.35,
      unlockedNext,
      template,
      mission,
      result,
      firstCompletion: !beforeMission,
    };
    await this.commitDraft(draft);
  }

  private async commitDraft(draft: SaveDraft): Promise<void> {
    try {
      await this.db.completeMission(draft.profileId, draft.attempt, [draft.progressAfter], draft.missionProgress, draft.world);
    } catch (err) {
      console.error("save mission failed", err);
      this.openSaveError(draft);
      return;
    }
    this.worldState = draft.world;
    this.setSavePill("已保存到本机");
    await this.refreshLearningData();
    this.maybeRequestPersistence();
    this.showResultModal(draft);
  }

  private openSaveError(draft: SaveDraft): void {
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card confirm-modal" role="dialog" aria-modal="true" aria-label="保存失败">
        <div class="confirm-icon warn">${icon("warn", 28)}</div>
        <h2 class="modal-title">学习记录还没有保存成功</h2>
        <p class="modal-lead">浏览器本地存储暂时不可写（可能是空间不足或隐私模式限制）。本次完成情况还在内存里，可以再试一次。</p>
        <div class="confirm-actions">
          <button class="btn primary" type="button" data-retry-save data-autofocus>再试一次保存</button>
          <button class="btn ghost" type="button" data-give-up-save>先返回场景</button>
        </div>
      </div>`;
    const root = this.openModal(html, { type: "saveError" }, { className: "modal-confirm" });
    root.querySelector<HTMLButtonElement>("[data-retry-save]")?.addEventListener("click", () => {
      this.hideModalSilent();
      void this.commitDraft(draft);
    });
    root.querySelector<HTMLButtonElement>("[data-give-up-save]")?.addEventListener("click", () => {
      this.hideModalSilent();
      this.leaveGameToWorld();
      this.toast("本次完成情况没有保存成功，可以稍后重新挑战这一关。", "error");
    });
  }

  private showResultModal(draft: SaveDraft): void {
    const { template, mission, progressAfter, attempt, result } = draft;
    const subject = SUBJECTS[template.subject];
    const summary = evidenceSummary(result.evidence);
    const independent = attempt.result.independent;
    const evidenceLine = [
      summary.independent ? `独立完成 ${summary.independent} 次` : "",
      summary.hinted ? `提示后完成 ${summary.hinted} 次` : "",
      summary.corrected ? `反馈后改正 ${summary.corrected} 次` : "",
      summary.notDone ? `还需练习 ${summary.notDone} 次` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const diff = Math.round(progressAfter.mastery * 100) - Math.round(draft.beforeMastery * 100);
    const stars = [0, 1, 2]
      .map((i) => `<span class="result-star" style="animation-delay:${0.15 + i * 0.16}s">${icon("star", 54)}</span>`)
      .join("");
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card result-modal" role="dialog" aria-modal="true" aria-label="关卡完成"
        style="--accent:${subject.color};--accent-deep:${subject.colorDeep};--accent-soft:${subject.colorSoft};">
        ${this.closeButton("返回场景")}
        <div class="result-glow"></div>
        <div class="result-kicker">${icon("sparkle", 16)} ${subject.name} · ${ZONE_META[template.zone].name} · ${DIFFICULTY_LABELS[mission.difficulty]}</div>
        <div class="result-stars" aria-label="获得三枚通关星">${stars}</div>
        <h2 class="result-title">${escapeHtml(template.title)} · 完成！</h2>
        <p class="result-sub">${escapeHtml(mission.title)} · 获得的 3 枚通关星已记入成长手册</p>
        <div class="result-grid">
          <div class="result-box">
            <span class="result-label">本轮学习证据</span>
            <strong>${evidenceLine || "完成本关"}</strong>
            <small>${independent ? "独立完成，非常棒！" : "使用提示或重试也没关系，你完成了这次练习。"}${result.errors ? ` 本轮尝试中修正了 ${result.errors} 次。` : ""}</small>
          </div>
          <div class="result-box">
            <span class="result-label">学习目标</span>
            <strong>${escapeHtml(progressAfter.level)}</strong>
            <small>${escapeHtml(OBJECTIVES[progressAfter.objectiveId]?.title ?? draft.objectiveId)} · 掌握度 ${Math.round(draft.beforeMastery * 100)}% → ${Math.round(progressAfter.mastery * 100)}%${diff > 0 ? `（+${diff}）` : diff < 0 ? `（${diff}）` : ""}</small>
          </div>
          <div class="result-box">
            <span class="result-label">计划复习</span>
            <strong>${formatDate(progressAfter.nextReviewAt)}</strong>
            <small>到那时再见到这个知识点，会记得更牢。</small>
          </div>
        </div>
        ${draft.unlockedNext ? `<div class="unlock-note">${icon("sparkle", 18)} 已解锁下一关：<strong>${escapeHtml(draft.unlockedNext.title)}</strong>（${DIFFICULTY_LABELS[draft.unlockedNext.difficulty]}）</div>` : ""}
        <div class="result-actions">
          <button class="btn ghost" type="button" data-result="replay">再玩一次</button>
          <button class="btn primary" type="button" data-result="continue" data-autofocus>继续探索 ${icon("arrow", 18)}</button>
        </div>
        <p class="result-saved">${icon("check", 15)} 学习记录已保存到这台设备</p>
      </div>`;
    const root = this.openModal(html, { type: "result", missionId: mission.id, templateId: template.id }, {
      className: "modal-result",
      onClose: () => this.leaveGameToWorld(),
    });
    root.querySelectorAll<HTMLButtonElement>("[data-result]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.result === "continue") {
          this.closeModal();
        } else {
          this.hideModalSilent();
          if (this.host) {
            this.host.dispose();
            this.host = null;
          }
          this.startMission(template, mission);
        }
      });
    });
  }

  private async refreshLearningData(): Promise<void> {
    if (!this.profile) return;
    const id = this.profile.id;
    const [progress, missions, attempts] = await Promise.all([
      this.db.getProgressList(id),
      this.db.getMissionProgressList(id),
      this.db.getAttempts(id, 100),
    ]);
    this.progressList = progress;
    this.missionProgressList = missions;
    this.attempts = attempts;
  }

  private maybeRequestPersistence(): void {
    if (!navigator.storage?.persist) return;
    if (this.profile?.id && sessionStorage.getItem(`xingya-persist-${this.profile.id}`)) return;
    void navigator.storage
      .persist()
      .then(async (granted) => {
        if (this.profile) sessionStorage.setItem(`xingya-persist-${this.profile.id}`, "1");
        if (granted) await this.db?.setPersistedFlag?.(true);
      })
      .catch(() => undefined);
  }

  // -------------------------------------------------------------------------
  // Parent gate and handbook
  // -------------------------------------------------------------------------

  private openParentGate(): void {
    if (!this.profile || this.mode !== "world") return;
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card gate-modal" role="dialog" aria-modal="true" aria-label="家长验证">
        ${this.closeButton()}
        <div class="gate-icon">${icon("book", 30)}</div>
        <div class="modal-kicker">家长中心 · 成长手册</div>
        <h2 class="modal-title">请家长来验证一下</h2>
        <p class="modal-lead">这里可以查看学习报告、导出或恢复档案、管理本地数据。请回答下面的小问题：</p>
        <form id="parent-gate-form" class="gate-form" novalidate>
          <label for="parent-gate-input" class="gate-question">7 × 8 = <span>?</span></label>
          <div class="gate-row">
            <input id="parent-gate-input" class="text-input gate-input" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" aria-describedby="gate-error">
            <button class="btn primary" type="submit">进入家长中心</button>
          </div>
          <p id="gate-error" class="form-error hidden" role="alert">再算一次看看，答案不对哦。</p>
        </form>
        <p class="gate-note">${icon("info", 15)} 这是防止误入的简单本地验证，不读取家长身份信息。孩子的学习数据只保存在这台设备。</p>
      </div>`;
    const root = this.openModal(html, { type: "parentGate" }, { className: "modal-gate" });
    const form = root.querySelector<HTMLFormElement>("#parent-gate-form");
    form?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const val = Number(root.querySelector<HTMLInputElement>("#parent-gate-input")?.value ?? "");
      if (val === PARENT_GATE_ANSWER) {
        this.audio.sfx("success");
        this.hideModalSilent();
        void this.openParentCenter();
      } else {
        const error = root.querySelector<HTMLElement>("#gate-error");
        error?.classList.remove("hidden");
        this.audio.sfx("retry");
        root.querySelector<HTMLInputElement>("#parent-gate-input")?.focus();
      }
    });
  }

  private async openParentCenter(): Promise<void> {
    if (!this.profile) return;
    await this.refreshLearningData();
    const profile = this.profile;
    const currentAvatar = avatarById(profile.avatar);
    const profiles = await this.db.listProfiles();
    const totalMinutes = this.attempts.reduce((sum, a) => sum + a.durationMs, 0);
    const completedMissions = this.missionProgressList.length;
    const mastered = this.progressList.filter((p) => p.level === "稳固" || p.level === "熟练").length;
    const due = this.progressList.filter((p) => isReviewDue(p)).length;
    const nextDue = this.progressList
      .filter((p) => p.nextReviewAt)
      .sort((a, b) => (a.nextReviewAt ?? "").localeCompare(b.nextReviewAt ?? ""))[0];
    const objectiveRows = SUBJECT_ORDER.map((subjectId) => {
      const subject = SUBJECTS[subjectId];
      const templates = TEMPLATES_BY_SUBJECT[subjectId];
      const rows = templates
        .map((t) => {
          const obj = OBJECTIVES[t.objectiveId];
          const p = this.progressList.find((x) => x.objectiveId === obj.id);
          const level = p?.level ?? "探索中";
          const percent = Math.round((p?.mastery ?? 0) * 100);
          return `<div class="report-objective">
            <div class="report-obj-title"><span class="subject-dot" style="background:${subject.color}"></span><div><strong>${escapeHtml(obj.title)}</strong><small>${escapeHtml(t.title)} · ${BAND_LABELS[t.band]}</small></div></div>
            <div class="report-obj-progress"><div class="bar"><span style="width:${percent}%;background:${subject.color}"></span></div><span>${percent}%</span></div>
            <span class="level-chip level-${this.levelSlug(level)}">${level}</span>
          </div>`;
        })
        .join("");
      const subjectAttempts = this.attempts.filter((a) => TEMPLATES_BY_ID[a.templateId]?.subject === subjectId);
      const minutes = subjectAttempts.reduce((sum, a) => sum + a.durationMs, 0);
      return `<section class="report-subject" style="--accent:${subject.color};--accent-soft:${subject.colorSoft};--accent-deep:${subject.colorDeep}">
        <div class="report-subject-head"><span class="report-subject-badge">${escapeHtml(subject.badge)}</span><div><h3>${subject.name} · ${ZONE_META[subjectId].name}</h3><p>${subject.tagline}</p></div><span class="report-subject-meta">${formatMinutes(minutes)} · 完成 ${subjectAttempts.length} 次练习</span></div>
        ${rows}
      </section>`;
    }).join("");
    const recent = this.attempts.slice(0, 5);
    const recentRows = recent.length
      ? recent
          .map((a) => {
            const t = TEMPLATES_BY_ID[a.templateId];
            const subj = t ? SUBJECTS[t.subject] : null;
            return `<div class="recent-row"><span class="recent-dot" style="background:${subj?.color ?? "#999"}"></span><div><strong>${escapeHtml(t?.title ?? a.templateId)}</strong><small>${formatDateTime(a.completedAt)} · ${DIFFICULTY_LABELS[a.difficulty]}</small></div><span class="recent-stars">${[0, 1, 2].map(() => icon("star", 14)).join("")}</span></div>`;
          })
          .join("")
      : `<p class="empty-note">完成第一关后，这里会出现最近的学习记录。</p>`;
    const profileRows = profiles
      .map((p) => {
        const av = avatarById(p.avatar);
        return `<div class="profile-row ${p.id === profile.id ? "is-current" : ""}">
          ${this.avatarFaceMarkup(av, "small")}
          <div><strong>${escapeHtml(p.name)}</strong><small>${BAND_LABELS[p.band]} · ${p.id === profile.id ? "当前档案" : "本地档案"}</small></div>
          ${p.id === profile.id ? `<span class="current-pill">使用中</span>` : `<button class="btn small ghost" type="button" data-switch-profile="${p.id}">切换</button>`}
        </div>`;
      })
      .join("");
    const s = profile.settings;
    const html = `
      ${this.modalBackdrop()}
      <div class="modal-card handbook-modal" role="dialog" aria-modal="true" aria-label="成长手册与家长中心">
        ${this.closeButton()}
        <div class="modal-kicker">${icon("book", 16)} 家长中心 · 成长手册</div>
        <div class="handbook-head">
          <div><h2 class="modal-title">${escapeHtml(profile.name)}的星芽成长册</h2><p class="modal-lead">记录只保存在这台设备。这里不排名、不比较，只看看今天又弄懂了什么。</p></div>
          <div class="handbook-avatar">${this.avatarFaceMarkup(currentAvatar, "large")}<span>${BAND_LABELS[profile.band]}</span></div>
        </div>
        <div class="stat-grid">
          <div class="stat-card"><span class="stat-icon coral">${icon("sparkle", 20)}</span><strong>${mastered}<small> / ${TEMPLATES.length}</small></strong><span>已掌握学习目标</span></div>
          <div class="stat-card"><span class="stat-icon gold">${icon("flag", 20)}</span><strong>${completedMissions}<small> / 36</small></strong><span>已完成关卡</span></div>
          <div class="stat-card"><span class="stat-icon blue">${icon("clock", 20)}</span><strong>${formatMinutes(totalMinutes)}</strong><span>累计学习时间</span></div>
          <div class="stat-card"><span class="stat-icon green">${icon("refresh", 20)}</span><strong>${due}<small> 个</small></strong><span>今日待复习${nextDue ? ` · 最近 ${formatDate(nextDue.nextReviewAt)}` : ""}</span></div>
        </div>
        <div class="handbook-columns">
          <div class="handbook-main">
            <h3 class="section-title">${icon("compass", 18)} 四个学科的学习足迹</h3>
            <div class="report-subjects">${objectiveRows}</div>
            <h3 class="section-title">${icon("clock", 18)} 最近练习</h3>
            <div class="recent-list">${recentRows}</div>
          </div>
          <aside class="handbook-side">
            <section class="side-card">
              <h3 class="section-title">${icon("user", 18)} 本地档案</h3>
              <div class="profile-list">${profileRows}</div>
              ${profiles.length < MAX_PROFILES ? `<button class="btn ghost full small" type="button" id="btn-add-profile">${icon("plus", 16)} 新建一个档案</button>` : `<p class="side-note">最多保存 ${MAX_PROFILES} 个本地档案。</p>`}
            </section>
            <section class="side-card">
              <h3 class="section-title">${icon("gear", 18)} 声音与阅读</h3>
              <label class="toggle-row"><span><strong>声音与音效</strong><small>包括提示音与语音朗读</small></span><input type="checkbox" data-setting="sound" ${s.sound ? "checked" : ""}><i class="switch"></i></label>
              <label class="toggle-row"><span><strong>语音朗读</strong><small>英语听力与操作提示</small></span><input type="checkbox" data-setting="voice" ${s.voice ? "checked" : ""}><i class="switch"></i></label>
              <label class="toggle-row"><span><strong>减少动态效果</strong><small>减少镜头与界面动画</small></span><input type="checkbox" data-setting="reduceMotion" ${s.reduceMotion ? "checked" : ""}><i class="switch"></i></label>
              <div class="scale-row"><span><strong>文字大小</strong></span><div class="segmented">${[100, 115, 130].map((v) => `<button type="button" class="${s.textScale === v ? "active" : ""}" data-text-scale="${v}">${v === 100 ? "标准" : v + "%"}</button>`).join("")}</div></div>
            </section>
            <section class="side-card">
              <h3 class="section-title">${icon("download", 18)} 数据与设备</h3>
              <div class="data-actions">
                <button class="btn small primary" type="button" id="btn-export">${icon("download", 16)} 导出学习档案</button>
                <button class="btn small ghost" type="button" id="btn-import">${icon("upload", 16)} 恢复备份</button>
                <input type="file" id="import-file" accept="application/json,.json" class="hidden-input">
              </div>
              <p id="import-error" class="form-error hidden" role="alert"></p>
              <p class="side-note" id="export-note">每周导出一次备份，就能在清除浏览器数据或换设备后恢复学习记录。</p>
              <div class="storage-box"><div class="storage-row"><span>本机存储</span><strong id="storage-info">正在查看…</strong></div><small id="persist-info">学习进度保存在浏览器 IndexedDB 中。</small></div>
              <button class="btn small ghost full" type="button" id="btn-install">${icon("install", 16)} ${isStandalonePWA() ? "已安装到桌面" : "如何安装到桌面"}</button>
              <p class="side-note">${isAppleMobile() ? "iPhone / iPad：用 Safari 打开，点“分享”→“添加到主屏幕”。未安装时浏览器可能在约 7 天无访问后清理本地数据，请常回来看看或导出备份。" : "Chrome / Edge：地址栏右侧安装图标，或浏览器菜单→“安装星芽岛”。安装后可离线使用。"}</p>
              <button class="btn small danger-ghost full" type="button" id="btn-delete-profile">${icon("trash", 16)} 删除当前档案</button>
            </section>
            <p class="privacy-note">${icon("info", 15)} 无账号、无广告、无第三方统计、无视频。课程内容为原创；古诗文使用公版文本。</p>
          </aside>
        </div>
      </div>`;
    const root = this.openModal(html, { type: "parent" }, { className: "modal-handbook" });
    this.bindHandbook(root);
    void this.renderStorageInfo(root);
  }

  private levelSlug(level: MasteryLevel): string {
    return level === "探索中" ? "explore" : level === "起步" ? "start" : level === "稳固" ? "solid" : "fluent";
  }

  private bindHandbook(root: HTMLElement): void {
    if (!this.profile) return;
    root.querySelectorAll<HTMLInputElement>("[data-setting]").forEach((input) => {
      input.addEventListener("change", () => {
        if (!this.profile) return;
        const key = input.dataset.setting as keyof Pick<ProfileSettings, "sound" | "voice" | "reduceMotion">;
        if (!["sound", "voice", "reduceMotion"].includes(key)) return;
        const next = input.checked;
        this.profile.settings[key] = next;
        if (key === "reduceMotion") this.applyVisualSettings();
        this.audio.setSettings(this.profile.settings);
        void this.db.putProfile(this.profile).catch(() => this.toast("设置保存失败。", "error"));
        this.updateSoundButton();
        this.audio.sfx("tap");
        this.toast("设置已更新。", "success");
      });
    });
    root.querySelectorAll<HTMLButtonElement>("[data-text-scale]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!this.profile) return;
        const scale = Number(btn.dataset.textScale) as 100 | 115 | 130;
        this.profile.settings.textScale = scale;
        this.applyVisualSettings();
        void this.db.putProfile(this.profile).catch(() => this.toast("设置保存失败。", "error"));
        root.querySelectorAll<HTMLButtonElement>("[data-text-scale]").forEach((b) => b.classList.toggle("active", b === btn));
        this.audio.sfx("tap");
      });
    });
    root.querySelectorAll<HTMLButtonElement>("[data-switch-profile]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.switchProfile;
        if (id) void this.switchProfile(id);
      });
    });
    root.querySelector<HTMLButtonElement>("#btn-add-profile")?.addEventListener("click", () => {
      this.hideModalSilent();
      this.openOnboarding("add");
    });
    root.querySelector<HTMLButtonElement>("#btn-delete-profile")?.addEventListener("click", () => {
      void this.deleteCurrentProfile();
    });
    root.querySelector<HTMLButtonElement>("#btn-export")?.addEventListener("click", () => {
      void this.exportBackup(root);
    });
    const fileInput = root.querySelector<HTMLInputElement>("#import-file");
    root.querySelector<HTMLButtonElement>("#btn-import")?.addEventListener("click", () => fileInput?.click());
    fileInput?.addEventListener("change", () => {
      void this.importBackup(root, fileInput);
    });
    root.querySelector<HTMLButtonElement>("#btn-install")?.addEventListener("click", () => {
      void this.handleInstallTip();
    });
  }

  private async renderStorageInfo(root: HTMLElement): Promise<void> {
    try {
      const est = await navigator.storage?.estimate?.();
      const info = root.querySelector<HTMLElement>("#storage-info");
      if (info && est?.usage != null) {
        const used = est.usage / 1024 / 1024;
        info.textContent = used < 1 ? `${Math.max(1, Math.round(est.usage / 1024))} KB` : `${used.toFixed(1)} MB`;
      } else if (info) {
        info.textContent = "浏览器未提供估算值";
      }
      const persisted = await navigator.storage?.persisted?.();
      const pInfo = root.querySelector<HTMLElement>("#persist-info");
      if (pInfo) pInfo.textContent = persisted ? "已获得持久存储授权，浏览器不会轻易清理学习数据。" : "学习进度保存在 IndexedDB 中；清理站点数据会丢失，建议定期导出备份。";
      const lastExport = await this.db.getMeta<string>("lastExportAt");
      const note = root.querySelector<HTMLElement>("#export-note");
      if (note && lastExport) note.textContent = `最近一次导出：${formatDateTime(lastExport)}。建议在清除浏览器数据前再导出一次。`;
    } catch {
      /* estimate is optional */
    }
  }

  private async exportBackup(root: HTMLElement): Promise<void> {
    if (!this.profile) return;
    try {
      await this.saveWorldNow();
      const backup: BackupFile = await this.db.exportBackup(this.profile);
      const now = new Date().toISOString();
      await this.db.setMeta("lastExportAt", now);
      const safeName = (this.profile.name || FALLBACK_NAME).replace(/[\\/:*?"<>|]/g, "_");
      const stamp = now.slice(0, 16).replace(/[-:T]/g, "");
      downloadText(`xingya-backup-${safeName}-${stamp}.json`, JSON.stringify(backup, null, 2));
      const note = root.querySelector<HTMLElement>("#export-note");
      if (note) note.textContent = `最近一次导出：${formatDateTime(now)}。建议在清除浏览器数据前再导出一次。`;
      this.audio.sfx("success");
      this.toast("学习档案已导出为 JSON 文件。", "success");
    } catch (err) {
      console.error(err);
      this.toast("导出失败，请检查浏览器是否允许下载文件。", "error");
    }
  }

  private async importBackup(root: HTMLElement, input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    if (!file) return;
    const errorEl = root.querySelector<HTMLElement>("#import-error");
    errorEl?.classList.add("hidden");
    try {
      const text = await file.text();
      const imported = await this.db.importBackup(text);
      this.hideModalSilent();
      await this.activateProfile(imported, { restore: true });
      this.audio.sfx("win");
      this.toast(`备份已恢复为新档案“${imported.name}”。`, "success");
    } catch (err) {
      const message = err instanceof Error ? err.message : "恢复失败，请检查备份文件。";
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.classList.remove("hidden");
      }
      this.audio.sfx("retry");
    } finally {
      input.value = "";
    }
  }

  private async handleInstallTip(): Promise<void> {
    if (this.deferredPrompt) {
      try {
        await this.deferredPrompt.prompt();
        const choice = await this.deferredPrompt.userChoice;
        if (choice.outcome === "accepted") this.toast("正在安装星芽岛…", "success");
        this.deferredPrompt = null;
      } catch {
        this.toast("当前浏览器没有弹出安装提示，请使用浏览器菜单中的“安装应用 / 添加到主屏幕”。", "info");
      }
    } else if (isStandalonePWA()) {
      this.toast("星芽岛已经在桌面应用中运行啦。", "info");
    } else {
      this.toast(
        isAppleMobile()
          ? "iPhone / iPad：请用 Safari 打开，点“分享”→ “添加到主屏幕”。"
          : "请使用 Chrome / Edge 打开，点击地址栏右侧的安装图标，或在浏览器菜单中选择“安装星芽岛 / 安装应用”。",
        "info",
      );
    }
  }

  // -------------------------------------------------------------------------
  // Misc: sound, visual settings, toast
  // -------------------------------------------------------------------------

  private async toggleSound(): Promise<void> {
    if (!this.profile) return;
    this.profile.settings.sound = !this.profile.settings.sound;
    this.audio.setSettings(this.profile.settings);
    this.updateSoundButton();
    this.audio.sfx("tap");
    try {
      await this.db.putProfile(this.profile);
    } catch {
      /* non-critical */
    }
    this.toast(this.profile.settings.sound ? "声音已打开。" : "声音已关闭。", "info");
  }

  private applyVisualSettings(): void {
    if (!this.profile) return;
    document.documentElement.style.fontSize = `${(16 * this.profile.settings.textScale) / 100}px`;
    document.documentElement.dataset.reduceMotion = this.profile.settings.reduceMotion ? "true" : "false";
  }

  private toast(message: string, tone: "info" | "success" | "error" = "info"): void {
    const root = $("#toast-root");
    this.positionToastRoot();
    const el = document.createElement("div");
    el.className = `toast ${tone}`;
    el.innerHTML = `${icon(tone === "error" ? "warn" : tone === "success" ? "check" : "info", 17)}<span>${escapeHtml(message)}</span>`;
    root.appendChild(el);
    window.setTimeout(() => {
      el.classList.add("leaving");
      window.setTimeout(() => el.remove(), 300);
    }, 2800);
  }
}
