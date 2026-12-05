import assert from "node:assert/strict";
import { reportSanctionAction } from "./reportSanction";

assert.equal(reportSanctionAction("post", "temporary_suspend_posting"), "suspend");
assert.equal(reportSanctionAction("user", "restrict_profile"), "suspend");
assert.equal(reportSanctionAction("post", "permanent_ban_posting"), "ban");
assert.equal(reportSanctionAction("comment", "ban_user_from_commenting"), "ban");
assert.equal(reportSanctionAction("user", "ban_user"), "ban");
assert.equal(reportSanctionAction("recipe", "remove_recipe"), null);
assert.equal(reportSanctionAction("comment", "remove_comment"), null);
assert.equal(reportSanctionAction("post", "dismissed"), null);

console.log("report sanction mapping tests passed (account restrictions are explicit and typed by report resolution)");
