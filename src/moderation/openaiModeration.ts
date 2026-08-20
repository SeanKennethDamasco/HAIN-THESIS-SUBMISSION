import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

export interface OpenAIModerationResult {
  flagged: boolean;
  categoryScores: Record<string, number>;
  maxScore: number;
  maxCategory: string | null;
  raw: unknown;
}

export const moderateText = async (
  text: string,
): Promise<OpenAIModerationResult> => {
  const response = await client.moderations.create({
    model: "omni-moderation-latest",
    input: text,
  });

  const result = response.results[0];
  const categoryScores = result?.category_scores
    ? (result.category_scores as unknown as Record<string, number>)
    : {};
  const entries = Object.entries(categoryScores);
  const [maxCategory, maxScore] = entries.reduce<[string | null, number]>(
    (current, entry) => (entry[1] > current[1] ? entry : current),
    [null, 0],
  );

  return {
    flagged: Boolean(result?.flagged),
    categoryScores,
    maxScore,
    maxCategory,
    raw: response,
  };
};
