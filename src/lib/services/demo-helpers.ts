import type { DB } from "../db";
import { addRound as addRoundService, type RoundCreateInput, type ScheduleInput } from "./events";
import type { RoundItem } from "../types";

/** Adds a round with an optional initial schedule (used by the demo seed). */
export function addRoundWithSchedule(
  _db: DB,
  userId: string,
  applicationId: string,
  input: Omit<RoundCreateInput, "schedule">,
  schedule: ScheduleInput | null,
  now: Date = new Date(),
): RoundItem {
  return addRoundService(userId, applicationId, { ...input, schedule }, now, _db);
}
