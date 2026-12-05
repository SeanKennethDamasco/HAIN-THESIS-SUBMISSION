import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { requireRole } from "../middleware/requireRole";

const source = fs.readFileSync(path.resolve(__dirname, "recipeImportCandidates.ts"), "utf8");
assert.match(source, /const readers = requireRole\(\["super_admin", "admin"\]\)/);
assert.match(source, /const promoters = requireRole\(\["super_admin"\]\)/);
assert.match(source, /router\.get\("\/", verifyToken, readers/);
assert.match(source, /router\.get\("\/:candidateId", verifyToken, readers/);
assert.match(source, /router\.post\("\/:candidateId\/corrections", verifyToken, readers/);
assert.match(source, /router\.post\("\/:candidateId\/reject", verifyToken, readers/);
assert.match(source, /router\.post\("\/:candidateId\/promote", verifyToken, promoters/);
// Exactly these write routes; nothing starts an import or edits a candidate directly.
assert.equal((source.match(/router\.(post|put|patch|delete)\(/g) ?? []).length, 3);
const check = (roles: string[], role: string | undefined) => {
  let status = 200; let passed = false;
  requireRole(roles)(role ? { user: { role } } as any : {} as any,
    { status(code: number) { status = code; return this; }, json() { return this; } } as any,
    () => { passed = true; });
  return { status, passed };
};
for (const roles of [["super_admin", "admin"], ["super_admin"]]) {
  assert.deepEqual(check(roles, undefined), { status: 403, passed: false });
  assert.deepEqual(check(roles, "moderator"), { status: 403, passed: false });
  assert.deepEqual(check(roles, "super_admin"), { status: 200, passed: true });
}
assert.deepEqual(check(["super_admin", "admin"], "admin"), { status: 200, passed: true });
assert.deepEqual(check(["super_admin"], "admin"), { status: 403, passed: false }, "an admin cannot promote");
console.log("Import candidate review authorization tests passed.");
