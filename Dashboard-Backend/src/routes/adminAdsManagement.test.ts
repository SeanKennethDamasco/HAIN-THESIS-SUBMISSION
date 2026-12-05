// Image ad listing, lifecycle, archive compatibility, and authorization with a recording
// fake database and fake Cloudinary. No database, storage account, or network is used.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import express from "express";
import { createAdminAdsRouter, type AdminAdsRouterDeps, type AdminRequest, type AdRow } from "./adminAds";
import { createAdRateLimit } from "./ads";

const IMAGE_URL = "https://res.cloudinary.com/demo/image/upload/v1/hain/ads/photo.jpg";
const AD_ID = "00000000-0000-4000-8000-000000000001";
const baseRow: AdRow = { ad_id: AD_ID, title: "Ad", image_url: IMAGE_URL, image_public_id: "hain/ads/photo", is_active: false, starts_at: null, ends_at: null, priority: 0, impressions: 0, clicks: 0, archived_at: null };
type Options = { archiveReady?: boolean; row?: AdRow; total?: number; allow?: boolean; rateLimits?: AdminAdsRouterDeps["rateLimits"] };

const start = async (options: Options = {}) => {
  const statements: { sql: string; params: unknown[] }[] = [];
  const destroyed: string[] = [];
  const uploads: unknown[] = [];
  const row: AdRow = { ...baseRow, ...options.row };
  const query = async (sql: string, params: unknown[] = []) => {
    statements.push({ sql, params });
    if (sql.startsWith("SELECT COUNT")) return { rows: [{ total: options.total ?? 1 }], rowCount: 1 };
    if (sql.startsWith("SELECT * FROM feed_ads WHERE ad_id")) return { rows: params[0] === AD_ID ? [row] : [], rowCount: params[0] === AD_ID ? 1 : 0 };
    if (sql.startsWith("SELECT * FROM feed_ads")) return { rows: [row], rowCount: 1 };
    if (sql.startsWith("UPDATE feed_ads")) {
      if (params[0] !== AD_ID) return { rows: [], rowCount: 0 };
      const updated: AdRow = { ...row };
      if (/archived_at = NOW\(\)/.test(sql)) { updated.archived_at = "2026-11-02T00:00:00Z"; updated.is_active = false; }
      else if (/archived_at = NULL/.test(sql)) updated.archived_at = null;
      else sql.match(/SET (.+), updated_at/)![1].split(", ").forEach((set, i) => { updated[set.split(" = ")[0]] = params[i + 1]; });
      return { rows: [updated], rowCount: 1 };
    }
    if (sql.startsWith("INSERT INTO feed_ads")) {
      const created: AdRow = { ...baseRow };
      sql.match(/\(([^)]+)\) VALUES/)![1].split(", ").forEach((column, i) => { created[column] = params[i]; });
      return { rows: [created], rowCount: 1 };
    }
    if (sql.startsWith("DELETE FROM feed_ads")) return { rows: [{ ...row }], rowCount: 1 };
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  const cloudinary = {
    config: () => ({}),
    uploader: {
      destroy: async (id: string) => { destroyed.push(id); },
      upload_stream: (_opts: unknown, callback: (e: unknown, r: unknown) => void) => ({ end: () => { uploads.push(1); callback(null, { secure_url: IMAGE_URL, public_id: "hain/ads/photo", width: 1, height: 1 }); } }),
    },
  };
  const app = express();
  app.use(express.json());
  app.use("/api/ads", createAdminAdsRouter({
    query,
    cloudinary,
    requireAdmin: (req, res, next) => { if (options.allow === false) { res.status(403).json({ message: "Forbidden" }); return; } (req as AdminRequest).user = { id: 7 }; next(); },
    archive: { columnsReady: async () => options.archiveReady ?? true },
    rateLimits: options.rateLimits,
  }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ads`;
  const call = async (url: string, method = "GET", body?: unknown) => {
    const res = await fetch(base + url, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const upload = async (content: Buffer, type: string) => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(content)], { type }), "file");
    const res = await fetch(`${base}/image`, { method: "POST", body: form });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { call, upload, statements, destroyed, uploads, stop: () => new Promise<void>((resolve) => server.close(() => resolve())) };
};

const listSql = (t: { statements: { sql: string; params: unknown[] }[] }) => t.statements.find((s) => s.sql.startsWith("SELECT * FROM feed_ads") && /LIMIT/.test(s.sql))!;

const run = async () => {
  // Filters, search, sort, and pagination are server-side and use stable sorting.
  {
    const t = await start({ total: 45 });
    const res = await t.call("?status=live&search=100%25_off&sort=priority&page=3&limit=10");
    assert.deepEqual(res.body.pagination, { page: 3, limit: 10, total: 45, totalPages: 5 });
    const { sql, params } = listSql(t);
    assert.match(sql, /is_active AND \(starts_at/);
    assert.match(sql, /archived_at IS NULL/);
    assert.match(sql, /ORDER BY priority DESC, created_at DESC, ad_id DESC/);
    assert.deepEqual(params, ["%100\\%\\_off%", 10, 20]);
    assert.doesNotMatch(sql, /media_type|video_/);
    const count = t.statements.find((s) => s.sql.startsWith("SELECT COUNT"))!;
    assert.deepEqual(count.params, ["%100\\%\\_off%"]);
    await t.stop();
  }
  {
    const t = await start();
    for (const query of ["status=bogus", "media_type=video", "sort=evil", "sort=title;DROP", "page=0", "page=abc", "limit=0", "limit=101", "page=1&page=2"]) {
      t.statements.length = 0;
      assert.equal((await t.call(`?${query}`)).status, 400, query);
      assert.equal(t.statements.length, 0, `${query} must not query`);
    }
    await t.stop();
  }
  // Without migration 028, ordinary ad listing remains available and archive-only controls fail clearly.
  {
    const t = await start({ archiveReady: false });
    assert.equal((await t.call("?status=all")).status, 200);
    assert.equal((await t.call("/capabilities")).body.archive.available, false);
    assert.equal((await t.call("?status=archived")).body.ads.length, 0);
    assert.equal((await t.call(`/${AD_ID}/archive`, "POST")).status, 409);
    await t.stop();
  }
  // Archiving switches off the ad; restoring leaves it inactive.
  {
    const t = await start({ row: { is_active: true } });
    const archived = await t.call(`/${AD_ID}/archive`, "POST");
    assert.deepEqual([archived.body.ad.status, archived.body.ad.is_active], ["archived", false]);
    assert.equal((await t.call("/44444444-4444-4444-8444-444444444444/archive", "POST")).status, 404);
    assert.equal((await t.call("/not-a-uuid/archive", "POST")).status, 404);
    await t.stop();
    const restored = await start({ row: { is_active: false, archived_at: "2026-11-01T00:00:00Z" } });
    assert.equal((await restored.call(`/${AD_ID}`, "PATCH", { is_active: true })).status, 400);
    const back = await restored.call(`/${AD_ID}/unarchive`, "POST");
    assert.deepEqual([back.body.ad.status, back.body.ad.is_active], ["inactive", false]);
    await restored.stop();
  }
  // Image uploads are checked by file bytes, not the browser MIME declaration.
  {
    const t = await start();
    assert.equal((await t.upload(Buffer.from("<svg onload=alert(1)></svg>"), "image/jpeg")).status, 400);
    assert.equal((await t.upload(Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]), "image/png")).status, 400);
    assert.equal(t.uploads.length, 0);
    assert.equal((await t.upload(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg")).status, 200);
    assert.equal(t.uploads.length, 1);
    assert.equal((await t.call("", "POST", { media_type: "video", title: "Retired format" })).status, 400);
    await t.stop();
  }
  // Existing retired-format rows cannot be reactivated, and response metadata is not surfaced.
  {
    const t = await start({ row: { media_type: "video", video_url: "https://x.test/retired.mp4", video_public_id: "retired" } });
    const listed = await t.call("?status=all");
    assert.equal(listed.body.ads[0].video_url, undefined);
    assert.equal((await t.call(`/${AD_ID}`, "PATCH", { is_active: true })).status, 409);
    assert.equal((await t.call(`/${AD_ID}`, "PATCH", { is_active: false })).status, 200);
    await t.stop();
  }
  // Image URLs, ad creation, and admin authorization remain guarded.
  {
    const t = await start();
    for (const url of ["https://x.test/a.mp4", "https://x.test/a.MOV?x=1", "https://x.test/a.webm#t"]) {
      assert.equal((await t.call("", "POST", { title: "Hi", image_url: url })).status, 400);
      assert.equal((await t.call(`/${AD_ID}`, "PATCH", { image_url: url })).status, 400);
    }
    assert.equal((await t.call("", "POST", { title: "Photo ad", image_url: IMAGE_URL })).status, 201);
    assert.equal((await t.call(`/${AD_ID}`, "PATCH", { title: "Updated" })).status, 200);
    await t.stop();
    const forbidden = await start({ allow: false });
    for (const [url, method] of [["", "GET"], ["", "POST"], ["/capabilities", "GET"], ["/video/upload-signature", "POST"], [`/${AD_ID}`, "PATCH"], [`/${AD_ID}`, "DELETE"], [`/${AD_ID}/archive`, "POST"], [`/${AD_ID}/unarchive`, "POST"], ["/image", "POST"]]) {
      assert.equal((await forbidden.call(url, method, method === "GET" ? undefined : {})).status, 403, `${method} ${url}`);
    }
    assert.equal(forbidden.statements.length, 0);
    await forbidden.stop();
  }
  // Upload and write limits remain endpoint-specific; reads are not limited with writes.
  {
    const t = await start({ rateLimits: { upload: createAdRateLimit(2, "Too many uploads."), write: createAdRateLimit(4, "Too many changes.") } });
    assert.equal((await t.upload(Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg")).status, 200);
    assert.equal((await t.upload(Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg")).status, 200);
    assert.equal((await t.upload(Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg")).status, 429);
    assert.equal((await t.call(`/${AD_ID}`, "PATCH", { title: "one" })).status, 200);
    assert.equal((await t.call(`/${AD_ID}`, "PATCH", { title: "two" })).status, 429);
    for (let i = 0; i < 8; i += 1) assert.equal((await t.call("?status=all")).status, 200);
    await t.stop();
  }
  const migration = fs.readFileSync(path.resolve(__dirname, "../../sql/028_feed_ads_archive.sql"), "utf8").replace(/--.*$/gm, "");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ/);
  assert.doesNotMatch(migration, /\bUPDATE\b|\bDELETE\b|\bDROP\b|NOT NULL/i);
  console.log("Ads management tests passed.");
};

run().then(() => process.exit(process.exitCode ?? 0)).catch((error) => { console.error(error); process.exit(1); });
