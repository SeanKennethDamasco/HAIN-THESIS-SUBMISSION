import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { createAdminAdsRouter, type AdRow, type AdminRequest, type AdsCloudinary } from "./adminAds";
import { uploadErrors } from "./ads";

// Runs the ads router against an in-memory fake of feed_ads and a fake
// Cloudinary. No database, Cloudinary account, or network is used.
const RECIPE_ID = "22222222-2222-4222-8222-222222222222";

const createFakeDb = () => {
  const rows: AdRow[] = [];
  const statements: string[] = [];
  let nextId = 1;
  const query = async (sql: string, params: unknown[] = []) => {
    statements.push(sql);
    if (sql.startsWith("SELECT 1 FROM recipes")) {
      return { rows: params[0] === RECIPE_ID ? [{ "?column?": 1 }] : [], rowCount: params[0] === RECIPE_ID ? 1 : 0 };
    }
    if (sql.startsWith("INSERT INTO feed_ads")) {
      const columns = sql.match(/\(([^)]+)\) VALUES/)![1].split(", ");
      const row: AdRow = {
        ad_id: `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`,
        advertiser_name: "HAIN", cta_label: "Learn more", action_type: "plans", action_value: null,
        is_active: true, starts_at: null, ends_at: null, priority: 0, impressions: 0, clicks: 0,
        created_at: new Date().toISOString(),
      };
      columns.forEach((column, i) => (row[column] = params[i]));
      rows.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith("SELECT * FROM feed_ads WHERE ad_id")) {
      const found = rows.filter((row) => row.ad_id === params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql.startsWith("SELECT COUNT(*)::int AS total FROM feed_ads")) return { rows: [{ total: rows.length }], rowCount: 1 };
    if (sql.startsWith("SELECT * FROM feed_ads")) return { rows: [...rows], rowCount: rows.length };
    if (sql.startsWith("UPDATE feed_ads")) {
      const row = rows.find((r) => r.ad_id === params[0])!;
      const sets = sql.match(/SET (.+), updated_at/)![1].split(", ");
      sets.forEach((set, i) => (row[set.split(" = ")[0]] = params[i + 1]));
      return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith("DELETE FROM feed_ads")) {
      const index = rows.findIndex((r) => r.ad_id === params[0]);
      if (index < 0) return { rows: [], rowCount: 0 };
      const [removed] = rows.splice(index, 1);
      return { rows: [removed], rowCount: 1 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  return { query, rows, statements };
};

const createFakeCloudinary = () => {
  const uploads: { options: Record<string, unknown>; bytes: number }[] = [];
  const destroyed: string[] = [];
  return {
    uploads,
    destroyed,
    uploader: {
      upload_stream: (options: Record<string, unknown>, callback: (error: unknown, result: unknown) => void) => ({
        end: (buffer: Buffer) => {
          uploads.push({ options, bytes: buffer.length });
          callback(null, {
            secure_url: "https://res.cloudinary.com/demo/image/upload/v1/hain/ads/photo.jpg",
            public_id: "hain/ads/photo",
            width: 1200,
            height: 800,
          });
        },
      }),
      destroy: async (publicId: string) => {
        destroyed.push(publicId);
      },
    },
  };
};

const start = async (allow = true) => {
  const db = createFakeDb();
  const cloudinary = createFakeCloudinary();
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use(
    "/api/ads",
    createAdminAdsRouter({
      query: db.query,
      // Only the upload and delete calls are faked; the rest of the SDK is never reached here.
      cloudinary: cloudinary as unknown as AdsCloudinary,
      requireAdmin: (req, res, next) => {
        if (!allow) {
          res.status(403).json({ message: "You are not authorized to access this resource" });
          return;
        }
        (req as AdminRequest).user = { id: 7, role: "admin" };
        next();
      },
      getAdminId: (req) => req.user?.id ?? null,
    }),
    uploadErrors,
  );
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ads`;
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(base + path, init);
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { server, db, cloudinary, call, json };
};

const photoForm = (bytes: number, type = "image/jpeg") => {
  const form = new FormData();
  // Real JPEG leading bytes: the server checks the file itself, not the declared type.
  const content = Buffer.alloc(bytes, 1);
  Buffer.from([0xff, 0xd8, 0xff]).copy(content);
  form.append("file", new Blob([content], { type }), "photo.jpg");
  return form;
};

const run = async () => {
  const { server, db, cloudinary, call, json } = await start();
  const image_url = "https://res.cloudinary.com/demo/image/upload/v1/hain/ads/photo.jpg";

  // Empty list, and invalid status filter.
  assert.deepEqual(await call("?status=all"), { status: 200, body: { ads: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } } });
  assert.equal((await call("?status=everything")).status, 400);

  // Photo upload goes to Cloudinary hain/ads with the app's resize settings.
  {
    const res = await call("/image", { method: "POST", body: photoForm(50_000) });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { url: image_url, public_id: "hain/ads/photo", width: 1200, height: 800 });
    assert.equal(cloudinary.uploads[0].options.folder, "hain/ads");
    assert.equal(cloudinary.uploads[0].bytes, 50_000);
  }

  // Upload errors: no file, not an image, over 10 MB → readable 400s, nothing uploaded.
  {
    const before = cloudinary.uploads.length;
    assert.equal((await call("/image", { method: "POST", body: new FormData() })).status, 400);
    const notImage = await call("/image", { method: "POST", body: photoForm(100, "application/pdf") });
    assert.deepEqual(notImage, { status: 400, body: { error: "Only image files are allowed." } });
    const tooBig = await call("/image", { method: "POST", body: photoForm(10 * 1024 * 1024 + 1) });
    assert.deepEqual(tooBig, { status: 400, body: { error: "Image must be 10 MB or smaller." } });
    assert.equal(cloudinary.uploads.length, before);
  }

  // Create: validation messages match the app server's.
  assert.deepEqual((await call("", json("POST", { image_url }))).body, { error: "Title is required (up to 60 characters)." });
  assert.equal((await call("", json("POST", { title: "Hi", image_url: "http://insecure.example/a.jpg" }))).status, 400);
  assert.equal((await call("", json("POST", { title: "Hi", image_url, action_type: "plans", action_value: "gold" }))).status, 400);
  assert.equal((await call("", json("POST", { title: "Hi", image_url, action_type: "url", action_value: "http://x.example" }))).status, 400);
  assert.deepEqual(
    (await call("", json("POST", { title: "Hi", image_url, action_type: "recipe", action_value: "33333333-3333-4333-8333-333333333333" }))).body,
    { error: "That recipe_id doesn't exist." },
  );
  assert.equal((await call("", json("POST", { title: "Hi", image_url, starts_at: "2026-11-02T00:00:00Z", ends_at: "2026-11-01T00:00:00Z" }))).status, 400);
  assert.equal((await call("", json("POST", { title: "Hi", image_url, priority: 101 }))).status, 400);
  assert.equal(db.rows.length, 0);

  // Create: success; text cleaned and capped; admin id (an integer) is not a UUID so created_by is null.
  let adId: string;
  {
    const res = await call("", json("POST", {
      title: `  Try   HAIN Basic ${"x".repeat(80)}`,
      body: "Ad-free recipes.",
      image_url,
      image_public_id: "hain/ads/photo",
      badge: "PROMO",
      price_text: "₱99/mo",
      action_type: "plans",
      action_value: "basic",
      priority: 5,
    }));
    assert.equal(res.status, 201);
    adId = res.body.ad.ad_id;
    assert.equal(res.body.ad.title.length, 60);
    assert.ok(res.body.ad.title.startsWith("Try HAIN Basic"));
    assert.equal(res.body.ad.created_by, null);
    assert.equal(res.body.ad.status, "live");
    assert.equal(res.body.ad.ctr, 0);
  }

  // Recipe action with an existing recipe is accepted.
  assert.equal((await call("", json("POST", { title: "Cook this", image_url, action_type: "recipe", action_value: RECIPE_ID }))).status, 201);

  // Statuses and CTR come from the row.
  {
    db.rows[0].impressions = 200;
    db.rows[0].clicks = 7;
    const list = await call("?status=all");
    const ad = list.body.ads.find((a: AdRow) => a.ad_id === adId);
    assert.equal(ad.ctr, 3.5);
    db.rows[0].starts_at = new Date(Date.now() + 86_400_000).toISOString();
    assert.equal((await call("?status=all")).body.ads.find((a: AdRow) => a.ad_id === adId).status, "scheduled");
    db.rows[0].starts_at = null;
  }

  // Edit, toggle inactive, and partial-update validation against the existing row.
  {
    const edited = await call(`/${adId}`, json("PATCH", { title: "New headline" }));
    assert.equal(edited.body.ad.title, "New headline");
    const toggled = await call(`/${adId}`, json("PATCH", { is_active: false }));
    assert.equal(toggled.body.ad.status, "inactive");
    assert.equal((await call(`/${adId}`, json("PATCH", { ends_at: "2000-01-01T00:00:00Z", starts_at: "2001-01-01T00:00:00Z" }))).status, 400);
    assert.equal((await call(`/${adId}`, json("PATCH", {}))).status, 200);
    assert.equal((await call("/not-a-uuid", json("PATCH", { title: "x" }))).status, 404);
    assert.equal((await call("/44444444-4444-4444-8444-444444444444", json("PATCH", { title: "x" }))).status, 404);
  }

  // Delete removes the row and its Cloudinary photo.
  {
    const res = await call(`/${adId}`, { method: "DELETE" });
    assert.deepEqual(res, { status: 200, body: { deleted: adId } });
    assert.deepEqual(cloudinary.destroyed, ["hain/ads/photo"]);
    assert.equal((await call(`/${adId}`, { method: "DELETE" })).status, 404);
  }

  // Only parameterized SQL reaches the database (no request values inlined).
  assert.ok(db.statements.every((sql) => !sql.includes("New headline") && !sql.includes("PROMO")));

  await new Promise<void>((resolve) => server.close(() => resolve()));

  // Admin login is required: a rejected admin never reaches the database.
  {
    const blocked = await start(false);
    assert.equal((await blocked.call("?status=all")).status, 403);
    assert.equal(blocked.db.statements.length, 0);
    await new Promise<void>((resolve) => blocked.server.close(() => resolve()));
  }

  console.log("Admin ads route tests passed.");
};

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
