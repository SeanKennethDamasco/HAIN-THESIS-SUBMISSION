import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("desired recipe policy paths proxy to Render before the SPA fallback", async () => {
  const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  const rewrites = config.rewrites;
  const policyRules = rewrites.filter((rule) => rule.source.startsWith("/api/recipe-desired-policy"));
  assert.deepEqual(policyRules.map(({ source, destination }) => [source, destination]), [
    ["/api/recipe-desired-policy", "https://hain-admin-server.onrender.com/api/recipe-desired-policy"],
    ["/api/recipe-desired-policy/", "https://hain-admin-server.onrender.com/api/recipe-desired-policy/"],
    ["/api/recipe-desired-policy/:path*", "https://hain-admin-server.onrender.com/api/recipe-desired-policy/:path*"],
  ]);
  const firstPolicyRule = rewrites.indexOf(policyRules[0]);
  const apiWildcard = rewrites.findIndex(({ source }) => source === "/api/:path*");
  const spaFallback = rewrites.findIndex(({ source }) => source === "/(.*)");
  assert.ok(firstPolicyRule < apiWildcard && apiWildcard < spaFallback, "policy API is routed before generic API and SPA rewrites");
});
