import test from "node:test";
import assert from "node:assert/strict";
import { isAccountSanctionResolution, verifyReportSanctionResponse } from "./reportDecision.ts";

for (const [resolution, action, status] of [
  ["temporary_suspend_posting", "suspend", "suspended"], ["restrict_profile", "suspend", "suspended"],
  ["permanent_ban_posting", "ban", "banned"], ["ban_user_from_commenting", "ban", "banned"], ["ban_user", "ban", "banned"],
]) {
  test(`${resolution} requires a matching server-confirmed account sanction`, () => {
    assert.equal(isAccountSanctionResolution(resolution), true);
    assert.doesNotThrow(() => verifyReportSanctionResponse(resolution, { accountRestriction: { scope: "account", action, status } }));
    for (const response of [null, {}, { accountRestriction: { scope: "posting", action, status } }, { accountRestriction: { scope: "account", action, status: "active" } }]) {
      assert.throws(() => verifyReportSanctionResponse(resolution, response), /did not confirm/);
    }
  });
}
test("ordinary report decisions retain their existing contract", () => {
  for (const resolution of ["dismissed", "warning_issued", "content_removed", "remove_comment", "keep_recipe", "remove_recipe"]) {
    assert.equal(isAccountSanctionResolution(resolution), false);
    assert.doesNotThrow(() => verifyReportSanctionResponse(resolution, { report: { status: "resolved" } }));
  }
});
