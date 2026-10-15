import assert from "node:assert/strict";
import { hasValidRecipeAutomationCronAuthorization } from "./recipeAutomationCronAuth";

const secret = "test-scheduler-token";

assert.equal(
  hasValidRecipeAutomationCronAuthorization("Bearer test-scheduler-token", secret),
  true,
);
assert.equal(
  hasValidRecipeAutomationCronAuthorization("Bearer wrong-token", secret),
  false,
);
assert.equal(hasValidRecipeAutomationCronAuthorization(undefined, secret), false);
assert.equal(hasValidRecipeAutomationCronAuthorization("Bearer test-scheduler-token", ""), false);
console.log("Recipe automation cron authorization tests passed.");
