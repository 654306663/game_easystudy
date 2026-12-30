import type { MissionDef } from "../core/types";
import { modules as chinese } from "./chinese";
import { modules as math } from "./math";
import { modules as fractions } from "./fraction-pizza";
import { modules as english } from "./english";
import { modules as science } from "./science";
import type { GameModule } from "./kit";

/**
 * Registry of every playable template. Each subject file exports its own
 * `GameModule[]`; the lead-owned fraction module is registered alongside them.
 */
export const GAME_MODULES: Record<string, GameModule> = Object.fromEntries(
  [...chinese, ...math, ...fractions, ...english, ...science].map((m) => [m.templateId, m]),
);

export const ALL_MISSIONS: MissionDef[] = Object.values(GAME_MODULES)
  .flatMap((m) => m.missions)
  .sort((a, b) => a.templateId.localeCompare(b.templateId) || a.difficulty - b.difficulty);

export function getMissions(templateId: string): MissionDef[] {
  return (GAME_MODULES[templateId]?.missions ?? []).slice().sort((a, b) => a.difficulty - b.difficulty);
}
