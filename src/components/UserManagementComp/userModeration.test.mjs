import test from "node:test";
import assert from "node:assert/strict";
import { createModerationSubmitter, restorationAction } from "./userModeration.ts";

for (const [action, status] of [["ban", "banned"], ["suspend", "suspended"], ["unban", "active"], ["unsuspend", "active"]]) {
  test(`${action} is passed to the request and returns the server status`, async () => {
    const submit = createModerationSubmitter();
    const calls = [];
    const result = await submit(action, async (received) => { calls.push(received); return status; });
    assert.deepEqual(calls, [action]);
    assert.deepEqual(result, { kind: "success", status });
  });
}

test("restoration selects unsuspend for suspended users", () => {
  assert.equal(restorationAction("suspended"), "unsuspend");
  assert.equal(restorationAction("banned"), "unban");
});

test("concurrent submissions are blocked until the request finishes", async () => {
  const submit = createModerationSubmitter();
  let resolve;
  let calls = 0;
  const first = submit("ban", () => { calls++; return new Promise((done) => { resolve = done; }); });
  assert.deepEqual(await submit("ban", async () => { calls++; return "banned"; }), { kind: "busy" });
  assert.equal(calls, 1);
  resolve("banned");
  assert.deepEqual(await first, { kind: "success", status: "banned" });
});

test("failure is propagated, allows retry, and does not invent a status", async () => {
  const submit = createModerationSubmitter();
  await assert.rejects(submit("suspend", async () => { throw new Error("Network failed"); }), /Network failed/);
  await assert.rejects(submit("suspend", async () => undefined), /did not confirm/);
  assert.deepEqual(await submit("suspend", async () => "suspended"), { kind: "success", status: "suspended" });
});

test("response status is taken from the server, not inferred from the action", async () => {
  const submit = createModerationSubmitter();
  assert.deepEqual(await submit("ban", async () => "active"), { kind: "success", status: "active" });
});
