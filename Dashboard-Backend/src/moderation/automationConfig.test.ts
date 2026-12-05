import assert from "node:assert/strict";
import { test } from "node:test";
import { getAutomationSetting, startAutomationIfEnabled } from "./automationConfig";

test("automatic moderation is disabled when unset or false", () => {
  assert.equal(getAutomationSetting(undefined), "disabled");
  assert.equal(getAutomationSetting("false"), "disabled");
});

test("automatic moderation enables only for explicit true", () => {
  assert.equal(getAutomationSetting("TRUE"), "enabled");
});

test("invalid values fail closed", () => {
  assert.equal(getAutomationSetting("yes"), "invalid");
});

test("only an explicit true invokes the injected poller starter", () => {
  let starts = 0;
  for (const value of [undefined, "false", "no"]) {
    startAutomationIfEnabled(value, () => { starts += 1; });
  }
  assert.equal(starts, 0);
  assert.equal(startAutomationIfEnabled("true", () => { starts += 1; }), "enabled");
  assert.equal(starts, 1);
});
