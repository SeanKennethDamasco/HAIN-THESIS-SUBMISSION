import { timingSafeEqual } from "node:crypto";

const expectedAuthorization = (secret: string) => `Bearer ${secret}`;

/**
 * Validates the credential used by the external scheduler. Keeping this
 * separate from admin JWT authentication prevents the scheduler from needing
 * a user session or a super-admin credential.
 */
export const hasValidRecipeAutomationCronAuthorization = (
  authorization: string | undefined,
  secret = process.env.RECIPE_AUTOMATION_CRON_TOKEN,
) => {
  if (!secret || !authorization) return false;

  const expected = Buffer.from(expectedAuthorization(secret));
  const received = Buffer.from(authorization);
  return expected.length === received.length && timingSafeEqual(expected, received);
};
