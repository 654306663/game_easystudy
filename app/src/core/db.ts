import { APP_VERSION, CONTENT_VERSION, DB_NAME, DB_VERSION, MAX_PROFILES, OBJECTIVES, normalizeAvatarId } from "./content";
import type {
  AttemptRecord,
  BackupFile,
  MissionProgressRecord,
  Profile,
  ProgressRecord,
  WorldState,
} from "./types";

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * IndexedDB is the single source of truth for learning data. Resources are
 * cached separately by the Service Worker (see public/sw.js + build-sw.mjs).
 */
export class AppDB {
  private constructor(private readonly db: IDBDatabase) {}

  static open(): Promise<AppDB> {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("当前浏览器不支持 IndexedDB，无法保存学习进度。"));
        return;
      }
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("profiles")) {
          db.createObjectStore("profiles", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("progress")) {
          const s = db.createObjectStore("progress", { keyPath: ["profileId", "objectiveId"] });
          s.createIndex("byProfile", "profileId", { unique: false });
        }
        if (!db.objectStoreNames.contains("missionProgress")) {
          const s = db.createObjectStore("missionProgress", { keyPath: ["profileId", "missionId"] });
          s.createIndex("byProfile", "profileId", { unique: false });
        }
        if (!db.objectStoreNames.contains("attempts")) {
          const s = db.createObjectStore("attempts", { keyPath: "id" });
          s.createIndex("byProfile", "profileId", { unique: false });
          s.createIndex("byProfileCompleted", ["profileId", "completedAt"], { unique: false });
        }
        if (!db.objectStoreNames.contains("world")) {
          db.createObjectStore("world", { keyPath: "profileId" });
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "key" });
        }
        // Created for forward compatibility with the design document: v1 UI
        // may not exercise dailyStats/sessions yet, but schema migrations can.
        if (!db.objectStoreNames.contains("dailyStats")) {
          const s = db.createObjectStore("dailyStats", { keyPath: ["profileId", "date"] });
          s.createIndex("byProfile", "profileId", { unique: false });
        }
        if (!db.objectStoreNames.contains("sessions")) {
          db.createObjectStore("sessions", { keyPath: "profileId" });
        }
      };
      req.onsuccess = () => resolve(new AppDB(req.result));
      req.onerror = () => reject(req.error ?? new Error("无法打开本地进度数据库"));
      req.onblocked = () => reject(new Error("本地数据库被其他页面占用，请关闭其他标签页后重试。"));
    });
  }

  close(): void {
    this.db.close();
  }

  private store(name: string, mode: IDBTransactionMode = "readonly", tx?: IDBTransaction): IDBObjectStore {
    return (tx ?? this.db.transaction(name, mode)).objectStore(name);
  }

  private async getOne<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
    return (await requestToPromise(this.store(store).get(key))) as T | undefined;
  }

  private async getAll<T>(store: string): Promise<T[]> {
    return (await requestToPromise(this.store(store).getAll())) as T[];
  }

  private async getAllByProfile<T>(store: string, profileId: string): Promise<T[]> {
    const idx = this.store(store).index("byProfile");
    return (await requestToPromise(idx.getAll(profileId))) as T[];
  }

  async listProfiles(): Promise<Profile[]> {
    const all = await this.getAll<Profile>("profiles");
    return all
      .map((profile) => ({ ...profile, avatar: normalizeAvatarId(profile.avatar) }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getProfile(id: string): Promise<Profile | undefined> {
    const profile = await this.getOne<Profile>("profiles", id);
    return profile ? { ...profile, avatar: normalizeAvatarId(profile.avatar) } : undefined;
  }

  async putProfile(profile: Profile): Promise<void> {
    const tx = this.db.transaction("profiles", "readwrite");
    tx.objectStore("profiles").put({ ...profile, avatar: normalizeAvatarId(profile.avatar) });
    await txDone(tx);
  }

  async getMeta<T = unknown>(key: string): Promise<T | undefined> {
    const record = await this.getOne<{ key: string; value: T }>("meta", key);
    return record?.value;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    const tx = this.db.transaction("meta", "readwrite");
    tx.objectStore("meta").put({ key, value });
    await txDone(tx);
  }

  async getProgressList(profileId: string): Promise<ProgressRecord[]> {
    return this.getAllByProfile<ProgressRecord>("progress", profileId);
  }

  async getProgress(profileId: string, objectiveId: string): Promise<ProgressRecord | undefined> {
    return this.getOne<ProgressRecord>("progress", [profileId, objectiveId]);
  }

  async getMissionProgressList(profileId: string): Promise<MissionProgressRecord[]> {
    return this.getAllByProfile<MissionProgressRecord>("missionProgress", profileId);
  }

  async getMissionProgress(profileId: string, missionId: string): Promise<MissionProgressRecord | undefined> {
    return this.getOne<MissionProgressRecord>("missionProgress", [profileId, missionId]);
  }

  async getAttempts(profileId: string, limit = 80): Promise<AttemptRecord[]> {
    const list = await this.getAllByProfile<AttemptRecord>("attempts", profileId);
    return list.sort((a, b) => b.completedAt.localeCompare(a.completedAt)).slice(0, limit);
  }

  async getWorld(profileId: string): Promise<WorldState | undefined> {
    return this.getOne<WorldState>("world", profileId);
  }

  async putWorld(world: WorldState): Promise<void> {
    const tx = this.db.transaction("world", "readwrite");
    tx.objectStore("world").put(world);
    await txDone(tx);
  }

  /**
   * Atomic mission settlement: attempt, objective progress, mission progress
   * and world state are written in one IndexedDB transaction. If any write
   * fails, none of them are applied.
   */
  async completeMission(
    profileId: string,
    attempt: AttemptRecord,
    progressAfter: ProgressRecord[],
    missionProgress: MissionProgressRecord,
    world: WorldState,
  ): Promise<void> {
    const stores = ["attempts", "progress", "missionProgress", "world"];
    const tx = this.db.transaction(stores, "readwrite");
    tx.objectStore("attempts").put(attempt);
    const pStore = tx.objectStore("progress");
    for (const rec of progressAfter) pStore.put(rec);
    tx.objectStore("missionProgress").put(missionProgress);
    tx.objectStore("world").put(world);
    await txDone(tx);
  }

  async deleteProfile(profileId: string): Promise<void> {
    const stores = ["profiles", "progress", "missionProgress", "attempts", "world", "dailyStats", "sessions"];
    // Collect keys first in separate read-only transactions. Awaiting inside a
    // read-write IndexedDB transaction can let it auto-commit in some engines,
    // which would leave orphaned progress or attempts behind.
    const [progressKeys, missionKeys, attemptKeys, dailyKeys] = await Promise.all([
      this.getAllKeysByProfile("progress", profileId),
      this.getAllKeysByProfile("missionProgress", profileId),
      this.getAllKeysByProfile("attempts", profileId),
      this.getAllKeysByProfile("dailyStats", profileId),
    ]);
    const tx = this.db.transaction(stores, "readwrite");
    tx.objectStore("profiles").delete(profileId);
    const progress = tx.objectStore("progress");
    for (const key of progressKeys) progress.delete(key);
    const missionProgress = tx.objectStore("missionProgress");
    for (const key of missionKeys) missionProgress.delete(key);
    const attempts = tx.objectStore("attempts");
    for (const key of attemptKeys) attempts.delete(key);
    const daily = tx.objectStore("dailyStats");
    if (daily.indexNames.contains("byProfile")) {
      for (const key of dailyKeys) daily.delete(key);
    }
    tx.objectStore("world").delete(profileId);
    tx.objectStore("sessions").delete(profileId);
    await txDone(tx);
  }

  private async getAllKeysByProfile(store: string, profileId: string): Promise<IDBValidKey[]> {
    const idx = this.store(store).index("byProfile");
    return requestToPromise(idx.getAllKeys(profileId));
  }

  async setActiveProfile(profileId: string): Promise<void> {
    await this.setMeta("activeProfileId", profileId);
  }

  async getActiveProfile(): Promise<Profile | undefined> {
    const activeId = await this.getMeta<string>("activeProfileId");
    if (activeId) {
      const p = await this.getProfile(activeId);
      if (p) return p;
    }
    const profiles = await this.listProfiles();
    if (!profiles.length) return undefined;
    const last = profiles[profiles.length - 1];
    await this.setActiveProfile(last.id);
    return last;
  }

  async exportBackup(profile: Profile): Promise<BackupFile> {
    const [progress, missionProgress, attempts, world] = await Promise.all([
      this.getProgressList(profile.id),
      this.getMissionProgressList(profile.id),
      this.getAllByProfile<AttemptRecord>("attempts", profile.id),
      this.getWorld(profile.id),
    ]);
    const payload = {
      format: "xingya-backup" as const,
      backupSchemaVersion: 1,
      schemaVersion: DB_VERSION,
      exportedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      profile,
      progress,
      missionProgress,
      attempts,
      world: world ?? null,
    };
    const checksum = await sha256Hex(JSON.stringify(payload));
    return { ...payload, checksum };
  }

  async importBackup(text: string): Promise<Profile> {
    if (text.length > 8 * 1024 * 1024) throw new Error("备份文件过大（上限 8 MB），请确认文件来源。");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("备份文件不是有效的 JSON。");
    }
    if (!parsed || typeof parsed !== "object") throw new Error("备份文件格式不正确。");
    const data = parsed as Record<string, unknown>;
    if (data.format !== "xingya-backup") throw new Error("这不是星芽岛的备份文件。");
    if (!data.profile || typeof data.profile !== "object") throw new Error("备份中缺少档案信息。");
    const checksum = String(data.checksum ?? "");
    if (!checksum) throw new Error("备份缺少完整性校验，无法导入。");
    const { checksum: _ignored, ...payload } = data;
    const expected = await sha256Hex(JSON.stringify(payload));
    if (expected !== checksum) throw new Error("备份文件校验失败，内容可能被修改或损坏。");
    const oldProfile = data.profile as Profile;
    if (!oldProfile.name || !["1-2", "3-4", "5-6"].includes(oldProfile.band)) throw new Error("备份中的档案信息不完整。");
    if (!Array.isArray(data.progress) || !Array.isArray(data.missionProgress) || !Array.isArray(data.attempts)) {
      throw new Error("备份中的学习数据结构不完整。");
    }
    const existing = await this.listProfiles();
    if (existing.length >= MAX_PROFILES) throw new Error(`本机最多保留 ${MAX_PROFILES} 个档案，请先删除一个旧档案再导入。`);
    const newId = crypto.randomUUID();
    const now = new Date().toISOString();
    const profile: Profile = {
      id: newId,
      name: String(oldProfile.name).slice(0, 12),
      // v1 profiles picked panda/rabbit/tiger as a 2D avatar. With the Blender
      // explorers those legacy ids map onto the four 3D characters and keep
      // all learning records intact.
      avatar: normalizeAvatarId(oldProfile.avatar),
      band: oldProfile.band,
      createdAt: now,
      lastActiveAt: now,
      settings: {
        sound: oldProfile.settings?.sound !== false,
        voice: oldProfile.settings?.voice !== false,
        reduceMotion: oldProfile.settings?.reduceMotion === true,
        textScale: [100, 115, 130].includes(oldProfile.settings?.textScale as number) ? (oldProfile.settings.textScale as 100 | 115 | 130) : 100,
      },
    };
    const progress = (data.progress as ProgressRecord[])
      .filter((p) => p && typeof p.objectiveId === "string" && OBJECTIVES[p.objectiveId])
      .slice(0, 200)
      .map((p) => ({
        ...p,
        profileId: newId,
        subject: p.subject,
        band: p.band,
        mastery: Math.min(1, Math.max(0, Number(p.mastery) || 0)),
        evidenceCount: Math.max(0, Number(p.evidenceCount) || 0),
        independentCount: Math.max(0, Number(p.independentCount) || 0),
        sessionCount: Math.max(0, Number(p.sessionCount) || 0),
        level: ["探索中", "起步", "稳固", "熟练"].includes(p.level) ? p.level : "探索中",
        highestLevel: ["探索中", "起步", "稳固", "熟练"].includes(p.highestLevel) ? p.highestLevel : "探索中",
        transferPassedAt: p.transferPassedAt ?? null,
        intervalIndex: Math.min(4, Math.max(0, Number(p.intervalIndex) || 0)),
        lastOutcome: Number(p.lastOutcome) || 0,
        lastPracticedAt: p.lastPracticedAt ?? now,
        nextReviewAt: p.nextReviewAt ?? null,
        updatedAt: p.updatedAt ?? now,
      }));
    const missionProgress = (data.missionProgress as MissionProgressRecord[])
      .filter((m) => m && typeof m.missionId === "string")
      .slice(0, 200)
      .map((m) => ({
        ...m,
        profileId: newId,
        completionStars: Number(m.completionStars) || 3,
        attemptsCount: Math.max(1, Number(m.attemptsCount) || 1),
        firstCompletedAt: m.firstCompletedAt ?? now,
        lastCompletedAt: m.lastCompletedAt ?? now,
      }));
    const attempts = (data.attempts as AttemptRecord[])
      .filter((a) => a && typeof a.missionId === "string" && Array.isArray(a.evidence))
      .slice(0, 2000)
      .map((a) => ({
        ...a,
        id: crypto.randomUUID(),
        profileId: newId,
        evidence: a.evidence.slice(0, 10).map((ev) => ({ ...ev, objectiveId: String(ev.objectiveId) })),
      }));
    const oldWorld = data.world as WorldState | null;
    const world: WorldState = {
      profileId: newId,
      sceneId: oldWorld && ["hub", "chinese", "math", "english", "science"].includes(oldWorld.sceneId) ? oldWorld.sceneId : "hub",
      position: { x: Number(oldWorld?.position?.x) || 0, z: Number(oldWorld?.position?.z) || 4.6 },
      facing: Number(oldWorld?.facing) || Math.PI,
      lastStationId: oldWorld?.lastStationId ?? null,
      visitedZones: Array.isArray(oldWorld?.visitedZones) ? oldWorld.visitedZones : ["hub"],
      badges: Array.isArray(oldWorld?.badges) ? oldWorld.badges : [],
      tutorialSeen: Boolean(oldWorld?.tutorialSeen),
      updatedAt: now,
    };
    const stores = ["profiles", "progress", "missionProgress", "attempts", "world", "meta"];
    const tx = this.db.transaction(stores, "readwrite");
    tx.objectStore("profiles").put(profile);
    for (const p of progress) tx.objectStore("progress").put(p);
    for (const m of missionProgress) tx.objectStore("missionProgress").put(m);
    for (const a of attempts) tx.objectStore("attempts").put(a);
    tx.objectStore("world").put(world);
    tx.objectStore("meta").put({ key: "activeProfileId", value: newId });
    await txDone(tx);
    return profile;
  }

  async setPersistedFlag(persisted: boolean): Promise<void> {
    await this.setMeta("persisted", persisted);
  }
}
