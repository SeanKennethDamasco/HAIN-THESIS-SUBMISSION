import path from "path";
import { fileURLToPath } from "url";
import PDFDocument from "pdfkit";

/**
 * "Download your data" as a PDF report, laid out like the admin dashboard's
 * exports: header with the HAIN logo, a summary page (details, executive
 * summary, stat cards, charts, overview table), trend charts for the last
 * 30 days, then one section per category with its records.
 *
 * Input is buildDataExport()'s result (services/dataExport.js), so the PDF
 * shows exactly the categories the user picked. Long lists are cut to
 * TABLE_LIMIT rows; the JSON export keeps everything.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(here, "../../assets");
const FONTS = {
  regular: path.join(ASSETS, "fonts/Montserrat_400Regular.ttf"),
  semibold: path.join(ASSETS, "fonts/Montserrat_600SemiBold.ttf"),
  bold: path.join(ASSETS, "fonts/Montserrat_700Bold.ttf"),
};
const LOGO = path.join(ASSETS, "hain_logo.png");

const TZ = "Asia/Manila";
const TABLE_LIMIT = 100;
const TREND_DAYS = 30;

// A4, in points.
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 50;
const RIGHT = PAGE_W - 50;
const WIDTH = RIGHT - LEFT;
const CONTENT_TOP = 96;
const CONTENT_BOTTOM = 768;

const C = {
  green: "#194132",
  text: "#1f2933",
  muted: "#6b7280",
  faint: "#9ca3af",
  card: "#f4f7fa",
  zebra: "#f6f8fa",
  border: "#d9dde3",
  lightHead: "#e8eaed",
  grid: "#e3e7ec",
};
const STAT_COLORS = ["#1f5c3f", "#0e7490", "#c2570c", "#1d4ed8"];
const PALETTE = ["#194132", "#c2570c", "#0e7490", "#1d4ed8", "#a16207", "#7c3aed", "#be123c", "#4d7c0f"];
const LINE_COLORS = ["#0f766e", "#2563eb", "#c2570c", "#16a34a", "#7c3aed", "#be123c"];

// ─── Formatting ──────────────────────────────────────────────────────────────

const dateTimeFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
});
const dateFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" });
const keyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

const toDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const fmtDate = (v) => (toDate(v) ? dateFmt.format(toDate(v)) : "—");
const fmtDateTime = (v) => (toDate(v) ? dateTimeFmt.format(toDate(v)) : "—");
const dayKey = (v) => (toDate(v) ? keyFmt.format(toDate(v)) : null);
const num = (n) => Number(n || 0).toLocaleString("en-US");
const peso = (n) => `₱${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const yesNo = (b) => (b ? "Yes" : "No");
const titleCase = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase()) || "—";
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const pct = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** Any stored value as readable text: arrays joined, objects as "key: value". */
function show(value) {
  if (value == null || value === "") return "—";
  if (value instanceof Date) return fmtDate(value);
  if (typeof value === "boolean") return yesNo(value);
  if (Array.isArray(value)) return value.length ? value.map(show).join(", ") : "—";
  if (typeof value === "object") {
    const parts = Object.entries(value)
      .filter(([, v]) => v != null && v !== "" && v !== false && !(Array.isArray(v) && !v.length))
      .map(([k, v]) => (v === true ? titleCase(k) : `${titleCase(k)}: ${show(v)}`));
    return parts.length ? parts.join(", ") : "—";
  }
  return String(value);
}

const count = (list, test) => (Array.isArray(list) ? list.filter(test).length : 0);
const sum = (list, pick) => (Array.isArray(list) ? list.reduce((n, x) => n + (Number(pick(x)) || 0), 0) : 0);

