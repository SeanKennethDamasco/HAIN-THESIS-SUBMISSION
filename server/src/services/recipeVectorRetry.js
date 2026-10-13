export const recipeVectorRetryDelay = (attempts, baseDelay, maxDelay) =>
  Math.min(baseDelay * (2 ** Math.min(Math.max(Number(attempts) || 0, 0), 10)), maxDelay);
