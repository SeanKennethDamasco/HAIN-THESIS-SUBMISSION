import type { Pool, PoolClient } from "pg";
import pool from "../db/neon";
import { moderateText } from "./openaiModeration";

export const MODERATION_SAFE_THRESHOLD = 0.3;
export const MODERATION_UNSAFE_THRESHOLD = 0.7;

export type ModerationDecision = "SAFE" | "UNCERTAIN" | "UNSAFE";
export type ModerationLayer = "banned_words" | "openai" | "openai_error";

type Queryable = Pool | PoolClient;

export interface ContentClassification {
  decision: ModerationDecision;
  layer: ModerationLayer;
  matchedWords: string[];
  severity?: string | null;
  flagged?: boolean;
  categoryScores?: Record<string, number>;
  maxScore?: number;
  maxCategory?: string | null;
  error?: string | null;
}

const getHighestSeverity = (severities: string[]) => {
  if (severities.includes("severe")) return "severe";
  if (severities.includes("moderate")) return "moderate";
  return "mild";
};

export const getBannedWordMatches = async (
  text: string,
  executor: Queryable = pool,
) => {
  const wordsResult = await executor.query(
    "SELECT word, severity FROM banned_words ORDER BY LENGTH(word) DESC",
  );
  const lower = text.toLowerCase();
  const matches = wordsResult.rows.filter((row) =>
    lower.includes(String(row.word).toLowerCase()),
  );

  return matches.map((row) => ({
    word: String(row.word),
    severity: String(row.severity ?? "moderate"),
  }));
};

export const classifyContent = async (
  text: string,
  executor: Queryable = pool,
): Promise<ContentClassification> => {
  const matches = await getBannedWordMatches(text, executor);

  if (matches.length > 0) {
    return {
      decision: "UNSAFE",
      layer: "banned_words",
      matchedWords: matches.map((match) => match.word),
      severity: getHighestSeverity(matches.map((match) => match.severity)),
      maxScore: 1,
      maxCategory: "banned_words",
    };
  }

  try {
    const moderation = await moderateText(text);
    const maxScore = moderation.maxScore;
    const decision =
      maxScore < MODERATION_SAFE_THRESHOLD
        ? "SAFE"
        : maxScore > MODERATION_UNSAFE_THRESHOLD
          ? "UNSAFE"
          : "UNCERTAIN";

    return {
      decision,
      layer: "openai",
      matchedWords: [],
      flagged: moderation.flagged,
      categoryScores: moderation.categoryScores,
      maxScore,
      maxCategory: moderation.maxCategory,
    };
  } catch (error) {
    return {
      decision: "UNCERTAIN",
      layer: "openai_error",
      matchedWords: [],
      error: error instanceof Error ? error.message : "OpenAI moderation failed",
    };
  }
};
