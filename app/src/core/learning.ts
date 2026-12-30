import { OBJECTIVES } from "./content";
import type {
  AttemptRecord,
  Band,
  EvidenceKind,
  EvidenceRecord,
  MasteryLevel,
  MissionDef,
  ObjectiveDef,
  ProgressRecord,
  SubjectId,
} from "./types";
import { EVIDENCE } from "./types";

export const REVIEW_INTERVALS = [1, 3, 7, 14, 30] as const;
export const ALPHA = 0.25;
export const INITIAL_MASTERY = 0.35;
export const LEVEL_ORDER: MasteryLevel[] = ["探索中", "起步", "稳固", "熟练"];

export function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

export function levelRank(level: MasteryLevel): number {
  return LEVEL_ORDER.indexOf(level);
}

export function maxLevel(a: MasteryLevel, b: MasteryLevel): MasteryLevel {
  return levelRank(a) >= levelRank(b) ? a : b;
}

/**
 * Level is deliberately gated by evidence count, cross-session practice and
 * transfer. A single strong run does not become "mastered" or "fluent".
 */
export function determineLevel(
  mastery: number,
  evidenceCount: number,
  sessionCount: number,
  transferPassedAt: string | null,
): MasteryLevel {
  if (evidenceCount < 3 || mastery < 0.45) return "探索中";
  if (mastery >= 0.82 && evidenceCount >= 5 && sessionCount >= 2 && transferPassedAt) return "熟练";
  if (mastery >= 0.65 && evidenceCount >= 3 && sessionCount >= 2) return "稳固";
  return "起步";
}

export function evidenceLabel(kind: EvidenceKind): string {
  return EVIDENCE[kind].label;
}

export function makeEvidence(round: number, objectiveId: string, kind: EvidenceKind, tags?: string[]): EvidenceRecord {
  const meta = EVIDENCE[kind];
  return { objectiveId, round, kind, o: meta.o, w: meta.w, ...(tags && tags.length ? { tags } : {}) };
}

export interface ProgressUpdateInput {
  profileId: string;
  objective: ObjectiveDef;
  mission: MissionDef;
  evidence: EvidenceRecord[];
  now?: Date;
}

/**
 * Applies one completed mission to a progress record. All evidence in a mission
 * belongs to the same objective; the weekly review schedule advances once per
 * mission, while mastery uses every evidence record.
 */
export function applyEvidenceToProgress(
  existing: ProgressRecord | undefined,
  { profileId, objective, mission, evidence, now = new Date() }: ProgressUpdateInput,
): ProgressRecord {
  const nowIso = now.toISOString();
  let mastery = existing?.mastery ?? INITIAL_MASTERY;
  let evidenceCount = existing?.evidenceCount ?? 0;
  let independentCount = existing?.independentCount ?? 0;
  for (const ev of evidence) {
    mastery = clamp01(mastery + ALPHA * ev.w * (ev.o - mastery));
    evidenceCount += 1;
    if (ev.o === 1 && ev.w === 1) independentCount += 1;
  }
  const sessionCount = (existing?.sessionCount ?? 0) + 1;
  const previousPractice = existing?.lastPracticedAt ? new Date(existing.lastPracticedAt).getTime() : null;
  const gapDays = previousPractice ? (now.getTime() - previousPractice) / 86400000 : Infinity;
  const hasIndependent = evidence.some((ev) => ev.o === 1 && ev.w === 1);
  const qualifiesForTransfer =
    hasIndependent && (mission.difficulty === 3 || Boolean(mission.review && gapDays >= 7));
  const transferPassedAt = existing?.transferPassedAt ?? (qualifiesForTransfer ? nowIso : null);
  const level = determineLevel(mastery, evidenceCount, sessionCount, transferPassedAt);
  const highestLevel = maxLevel(existing?.highestLevel ?? "探索中", level);

  const allIndependent = evidence.length > 0 && evidence.every((ev) => ev.kind === "independent");
  const intervalIndexBefore = existing?.intervalIndex ?? 0;
  let intervalIndex: number;
  if (!existing?.nextReviewAt) {
    intervalIndex = 0;
  } else if (allIndependent) {
    intervalIndex = Math.min(intervalIndexBefore + 1, REVIEW_INTERVALS.length - 1);
  } else {
    intervalIndex = Math.max(intervalIndexBefore - 1, 0);
  }
  const nextReviewAt = new Date(now.getTime() + REVIEW_INTERVALS[intervalIndex] * 86400000).toISOString();
  const lastOutcome = evidence.length ? evidence[evidence.length - 1].o : (existing?.lastOutcome ?? 0);

  return {
    profileId,
    objectiveId: objective.id,
    subject: objective.subject as SubjectId,
    band: objective.band as Band,
    mastery: Number(mastery.toFixed(4)),
    evidenceCount,
    independentCount,
    sessionCount,
    level,
    highestLevel,
    transferPassedAt,
    intervalIndex,
    lastOutcome,
    lastPracticedAt: nowIso,
    nextReviewAt,
    updatedAt: nowIso,
  };
}

export interface AttemptMeta {
  hintsUsed: number;
  errors: number;
  startedAt: Date;
  completedAt?: Date;
  review?: boolean;
}

export function buildAttempt(
  profileId: string,
  mission: MissionDef,
  templateId: string,
  contentVersion: string,
  evidence: EvidenceRecord[],
  meta: AttemptMeta,
): AttemptRecord {
  const completedAt = meta.completedAt ?? new Date();
  const totalHints = meta.hintsUsed;
  const independent = evidence.length > 0 && evidence.every((e) => e.kind === "independent") && totalHints === 0;
  const errorTags = Array.from(new Set(evidence.flatMap((e) => e.tags ?? [])));
  return {
    id: crypto.randomUUID(),
    profileId,
    missionId: mission.id,
    templateId,
    contentVersion,
    startedAt: meta.startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    durationMs: Math.max(0, completedAt.getTime() - meta.startedAt.getTime()),
    difficulty: mission.difficulty,
    review: Boolean(meta.review),
    result: {
      completed: true,
      stars: 3,
      independent,
      hintsUsed: totalHints,
      errors: meta.errors,
    },
    evidence,
    errorTags,
  };
}

export function isReviewDue(progress: ProgressRecord, now = new Date()): boolean {
  if (!progress.nextReviewAt) return false;
  return new Date(progress.nextReviewAt).getTime() <= now.getTime();
}

export function nextReviewInDays(progress: ProgressRecord, now = new Date()): number | null {
  if (!progress.nextReviewAt) return null;
  return Math.ceil((new Date(progress.nextReviewAt).getTime() - now.getTime()) / 86400000);
}

export function masteryPercent(mastery: number): number {
  return Math.round(mastery * 100);
}

export function evidenceSummary(evidence: EvidenceRecord[]): { independent: number; corrected: number; hinted: number; notDone: number } {
  const out = { independent: 0, corrected: 0, hinted: 0, notDone: 0 };
  for (const e of evidence) out[e.kind] += 1;
  return out;
}

export function subjectObjectiveIds(subject: SubjectId): string[] {
  return Object.values(OBJECTIVES)
    .filter((o) => o.subject === subject)
    .map((o) => o.id);
}
