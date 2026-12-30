export type Band = "1-2" | "3-4" | "5-6";
export type SubjectId = "chinese" | "math" | "english" | "science";
export type ZoneId = "hub" | SubjectId;
/** Selectable Blender-authored explorers. Legacy profile values are migrated
 *  in `normalizeAvatarId` (panda → explorer, rabbit → sprout, tiger → story). */
export type AvatarId = "fox" | "explorer" | "sprout" | "story";
export type MasteryLevel = "探索中" | "起步" | "稳固" | "熟练";
export type EvidenceKind = "independent" | "corrected" | "hinted" | "notDone";
export type HintLevel = 1 | 2 | 3;

export interface ProfileSettings {
  sound: boolean;
  voice: boolean;
  reduceMotion: boolean;
  textScale: 100 | 115 | 130;
}

export interface Profile {
  id: string;
  name: string;
  avatar: AvatarId;
  band: Band;
  createdAt: string;
  lastActiveAt: string;
  settings: ProfileSettings;
}

export interface EvidenceDescriptor {
  label: string;
  o: number;
  w: number;
  tone: "good" | "ok" | "warn";
}

export const EVIDENCE: Record<EvidenceKind, EvidenceDescriptor> = {
  independent: { label: "独立完成", o: 1.0, w: 1.0, tone: "good" },
  corrected: { label: "反馈后改正", o: 0.6, w: 1.0, tone: "ok" },
  hinted: { label: "提示后完成", o: 0.6, w: 0.6, tone: "ok" },
  notDone: { label: "需要再练", o: 0.0, w: 1.0, tone: "warn" },
};

export interface EvidenceRecord {
  objectiveId: string;
  round: number;
  kind: EvidenceKind;
  o: number;
  w: number;
  tags?: string[];
}

export interface ProgressRecord {
  profileId: string;
  objectiveId: string;
  subject: SubjectId;
  band: Band;
  mastery: number;
  evidenceCount: number;
  independentCount: number;
  sessionCount: number;
  level: MasteryLevel;
  highestLevel: MasteryLevel;
  transferPassedAt: string | null;
  intervalIndex: number;
  lastOutcome: number;
  lastPracticedAt: string;
  nextReviewAt: string | null;
  updatedAt: string;
}

export interface MissionProgressRecord {
  profileId: string;
  missionId: string;
  templateId: string;
  difficulty: 1 | 2 | 3;
  firstCompletedAt: string;
  lastCompletedAt: string;
  completionStars: number;
  bestResult: {
    independent: boolean;
    hintsUsed: number;
    errors: number;
  };
  attemptsCount: number;
}

export interface AttemptRecord {
  id: string;
  profileId: string;
  missionId: string;
  templateId: string;
  contentVersion: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  difficulty: 1 | 2 | 3;
  review: boolean;
  result: {
    completed: boolean;
    stars: number;
    independent: boolean;
    hintsUsed: number;
    errors: number;
  };
  evidence: EvidenceRecord[];
  errorTags: string[];
}

export interface WorldState {
  profileId: string;
  sceneId: ZoneId;
  position: { x: number; z: number };
  facing: number;
  lastStationId: string | null;
  visitedZones: ZoneId[];
  badges: string[];
  tutorialSeen: boolean;
  updatedAt: string;
}

export interface ObjectiveDef {
  id: string;
  subject: SubjectId;
  band: Band;
  title: string;
  statement: string;
}

export interface TemplateDef {
  id: string;
  subject: SubjectId;
  zone: SubjectId;
  stationIndex: number;
  title: string;
  place: string;
  summary: string;
  description: string;
  band: Band;
  icon: string;
  objectiveId: string;
  estimatedMinutes: string;
  tags: string[];
}

export interface MissionDef {
  id: string;
  templateId: string;
  title: string;
  difficulty: 1 | 2 | 3;
  summary: string;
  estimatedMinutes: number;
  objectiveId: string;
  rounds: number;
  review?: boolean;
}

export interface SubjectMeta {
  id: SubjectId;
  name: string;
  zoneName: string;
  badge: string;
  tagline: string;
  color: string;
  colorDeep: string;
  colorSoft: string;
}

export interface MissionCompletion {
  attempt: AttemptRecord;
  evidence: EvidenceRecord[];
  progressBefore: Record<string, ProgressRecord | undefined>;
  progressAfter: Record<string, ProgressRecord>;
  missionProgress: MissionProgressRecord;
  unlockedNext: boolean;
  isFirstCompletion: boolean;
}

export interface BackupFile {
  format: "xingya-backup";
  backupSchemaVersion: number;
  schemaVersion: number;
  exportedAt: string;
  appVersion: string;
  profile: Profile;
  progress: ProgressRecord[];
  missionProgress: MissionProgressRecord[];
  attempts: AttemptRecord[];
  world: WorldState | null;
  checksum: string;
}