/** Counts by a field, largest first, e.g. posts by status. */
function groupCounts(list, pick) {
  const map = new Map();
  for (const item of list ?? []) {
    const k = titleCase(pick(item) || "Other");
    map.set(k, (map.get(k) ?? 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
}

const latest = (list, limit = TABLE_LIMIT) => (Array.isArray(list) ? list.slice(0, limit) : []);

// ─── What each category shows ────────────────────────────────────────────────
//
// Each returns:
//   stat     — the headline number for the cards on page 1
//   phrase   — for the executive summary ("12 posts")
//   metrics  — [label, value] rows (overview table + the section's first table)
//   pies     — chart candidates for page 1
//   trends   — [{ label, dates }] for the 30-day line charts
//   tables   — record lists for the section

const SECTIONS = {
  profile(user) {
    if (!user) return { metrics: [["Account", "Not found"]], tables: [] };
    const name = user.display_name || [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username;
    return {
      metrics: [
        ["Plan", titleCase(user.subscription_tier || "free")],
        ["Member since", fmtDate(user.created_at)],
        ["Last login", fmtDate(user.last_login_at)],
      ],
      tables: [
        {
          title: "Account Details",
          columns: [{ label: "Field", width: 0.32 }, { label: "Value", width: 0.68 }],
          rows: [
            ["Name", name],
            ["Username", user.username ? `@${user.username}` : "—"],
            ["Email", user.email],
            ["Email verified", user.email_verified_at ? fmtDate(user.email_verified_at) : "No"],
            ["Gender", user.gender ? titleCase(user.gender) : "—"],
            ["Birthday", fmtDate(user.date_of_birth)],
            ["Address", show(user.address)],
            ["Bio", show(user.bio)],
            ["Language", user.preferred_language ? titleCase(user.preferred_language) : "—"],
            ["Private account", yesNo(user.follow_requests_required)],
            ["Plan", titleCase(user.subscription_tier || "free")],
            ["Plan expires", user.subscription_expires_at ? fmtDate(user.subscription_expires_at) : "—"],
            ["Member since", fmtDateTime(user.created_at)],
            ["Last login", fmtDateTime(user.last_login_at)],
          ].map(([k, v]) => [k, show(v)]),
        },
        {
          title: "Food Preferences",
          columns: [{ label: "Preference", width: 0.32 }, { label: "Value", width: 0.68 }],
          rows: [
            ["Allergens", show(user.allergens?.length ? user.allergens : user.allergen_profile)],
            ["Dietary restrictions", show(user.dietary_restrictions)],
            ["Disliked foods", show(user.disliked_foods)],
            ["Food preferences", show(user.food_preferences)],
            ["Interests", show(user.interests)],
          ],
        },
      ],
    };
  },

  posts(posts = []) {
    // Older rows store the status in capitals ("APPROVED").
    const statusOf = (p) => String(p.status ?? "").toLowerCase();
    const status = (s) => count(posts, (p) => statusOf(p) === s);
    const rejected = count(posts, (p) => /reject|revision/.test(statusOf(p)));
    return {
      stat: { label: "Posts", value: num(posts.length) },
      phrase: plural(posts.length, "post"),
      metrics: [
        ["Total posts", num(posts.length)],
        ["Recipes", num(count(posts, (p) => p.post_type === "recipe"))],
        ["Approved", num(status("approved"))],
        ["Pending review", num(status("pending"))],
        ["Rejected or needs revision", num(rejected)],
        ["Likes received", num(sum(posts, (p) => p.likes_count))],
        ["Comments received", num(sum(posts, (p) => p.comments_count))],
      ],
      pies: [{ title: "Posts by Status", slices: groupCounts(posts, (p) => p.status) }],
      trends: [{ label: "Posts Created", dates: posts.map((p) => p.created_at) }],
      tables: [
        {
          title: "Your Posts",
          total: posts.length,
          columns: [
            { label: "Title", width: 0.36 },
            { label: "Type", width: 0.11 },
            { label: "Status", width: 0.14 },
            { label: "Likes", width: 0.09, align: "right" },
            { label: "Comments", width: 0.14, align: "right" },
            { label: "Date", width: 0.16 },
          ],
          rows: latest(posts).map((p) => [
            p.title || p.description || "(untitled)",
            titleCase(p.post_type || "post"),
            titleCase(p.status),
            num(p.likes_count),
            num(p.comments_count),
            fmtDate(p.created_at),
          ]),
        },
      ],
    };
  },

  comments(comments = []) {
    return {
      stat: { label: "Comments", value: num(comments.length) },
      phrase: plural(comments.length, "comment"),
      metrics: [
        ["Comments written", num(comments.length)],
        ["Replies", num(count(comments, (c) => c.parent_comment_id))],
        ["Removed", num(count(comments, (c) => c.is_active === false))],
      ],
      trends: [{ label: "Comments Written", dates: comments.map((c) => c.created_at) }],
      tables: [
        {
          title: "Your Comments",
          total: comments.length,
          columns: [
            { label: "Comment", width: 0.66 },
            { label: "Reply", width: 0.12 },
            { label: "Date", width: 0.22 },
          ],
          rows: latest(comments).map((c) => [
            c.content || (c.media_url ? "(photo)" : "—"),
            yesNo(c.parent_comment_id),
            fmtDate(c.created_at),
          ]),
        },
      ],
    };
  },

  activity(a = {}) {
    const liked = a.liked_posts ?? [];
    const savedPosts = a.saved_posts ?? [];
    const savedRecipes = a.saved_recipes ?? [];
    return {
      stat: { label: "Saved Recipes", value: num(savedRecipes.length) },
      phrase: plural(savedRecipes.length, "saved recipe"),
      metrics: [
        ["Posts liked", num(liked.length)],
        ["Comments liked", num(a.liked_comments?.length)],
        ["Posts saved", num(savedPosts.length)],
        ["Recipes saved", num(savedRecipes.length)],
      ],
      trends: [
        {
          label: "Likes & Saves",
          dates: [...liked.map((x) => x.liked_at), ...savedPosts.map((x) => x.saved_at), ...savedRecipes.map((x) => x.saved_at)],
        },
      ],
      tables: [
        {
          title: "Saved Recipes",
          total: savedRecipes.length,
          columns: [{ label: "Recipe", width: 0.55 }, { label: "Saved from", width: 0.23 }, { label: "Date", width: 0.22 }],
          rows: latest(savedRecipes).map((r) => [r.recipe_title || "—", titleCase(r.saved_via || "app"), fmtDate(r.saved_at)]),
        },
        {
          title: "Saved Posts",
          total: savedPosts.length,
          columns: [{ label: "Post", width: 0.78 }, { label: "Date", width: 0.22 }],
          rows: latest(savedPosts).map((p) => [p.post_title || "(post)", fmtDate(p.saved_at)]),
        },
        {
          title: "Liked Posts",
          total: liked.length,
          columns: [{ label: "Post", width: 0.78 }, { label: "Date", width: 0.22 }],
          rows: latest(liked).map((p) => [p.post_title || "(post)", fmtDate(p.liked_at)]),
        },
      ],
    };
  },

  connections(c = {}) {
    const person = (p) => [p.username ? `@${p.username}` : "—", p.display_name || "—"];
    const peopleTable = (title, list) => ({
      title,
      total: list.length,
      columns: [
        { label: "Username", width: 0.3 },
        { label: "Name", width: 0.3 },
        { label: "Status", width: 0.18 },
        { label: "Since", width: 0.22 },
      ],
      rows: latest(list).map((p) => [...person(p), titleCase(p.status || "accepted"), fmtDate(p.since)]),
    });
    const following = c.following ?? [];
    const followers = c.followers ?? [];
    return {
      stat: { label: "Followers", value: num(followers.length) },
      phrase: `${plural(followers.length, "follower")} and ${num(following.length)} following`,
      metrics: [
        ["Following", num(following.length)],
        ["Followers", num(followers.length)],
        ["Pending requests", num(count(followers, (f) => f.status === "pending"))],
        ["Blocked", num(c.blocked?.length)],
        ["Muted", num(c.muted?.length)],
      ],
      trends: [{ label: "New Followers", dates: followers.map((f) => f.since) }],
      tables: [
        peopleTable("Following", following),
        peopleTable("Followers", followers),
        {
          title: "Blocked & Muted",
          total: (c.blocked?.length ?? 0) + (c.muted?.length ?? 0),
          columns: [{ label: "Username", width: 0.35 }, { label: "Name", width: 0.4 }, { label: "List", width: 0.25 }],
          rows: [
            ...(c.blocked ?? []).map((p) => [...person(p), "Blocked"]),
            ...(c.muted ?? []).map((p) => [...person(p), "Muted"]),
          ],
        },
      ],
    };
  },

  meal_plans(plans = []) {
    const meals = plans.flatMap((p) => p.meals ?? []);
    return {
      stat: { label: "Meal Plans", value: num(plans.length) },
      phrase: `${plural(plans.length, "meal plan")} with ${plural(meals.length, "meal")}`,
      metrics: [
        ["Meal plans", num(plans.length)],
        ["Active plans", num(count(plans, (p) => p.is_active))],
        ["AI-generated plans", num(count(plans, (p) => p.is_ai_generated))],
        ["Meals scheduled", num(meals.length)],
        ["Meals completed", num(count(meals, (m) => m.is_completed))],
      ],
      pies: [{ title: "Meals by Type", slices: groupCounts(meals, (m) => m.meal_type) }],
      trends: [{ label: "Meal Plans Created", dates: plans.map((p) => p.created_at) }],
      tables: [
        {
          title: "Your Meal Plans",
          total: plans.length,
          columns: [
            { label: "Plan", width: 0.3 },
            { label: "Dates", width: 0.27 },
            { label: "Meals", width: 0.1, align: "right" },
            { label: "Done", width: 0.09, align: "right" },
            { label: "Made by", width: 0.12 },
            { label: "Active", width: 0.12 },
          ],
          rows: latest(plans).map((p) => [
            p.title || "Meal plan",
            `${fmtDate(p.start_date)} – ${fmtDate(p.end_date)}`,
            num(p.meals?.length),
            num(count(p.meals, (m) => m.is_completed)),
            p.is_ai_generated ? "AI" : "You",
            yesNo(p.is_active),
          ]),
        },
        {
          title: "Scheduled Meals",
          total: meals.length,
          columns: [
            { label: "Date", width: 0.2 },
            { label: "Meal", width: 0.16 },
            { label: "Dish", width: 0.42 },
            { label: "Servings", width: 0.11, align: "right" },
            { label: "Done", width: 0.11 },
          ],
          rows: latest(meals).map((m) => [
            fmtDate(m.scheduled_date),
            titleCase(m.meal_type),
            m.recipe_title || "—",
            m.servings ? num(m.servings) : "—",
            yesNo(m.is_completed),
          ]),
        },
      ],
    };
  },

  pantry(items = []) {
    const today = dayKey(new Date());
    const inDays = (n) => dayKey(new Date(Date.now() + n * 86400000));
    const expired = count(items, (i) => i.expiry_date && dayKey(i.expiry_date) < today);
    const soon = count(items, (i) => i.expiry_date && dayKey(i.expiry_date) >= today && dayKey(i.expiry_date) <= inDays(7));
    return {
      stat: { label: "Pantry Items", value: num(items.length) },
      phrase: plural(items.length, "pantry item"),
      metrics: [
        ["Pantry items", num(items.length)],
        ["Expiring within 7 days", num(soon)],
        ["Expired", num(expired)],
        ["Low stock", num(count(items, (i) => i.is_low_stock))],
      ],
      pies: [{ title: "Pantry by Category", slices: groupCounts(items, (i) => i.category) }],
      trends: [{ label: "Pantry Items Added", dates: items.map((i) => i.created_at) }],
      tables: [
        {
          title: "Your Pantry",
          total: items.length,
          columns: [
            { label: "Ingredient", width: 0.3 },
            { label: "Category", width: 0.2 },
            { label: "Quantity", width: 0.15 },
            { label: "Expires", width: 0.17 },
            { label: "Stored in", width: 0.18 },
          ],
          rows: latest(items).map((i) => [
            i.ingredient || "—",
            titleCase(i.category || "other"),
            [i.quantity != null ? Number(i.quantity) : "", i.unit || ""].join(" ").trim() || "—",
            fmtDate(i.expiry_date),
            titleCase(i.storage_location || "—"),
          ]),
        },
      ],
    };
  },

  grocery(items = []) {
    const bought = count(items, (i) => i.is_purchased);
    return {
      stat: { label: "Grocery Items", value: num(items.length) },
      phrase: plural(items.length, "grocery item"),
      metrics: [
        ["Grocery items", num(items.length)],
        ["Bought", num(bought)],
        ["Still to buy", num(items.length - bought)],
        ["Estimated cost", peso(sum(items, (i) => i.estimated_cost))],
        ["Actual spent", peso(sum(items, (i) => i.actual_cost))],
      ],
      pies: [{ title: "Grocery by Category", slices: groupCounts(items, (i) => i.category) }],
      trends: [{ label: "Grocery Items Added", dates: items.map((i) => i.created_at) }],
      tables: [
        {
          title: "Your Grocery List",
          total: items.length,
          columns: [
            { label: "Item", width: 0.3 },
            { label: "Category", width: 0.19 },
            { label: "Quantity", width: 0.15 },
            { label: "Est. cost", width: 0.14, align: "right" },
            { label: "Bought", width: 0.1 },
            { label: "Added", width: 0.12 },
          ],
          rows: latest(items).map((i) => [
            i.ingredient || i.notes || "—",
            titleCase(i.category || "other"),
            [i.quantity != null ? Number(i.quantity) : "", i.unit || ""].join(" ").trim() || "—",
            i.estimated_cost != null ? peso(i.estimated_cost) : "—",
            yesNo(i.is_purchased),
            shortFmt.format(toDate(i.created_at) ?? new Date()),
          ]),
        },
      ],
    };
  },

  food_log(days = []) {
    const entriesOf = (d) => (d.data?.labels ?? []).reduce((n, l) => n + (l.entries?.length ?? 0), 0);
    const entries = sum(days, entriesOf);
    return {
      stat: { label: "Days Logged", value: num(days.length) },
      phrase: `${plural(days.length, "day")} of food logs`,
      metrics: [
        ["Days logged", num(days.length)],
        ["Food entries", num(entries)],
        ["Average entries per day", days.length ? (entries / days.length).toFixed(1) : "0"],
      ],
      trends: [{ label: "Food Log Entries", dates: days.flatMap((d) => Array(entriesOf(d)).fill(d.log_date)) }],
      tables: [
        {
          title: "Your Food Log",
          total: days.length,
          columns: [{ label: "Date", width: 0.2 }, { label: "What you ate", width: 0.68 }, { label: "Entries", width: 0.12, align: "right" }],
          rows: latest(days).map((d) => [
            fmtDate(d.log_date),
            (d.data?.labels ?? [])
              .filter((l) => l.entries?.length)
              .map((l) => `${l.label}: ${l.entries.map((e) => e.text).filter(Boolean).join(", ")}`)
              .join("  •  ") || "—",
            num(entriesOf(d)),
          ]),
        },
      ],
    };
  },

  ino(ino = {}) {
    const messages = ino.chat_messages ?? [];
    const suggestions = ino.meal_suggestions ?? [];
    const mine = messages.filter((m) => m.role === "user");
    return {
      stat: { label: "Ino Messages", value: num(mine.length) },
      phrase: `${plural(mine.length, "message")} to Ino and ${plural(suggestions.length, "meal suggestion")}`,
      metrics: [
        ["Messages you sent Ino", num(mine.length)],
        ["Ino replies", num(messages.length - mine.length)],
        ["Meal suggestions", num(suggestions.length)],
        ["Suggestions accepted", num(count(suggestions, (s) => s.user_accepted))],
        ["Suggestions cooked", num(count(suggestions, (s) => s.user_cooked))],
      ],
      pies: [{ title: "Suggestions by Cuisine", slices: groupCounts(suggestions, (s) => s.cuisine_type) }],
      trends: [
        { label: "Ino Chats", dates: mine.map((m) => m.created_at) },
        { label: "Meal Suggestions", dates: suggestions.map((s) => s.created_at) },
      ],
      tables: [
        {
          title: "Meal Suggestions",
          total: suggestions.length,
          columns: [
            { label: "Dish", width: 0.36 },
            { label: "Cuisine", width: 0.16 },
            { label: "Difficulty", width: 0.14 },
            { label: "Accepted", width: 0.13 },
            { label: "Date", width: 0.21 },
          ],
          rows: latest(suggestions).map((s) => [
            s.recipe_title || "—",
            titleCase(s.cuisine_type || "—"),
            titleCase(s.difficulty_level || "—"),
            yesNo(s.user_accepted),
            fmtDate(s.created_at),
          ]),
        },
        {
          title: "Chats with Ino",
          total: messages.length,
          latestFirst: true,
          columns: [{ label: "From", width: 0.12 }, { label: "Message", width: 0.66 }, { label: "Date", width: 0.22 }],
          // Stored oldest first; show the most recent.
          rows: latest([...messages].reverse()).map((m) => [m.role === "user" ? "You" : "Ino", m.text || "—", fmtDate(m.created_at)]),
        },
      ],
    };
  },

  billing(b = {}) {
    const payments = b.payments ?? [];
    const paid = payments.filter((p) => p.status === "paid");
    return {
      stat: { label: "Current Plan", value: titleCase(b.plan?.tier || "free") },
      phrase: `the ${titleCase(b.plan?.tier || "free")} plan and ${plural(payments.length, "payment")}`,
      metrics: [
        ["Current plan", titleCase(b.plan?.tier || "free")],
        ["Plan expires", b.plan?.expires_at ? fmtDate(b.plan.expires_at) : "—"],
        ["Payments", num(payments.length)],
        ["Total paid", peso(sum(paid, (p) => p.amount_php))],
      ],
      tables: [
        {
          title: "Payment History",
          total: payments.length,
          columns: [
            { label: "Date", width: 0.17 },
            { label: "Plan", width: 0.12 },
            { label: "Period", width: 0.13 },
            { label: "Amount", width: 0.14, align: "right" },
            { label: "Status", width: 0.13 },
            { label: "Reference", width: 0.31 },
          ],
          rows: latest(payments).map((p) => [
            fmtDate(p.created_at),
            titleCase(p.plan),
            titleCase(p.billing_period),
            peso(p.amount_php),
            titleCase(p.status),
            p.reference || "—",
          ]),
        },
      ],
    };
  },

  notifications(list = []) {
    return {
      stat: { label: "Notifications", value: num(list.length) },
      phrase: plural(list.length, "notification"),
      metrics: [
        ["Notifications", num(list.length)],
        ["Unread", num(count(list, (n) => !n.is_read))],
      ],
      pies: [{ title: "Notifications by Type", slices: groupCounts(list, (n) => n.category || n.type) }],
      trends: [{ label: "Notifications Received", dates: list.map((n) => n.created_at) }],
      tables: [
        {
          title: "Your Notifications",
          total: list.length,
          columns: [
            { label: "Title", width: 0.27 },
            { label: "Message", width: 0.45 },
            { label: "Read", width: 0.1 },
            { label: "Date", width: 0.18 },
          ],
          rows: latest(list).map((n) => [n.title || titleCase(n.type), n.message || "—", yesNo(n.is_read), fmtDate(n.created_at)]),
        },
      ],
    };
  },

  support(s = {}) {
    const tickets = s.help_tickets ?? [];
    const reports = s.reports_filed ?? [];
    return {
      stat: { label: "Help Tickets", value: num(tickets.length) },
      phrase: `${plural(tickets.length, "help ticket")} and ${plural(reports.length, "report")}`,
      metrics: [
        ["Help tickets", num(tickets.length)],
        ["Tickets answered", num(count(tickets, (t) => t.admin_reply))],
        ["Reports filed", num(reports.length)],
        ["Reports resolved", num(count(reports, (r) => r.status === "resolved"))],
      ],
      pies: [{ title: "Reports by Status", slices: groupCounts(reports, (r) => r.status) }],
      tables: [
        {
          title: "Help Tickets",
          total: tickets.length,
          columns: [
            { label: "Subject", width: 0.3 },
            { label: "Reply from HAIN", width: 0.38 },
            { label: "Status", width: 0.14 },
            { label: "Date", width: 0.18 },
          ],
          rows: latest(tickets).map((t) => [t.subject || "—", t.admin_reply || "—", titleCase(t.status), fmtDate(t.created_at)]),
        },
        {
          title: "Reports You Filed",
          total: reports.length,
          columns: [
            { label: "Type", width: 0.16 },
            { label: "Reason", width: 0.36 },
            { label: "Status", width: 0.14 },
            { label: "Outcome", width: 0.16 },
            { label: "Date", width: 0.18 },
          ],
          rows: latest(reports).map((r) => [
            titleCase(r.report_type),
            r.reason_text || titleCase(r.reason_category),
            titleCase(r.status),
            titleCase(r.resolution || "—"),
            fmtDate(r.created_at),
          ]),
        },
      ],
    };
  },
};

// ─── Drawing ─────────────────────────────────────────────────────────────────

/** Builds the PDF and resolves with its bytes. */
export function buildDataExportPdf(exportData, account = {}) {
  const generatedAt = toDate(exportData.exported_at) ?? new Date();
  const generatedText = fmtDateTime(generatedAt);
  const modules = exportData.modules ?? [];
  const sections = modules.map((m) => ({
    ...m,
    ...(SECTIONS[m.key]?.(exportData.data?.[m.key]) ?? { metrics: [], tables: [] }),
  }));

  const doc = new PDFDocument({
    size: "A4",
    margins: { top: CONTENT_TOP, bottom: 40, left: LEFT, right: PAGE_W - RIGHT },
    bufferPages: true,
    autoFirstPage: false,
    info: { Title: "HAIN Data Export", Author: "HAIN", Subject: "Personal data report", Creator: "HAIN" },
  });
  doc.registerFont("R", FONTS.regular);
  doc.registerFont("S", FONTS.semibold);
  doc.registerFont("B", FONTS.bold);

  // Drops characters the font can't draw (emoji etc.) so they don't print as boxes.
  const glyphCache = new Map();
  const clean = (value, max = 400) => {
    let s = String(value ?? "").replace(/\s+/g, " ").trim();
    if (s.length > max) s = `${s.slice(0, max - 1)}…`;
    const font = doc._font?.font;
    if (!font?.hasGlyphForCodePoint) return s.replace(/[\p{Extended_Pictographic}‍️]/gu, "");
    let out = "";
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      if (!glyphCache.has(cp)) glyphCache.set(cp, cp < 128 || font.hasGlyphForCodePoint(cp));
      if (glyphCache.get(cp)) out += ch;
    }
    return out.replace(/ {2,}/g, " ");
  };
  // Draws text at (x, y) without moving the cursor; layout below is explicit.
  const write = (font, size, color, value, x, y, opts = {}) => {
    const keep = doc.y;
    doc.font(font).fontSize(size).fillColor(color);
    doc.text(clean(value, opts.max), x, y, { lineBreak: opts.width != null, ...opts });
    doc.x = LEFT;
    doc.y = keep;
  };
  const heightOf = (font, size, value, width, opts = {}) => {
    doc.font(font).fontSize(size);
    return doc.heightOfString(clean(value, opts.max), { width, ...opts });
  };

  // Header on every page: logo + name, then the thick green rule.
  doc.on("pageAdded", () => {
    const logoH = 34;
    const label = "HAIN Data Export";
    doc.font("R").fontSize(13);
    const labelW = doc.widthOfString(label);
    const logoW = logoH * (268 / 248);
    const startX = (PAGE_W - (logoW + 10 + labelW)) / 2;
    doc.image(LOGO, startX, 24, { height: logoH });
    doc.fillColor(C.green).text(label, startX + logoW + 10, 36, { lineBreak: false });
    doc.rect(LEFT, 70, WIDTH, 2.4).fill(C.green);
    doc.x = LEFT;
    doc.y = CONTENT_TOP;
  });

  const ensure = (h) => {
    if (doc.y + h > CONTENT_BOTTOM) doc.addPage();
  };
  const gap = (h) => {
    doc.y += h;
  };

  const heading = (text, size = 15, sub) => {
    // Keep a heading with at least the first rows below it.
    ensure(size + (sub ? 30 : 16) + 70);
    write("R", size, C.text, text, LEFT, doc.y);
    doc.y += size + 6;
    if (sub) {
      write("R", 8.5, C.muted, sub, LEFT, doc.y, { width: WIDTH });
      doc.y += 16;
    }
  };

  /**
   * A table that breaks across pages and repeats its header.
   * variant "dark": green header, zebra rows (overview).
   * variant "light": grey header, bordered cells (sections).
   */
  const table = ({ columns, rows, variant = "light", boldFirst = variant === "dark" }) => {
    const widths = columns.map((c) => c.width * WIDTH);
    const padX = 7;
    const padY = variant === "dark" ? 8 : 6.5;
    const size = 8.5;
    const headH = variant === "dark" ? 28 : 24;

    const drawHead = () => {
      const y = doc.y;
      doc.rect(LEFT, y, WIDTH, headH).fill(variant === "dark" ? C.green : C.lightHead);
      let x = LEFT;
      columns.forEach((col, i) => {
        write("B", size, variant === "dark" ? "#ffffff" : C.text, col.label, x + padX, y + (headH - size) / 2 - 1, {
          width: widths[i] - padX * 2,
          align: col.align ?? "left",
          height: size + 3,
          ellipsis: true,
        });
        x += widths[i];
      });
      if (variant === "light") doc.rect(LEFT, y, WIDTH, headH).lineWidth(0.6).stroke(C.border);
      doc.y = y + headH;
    };

    ensure(headH + 24);
    drawHead();
    rows.forEach((row, r) => {
      const heights = row.map((cell, i) =>
        heightOf(boldFirst && i === 0 ? "S" : "R", size, cell, widths[i] - padX * 2),
      );
      const rowH = Math.max(...heights, size + 2) + padY * 2;
      if (doc.y + rowH > CONTENT_BOTTOM) {
        doc.addPage();
        drawHead();
      }
      const y = doc.y;
      if (variant === "dark" && r % 2 === 0) doc.rect(LEFT, y, WIDTH, rowH).fill(C.zebra);
      let x = LEFT;
      row.forEach((cell, i) => {
        write(boldFirst && i === 0 ? "S" : "R", size, C.text, cell, x + padX, y + padY, {
          width: widths[i] - padX * 2,
          align: columns[i].align ?? "left",
        });
        if (variant === "light") {
          doc.rect(x, y, widths[i], rowH).lineWidth(0.6).stroke(C.border);
        }
        x += widths[i];
      });
      doc.y = y + rowH;
    });
    doc.x = LEFT;
  };

  const card = (x, y, w, h) => doc.roundedRect(x, y, w, h, 8).fill(C.card);

  const pie = (x, y, w, h, title, slices) => {
    card(x, y, w, h);
    write("R", 10.5, C.text, title, x + 16, y + 18, { width: w - 32, ellipsis: true, height: 14 });
    const total = slices.reduce((n, s) => n + s.value, 0);
    // Keep it readable: top 5 + "Other".
    const shown = slices.length > 6 ? [...slices.slice(0, 5), { label: "Other", value: slices.slice(5).reduce((n, s) => n + s.value, 0) }] : slices;
    const r = Math.min(50, (h - 70) / 2);
    const cx = x + 16 + r;
    const cy = y + 42 + (h - 42) / 2 - 6;
    if (!total) {
      doc.circle(cx, cy, r).fill(C.grid);
      write("R", 8.5, C.muted, "No data yet", x + 16 + r * 2 + 16, cy - 5, { width: w - r * 2 - 48 });
      return;
    }
    let angle = -Math.PI / 2;
    shown.forEach((s, i) => {
      const color = PALETTE[i % PALETTE.length];
      const sweep = (s.value / total) * Math.PI * 2;
      if (sweep >= Math.PI * 2 - 1e-6) {
        doc.circle(cx, cy, r).fill(color);
      } else if (sweep > 0) {
        const x1 = cx + r * Math.cos(angle);
        const y1 = cy + r * Math.sin(angle);
        const x2 = cx + r * Math.cos(angle + sweep);
        const y2 = cy + r * Math.sin(angle + sweep);
        doc
          .path(`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`)
          .lineWidth(1)
          .fillAndStroke(color, "#ffffff");
      }
      angle += sweep;
    });
    // Legend: a label may take two lines.
    const lx = cx + r + 20;
    const lw = x + w - lx - 30;
    const items = shown.map((s) => `${s.label}: ${num(s.value)} (${pct(s.value, total)}%)`);
    const heights = items.map((t) => Math.min(heightOf("R", 7.5, t, lw), 20));
    let ly = cy - (heights.reduce((n, hh) => n + hh + 7, 0) - 7) / 2;
    items.forEach((t, i) => {
      doc.rect(lx, ly + 0.5, 9, 9).fill(PALETTE[i % PALETTE.length]);
      write("R", 7.5, C.text, t, lx + 15, ly + 1, { width: lw, height: 20, ellipsis: true });
      ly += heights[i] + 7;
    });
  };

  const lineChart = (x, y, w, h, title, series, color) => {
    card(x, y, w, h);
    write("R", 10.5, C.text, title, x + 16, y + 16, { width: w - 32, height: 14, ellipsis: true });
    const max = Math.max(1, ...series.map((p) => p.value));
    const px = x + 34;
    const pw = w - 34 - 18;
    const py = y + 44;
    const ph = h - 44 - 46;
    for (let i = 0; i <= 4; i++) {
      const gy = py + (ph * i) / 4;
      doc.moveTo(px, gy).lineTo(px + pw, gy).lineWidth(0.5).stroke(C.grid);
    }
    doc.moveTo(px, py).lineTo(px, py + ph).lineWidth(0.7).stroke(C.faint);
    write("R", 7, C.muted, String(max), x + 10, py - 4, { width: 20, align: "right" });
    write("R", 7, C.muted, "0", x + 10, py + ph - 4, { width: 20, align: "right" });
    const step = series.length > 1 ? pw / (series.length - 1) : 0;
    const pts = series.map((p, i) => [px + i * step, py + ph - (p.value / max) * ph]);
    pts.forEach(([lx, ly], i) => (i === 0 ? doc.moveTo(lx, ly) : doc.lineTo(lx, ly)));
    doc.lineWidth(1.6).lineJoin("round").strokeColor(color).stroke();
    pts.forEach(([lx, ly]) => doc.circle(lx, ly, 1.7).fill(color));
    write("R", 7, C.muted, series[0]?.label ?? "", px - 6, py + ph + 6, { width: 60 });
    write("R", 7, C.muted, series.at(-1)?.label ?? "", px + pw - 60, py + ph + 6, { width: 60, align: "right" });
    doc.rect(x + 16, y + h - 22, 9, 9).fill(color);
    write("R", 7.5, C.text, `${num(series.reduce((n, p) => n + p.value, 0))} in ${TREND_DAYS} days`, x + 30, y + h - 21, {
      width: w - 50,
    });
  };

  // ── Page 1: summary ──
  doc.addPage();
  write("R", 26, C.text, "Your Data Export Report", LEFT, doc.y);
  doc.y += 36;
  write("R", 9.5, C.muted, "A copy of your HAIN account data for the categories you selected.", LEFT, doc.y, { width: WIDTH });
  doc.y += 24;

  const name = account.display_name || account.username || "HAIN user";
  const meta = [
    ["Date Generated", generatedText, "Module", "Download Your Data"],
    ["Exported By", name, "Account", account.email || "—"],
    ["Username", account.username ? `@${account.username}` : "—", "Categories", `${modules.length} selected`],
    ["Report Format", "PDF", "Application", "HAIN"],
  ];
  const half = WIDTH / 2;
  meta.forEach(([k1, v1, k2, v2]) => {
    const y = doc.y;
    write("B", 8.5, C.text, k1, LEFT + 8, y, { width: 90 });
    write("R", 8.5, C.text, v1, LEFT + 100, y, { width: half - 106, ellipsis: true, height: 12 });
    write("B", 8.5, C.text, k2, LEFT + half + 8, y, { width: 80 });
    write("R", 8.5, C.text, v2, LEFT + half + 90, y, { width: half - 90, ellipsis: true, height: 12 });
    doc.y = y + 22;
  });
  gap(18);

  // Executive summary
  heading("Executive Summary", 14);
  const phrases = sections.map((s) => s.phrase).filter(Boolean);
  const list = (items) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
  const summary =
    `This report contains your HAIN data for ${plural(modules.length, "category", "categories")}: ` +
    `${list(modules.map((m) => m.label))}. ` +
    (phrases.length ? `It includes ${list(phrases)}. ` : "") +
    `Generated for ${name} on ${generatedText}.`;
  write("R", 9, C.text, summary, LEFT, doc.y, { width: WIDTH, lineGap: 2, max: 3000 });
  doc.y += heightOf("R", 9, summary, WIDTH, { lineGap: 2, max: 3000 }) + 18;

  // Stat cards
  const stats = sections.map((s) => s.stat).filter(Boolean).slice(0, 4);
  if (stats.length < 4) stats.push({ label: "Categories", value: num(modules.length) });
  const cardGap = 12;
  const cardW = (WIDTH - cardGap * (stats.length - 1)) / stats.length;
  const statY = doc.y;
  stats.forEach((s, i) => {
    const x = LEFT + i * (cardW + cardGap);
    doc.roundedRect(x, statY, cardW, 70, 6).fill(C.card);
    doc.rect(x, statY, 5, 70).fill(STAT_COLORS[i % STAT_COLORS.length]);
    write("R", 7.5, C.muted, s.label.toUpperCase(), x + 18, statY + 20, { width: cardW - 26, ellipsis: true, height: 10 });
    write("R", stats.length > 3 ? 17 : 19, C.text, s.value, x + 18, statY + 38, { width: cardW - 26, ellipsis: true, height: 24 });
  });
  doc.y = statY + 70 + 26;

  // Visual analytics: how the export splits by category, plus the best breakdown available.
  const pies = [];
  const bySize = sections
    .filter((s) => s.key !== "profile" && s.key !== "billing")
    .map((s) => ({ label: s.label, value: s.tables?.reduce((n, t) => n + (t.total ?? t.rows.length), 0) ?? 0 }))
    .filter((s) => s.value > 0)
    .sort((a, b) => b.value - a.value);
  if (bySize.length > 1) pies.push({ title: "Records by Category", slices: bySize });
  for (const s of sections) for (const p of s.pies ?? []) if (p.slices.length) pies.push(p);
  if (pies.length) {
    heading("Visual Analytics", 14);
    const shown = pies.slice(0, 2);
    const pieW = shown.length === 2 ? (WIDTH - 16) / 2 : WIDTH;
    const pieH = 190;
    ensure(pieH);
    const y = doc.y;
    shown.forEach((p, i) => pie(LEFT + i * (pieW + 16), y, pieW, pieH, p.title, p.slices));
    doc.y = y + pieH + 26;
  }

  // Overview table
  heading("Overview", 14);
  table({
    variant: "dark",
    columns: [{ label: "Category", width: 0.3 }, { label: "Metric", width: 0.45 }, { label: "Value", width: 0.25 }],
    rows: sections.flatMap((s) => s.metrics.map(([metric, value]) => [s.label, metric, value])),
  });

  // ── Trend analytics ──
  const days = [];
  for (let i = TREND_DAYS - 1; i >= 0; i--) {
    const d = new Date(generatedAt.getTime() - i * 86400000);
    days.push({ key: dayKey(d), label: shortFmt.format(d) });
  }
  const trends = sections
    .flatMap((s) => s.trends ?? [])
    .map((t) => {
      const counts = new Map();
      for (const d of t.dates) {
        const k = dayKey(d);
        if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      return { title: t.label, series: days.map((d) => ({ label: d.label, value: counts.get(d.key) ?? 0 })) };
    });
  if (trends.length) {
    doc.addPage();
    heading("Trend Analytics", 20, `Daily counts for the last ${TREND_DAYS} days, ${days[0].label} to ${days.at(-1).label}.`);
    gap(6);
    const chartW = (WIDTH - 16) / 2;
    const chartH = 180;
    for (let i = 0; i < trends.length; i += 2) {
      const pair = trends.slice(i, i + 2);
      const full = pair.length === 1;
      ensure(chartH);
      const y = doc.y;
      pair.forEach((t, j) =>
        lineChart(LEFT + j * (chartW + 16), y, full ? WIDTH : chartW, chartH, t.title, t.series, LINE_COLORS[(i + j) % LINE_COLORS.length]),
      );
      doc.y = y + chartH + 16;
    }
  }

  // ── One section per category ──
  for (const s of sections) {
    doc.addPage();
    heading(s.label, 14);
    gap(2);
    if (s.metrics.length) {
      table({ columns: [{ label: "Metric", width: 0.66 }, { label: "Value", width: 0.34 }], rows: s.metrics });
      gap(22);
    }
    for (const t of s.tables ?? []) {
      heading(t.title, 11.5);
      if (!t.rows.length) {
        write("R", 8.5, C.muted, "Nothing here yet.", LEFT, doc.y);
        doc.y += 26;
        continue;
      }
      table({ columns: t.columns, rows: t.rows, boldFirst: t.columns[0].label === "Field" || t.columns[0].label === "Preference" });
      if (t.total > t.rows.length) {
        doc.y += 6;
        write("R", 7.5, C.muted, `Showing the ${t.latestFirst ? "latest" : "first"} ${num(t.rows.length)} of ${num(t.total)}. The JSON export has all of them.`, LEFT, doc.y, { width: WIDTH });
        doc.y += 12;
      }
      gap(20);
    }
  }

  // ── Notes ──
  const notes =
    `Lists show up to ${TABLE_LIMIT} records each; choose JSON in Download your data for a complete, machine-readable copy. ` +
    `This file contains your personal information, so keep it private. If you didn't request this export, change your HAIN password.`;
  const notesH = heightOf("R", 8.5, notes, WIDTH - 52) + 58;
  ensure(notesH + 10);
  gap(10);
  const ny = doc.y;
  card(LEFT, ny, WIDTH, notesH);
  write("R", 10.5, C.text, "Notes", LEFT + 26, ny + 20);
  write("R", 8.5, C.muted, notes, LEFT + 26, ny + 40, { width: WIDTH - 52, lineGap: 2 });

  // ── Footer on every page ──
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.moveTo(LEFT, PAGE_H - 52).lineTo(RIGHT, PAGE_H - 52).lineWidth(1.5).stroke("#eceef1");
    const fy = PAGE_H - 38;
    write("R", 7.5, C.muted, "HAIN Data Export", LEFT, fy, { width: 150 });
    write("R", 7.5, C.muted, `Generated ${generatedText}`, LEFT + 150, fy, { width: WIDTH - 300, align: "center" });
    write("R", 7.5, C.muted, `Page ${i - range.start + 1} of ${range.count}`, RIGHT - 150, fy, { width: 150, align: "right" });
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}
