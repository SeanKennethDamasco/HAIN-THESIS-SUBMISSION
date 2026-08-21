import OpenAI from "openai";

let client: OpenAI | null = null;

const getOpenAIClient = () => {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  if (!client) {
    client = new OpenAI({ apiKey });
  }

  return client;
};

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
  const response = await getOpenAIClient().moderations.create({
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
