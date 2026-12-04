import { z } from "zod";
import type { Purpose } from "../claude/claude.js";
import type { TokenCounts } from "../claude/prices.js";
import type { AttemptId } from "../reviews/attempt.js";
import type { Db } from "./open.js";
import { readSettings } from "./settings.js";

export interface ApiCall {
  at: Date;
  purpose: Purpose;
  attemptId: AttemptId | null;
  model: string;
  tokens: TokenCounts;
  costMicrousd: number;
}

export interface TodaysSpend {
  spentMicrousd: number;
  capMicrousd: number;
}

export function todaysSpend(db: Db, now: Date): TodaysSpend {
  return { spentMicrousd: spentTodayMicrousd(db, now), capMicrousd: Math.round(readSettings(db).dailyCap * 1_000_000) };
}

function spentTodayMicrousd(db: Db, now: Date): number {
  const localMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const total = db.prepare("select coalesce(sum(cost_microusd), 0) from api_call where at >= ?").pluck().get(localMidnight.getTime());
  return z.number().int().parse(total);
}

export function recordApiCalls(db: Db, calls: readonly ApiCall[]): void {
  const insert = db.prepare(
    `insert into api_call (at, attempt_id, purpose, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_microusd)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    for (const { at, attemptId, purpose, model, tokens, costMicrousd } of calls) {
      insert.run(at.getTime(), attemptId, purpose, model, tokens.input, tokens.output, tokens.cacheRead, tokens.cacheWrite, costMicrousd);
    }
  })();
}
