import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { create } from "zustand";
import ApiClient, { isNetworkError } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { useUIStore } from "../store/uiStore";

/**
 * Offline support for pantry and grocery items ("outbox" pattern).
 *
 * - Reads: the last server list is kept on the phone per user. Offline, it's
 *   returned with any not-yet-synced changes applied on top.
 * - Writes: online, they go straight to the server as before. Offline (or
 *   when earlier changes are still waiting, to keep them in order) they're
 *   saved to an outbox and applied locally right away; new items get a
 *   temporary "local-…" id.
 * - Sync: when the connection returns, the app comes to the foreground, or
 *   a user signs in, the outbox is sent in order. Adds carry an
 *   Idempotency-Key so a retry never creates a duplicate. Server rejections
 *   (400/403, e.g. pantry limit) are dropped and reported once; network
 *   errors stop the run and retry later. Afterwards both lists are reloaded
 *   from the server, which has the final say.
 *
 * Everything is stored per user id, so accounts never mix.
 */

export type OfflineEntity = "pantry" | "grocery";

type OpKind = "create" | "update" | "delete" | "purchase";

interface Op {
  id: string;
  entity: OfflineEntity;
  kind: OpKind;
  /** create: the temporary id; others: the item's id (may be temporary). */
  targetId: string;
  body?: Record<string, any>;
  /** create only — sent as Idempotency-Key. */
  clientKey?: string;
  attempts: number;
  createdAt: number;
}

interface UserState {
  userId: string;
  outbox: Op[];
  /** Last lists received from the server (without local changes). */
  snapshots: Partial<Record<OfflineEntity, any[]>>;
  /**
   * Temporary id → real id, for items added offline that have synced. A
   * screen may still hold the "local-…" id, so later edits/deletes are
   * translated instead of failing.
   */
  idMap: Record<string, string>;
}

const ENTITIES: Record<
  OfflineEntity,
  { base: string; idField: string; updateMethod: "put" | "patch"; label: string }
> = {
  pantry: { base: "/pantry", idField: "pantry_id", updateMethod: "put", label: "pantry" },
  grocery: { base: "/grocery", idField: "grocery_item_id", updateMethod: "patch", label: "grocery list" },
};

const STORAGE_PREFIX = "@hain_offline_v1:";
const MAX_ATTEMPTS = 5;

// ─── UI state (pending badge, banner text) ──────────────────────────────────

interface OfflineUiState {
  pendingCount: number;
  pendingIds: string[];
  isSyncing: boolean;
  /** Set each time a change is saved on the phone because we're offline (drives the toast). */
  lastSavedLocally: { at: number; entity: OfflineEntity; kind: OpKind } | null;
}

export const useOfflineStore = create<OfflineUiState>(() => ({
  pendingCount: 0,
  pendingIds: [],
  isSyncing: false,
  lastSavedLocally: null,
}));

export const isLocalId = (id: string | null | undefined) => !!id && id.startsWith("local-");

const randomId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 6)}`;

// ─── Per-user persisted state ───────────────────────────────────────────────

let state: UserState | null = null;
let loading: Promise<UserState | null> | null = null;

const currentUserId = () => useAuthStore.getState().user?.user_id ?? null;

async function getState(): Promise<UserState | null> {
  const userId = currentUserId();
  if (!userId) return null;
  if (state?.userId === userId) return state;
  if (loading) {
    const loaded = await loading;
    if (loaded?.userId === userId) return loaded;
  }
  loading = (async () => {
    let next: UserState = { userId, outbox: [], snapshots: {}, idMap: {} };
    try {
      const raw = await AsyncStorage.getItem(STORAGE_PREFIX + userId);
      if (raw) next = { ...next, ...JSON.parse(raw), userId };
      next.idMap = next.idMap ?? {};
    } catch {
      // start empty
    }
    state = next;
    publish();
    return next;
  })();
  const result = await loading;
  loading = null;
  return result;
}

function persist() {
  if (!state) return;
  AsyncStorage.setItem(STORAGE_PREFIX + state.userId, JSON.stringify(state)).catch(() => {});
  publish();
}

function publish() {
  const outbox = state?.outbox ?? [];
  const ids = new Set<string>();
  outbox.forEach((op) => {
    if (op.kind !== "delete") ids.add(op.targetId);
  });
  useOfflineStore.setState({ pendingCount: outbox.length, pendingIds: [...ids] });
}

// ─── Applying changes locally ────────────────────────────────────────────────

function applyOutbox(entity: OfflineEntity, list: any[], outbox: Op[]): any[] {
  const { idField } = ENTITIES[entity];
  let items = [...list];
  for (const op of outbox) {
    if (op.entity !== entity) continue;
    if (op.kind === "create") {
      if (!items.some((i) => i[idField] === op.targetId)) {
        items = [buildLocalItem(entity, op.targetId, op.body ?? {}, op.createdAt), ...items];
      }
    } else if (op.kind === "update") {
      items = items.map((i) => (i[idField] === op.targetId ? mergeUpdate(entity, i, op.body ?? {}) : i));
    } else if (op.kind === "purchase") {
      items = items.map((i) => (i[idField] === op.targetId ? { ...i, is_purchased: true } : i));
    } else if (op.kind === "delete") {
      items = items.filter((i) => i[idField] !== op.targetId);
    }
  }
  return items;
}

/** What a new item looks like before the server has it (same shape as the API returns). */
function buildLocalItem(entity: OfflineEntity, id: string, body: Record<string, any>, createdAt: number) {
  const created_at = new Date(createdAt).toISOString();
  if (entity === "pantry") {
    return {
      pantry_id: id,
      ingredient_name: body.name ?? "",
      category: body.category ?? "",
      quantity: body.quantity ?? null,
      unit: body.unit ?? null,
      expiry_date: body.expiryDate ?? null,
      purchase_date: null,
      notes: body.notes ?? null,
      created_at,
    };
  }
  return {
    grocery_item_id: id,
    ingredient_name: body.name ?? "",
    category: body.category ?? null,
    quantity: body.quantity ?? null,
    unit: body.unit ?? null,
    estimated_cost: null,
    is_purchased: false,
    notes: body.notes ?? null,
    priority: 1,
    created_at,
  };
}

function mergeUpdate(entity: OfflineEntity, item: any, body: Record<string, any>) {
  if (entity === "pantry") {
    return {
      ...item,
      ...(body.category !== undefined && { category: body.category }),
      quantity: body.quantity ?? null,
      unit: body.quantity ? body.unit ?? null : null,
      expiry_date: body.expiryDate ?? null,
      ...(body.notes !== undefined && { notes: body.notes }),
    };
  }
  return {
    ...item,
    ...(body.quantity !== undefined && { quantity: body.quantity }),
    ...(body.unit !== undefined && { unit: body.unit }),
    ...(body.notes !== undefined && { notes: body.notes }),
  };
}

// ─── Outbox with merging ────────────────────────────────────────────────────

function enqueue(s: UserState, op: Op) {
  const sameTarget = (o: Op) => o.entity === op.entity && o.targetId === op.targetId;

  if (op.kind === "update") {
    const pendingCreate = s.outbox.find((o) => sameTarget(o) && o.kind === "create");
    if (pendingCreate) {
      pendingCreate.body = { ...pendingCreate.body, ...op.body };
      return;
    }
    const pendingUpdate = s.outbox.find((o) => sameTarget(o) && o.kind === "update");
    if (pendingUpdate) {
      pendingUpdate.body = { ...pendingUpdate.body, ...op.body };
      return;
    }
  }

  if (op.kind === "delete") {
    const hadCreate = s.outbox.some((o) => sameTarget(o) && o.kind === "create");
    // Anything still waiting for this item is pointless now.
    s.outbox = s.outbox.filter((o) => !sameTarget(o));
    // Added and removed while offline → the server never needs to hear of it.
    if (hadCreate) return;
  }

  s.outbox.push(op);
}

function remapId(s: UserState, entity: OfflineEntity, fromId: string, toId: string) {
  s.outbox.forEach((o) => {
    if (o.entity === entity && o.targetId === fromId) o.targetId = toId;
  });
  s.idMap[fromId] = toId;
  // Keep the map small — only recent offline adds matter.
  const keys = Object.keys(s.idMap);
  if (keys.length > 500) keys.slice(0, keys.length - 500).forEach((k) => delete s.idMap[k]);
}

// ─── Public API used by pantryApi / groceryApi ──────────────────────────────

/** List read: server when reachable (snapshot saved), local copy otherwise. */
export async function offlineRead<T>(entity: OfflineEntity, fetcher: () => Promise<T[]>): Promise<T[]> {
  const s = await getState();
  if (!s) return fetcher();
  if (!useUIStore.getState().isOnline && s.snapshots[entity]) {
    return applyOutbox(entity, s.snapshots[entity]!, s.outbox) as T[];
  }
  try {
    const fresh = await fetcher();
    s.snapshots[entity] = fresh as any[];
    persist();
    return applyOutbox(entity, fresh as any[], s.outbox) as T[];
  } catch (error) {
    if (!isNetworkError(error) || !s.snapshots[entity]) throw error;
    return applyOutbox(entity, s.snapshots[entity]!, s.outbox) as T[];
  }
}

interface WriteArgs<T> {
  entity: OfflineEntity;
  kind: OpKind;
  /** Existing item id (update / delete / purchase). */
  targetId?: string;
  body?: Record<string, any>;
  /** Performs the request online; create calls receive the Idempotency-Key. */
  online: (clientKey?: string) => Promise<T>;
}

/**
 * Write: online straight to the server; offline (or behind earlier queued
 * changes, or on an item that only exists locally) into the outbox.
 * Validation errors from the server are thrown exactly as before.
 */
export async function offlineWrite<T>({ entity, kind, targetId: rawTargetId, body, online }: WriteArgs<T>): Promise<T> {
  const s = await getState();
  if (!s) return online();

  // An item added offline that has since synced: use its real id. The
  // `online` call has the old id in its URL, so such changes go through the
  // outbox, whose sync builds URLs from the (translated) target id.
  const targetId = rawTargetId && s.idMap[rawTargetId] ? s.idMap[rawTargetId] : rawTargetId;
  const translated = targetId !== rawTargetId;

  const clientKey = kind === "create" ? `hain-${randomId()}` : undefined;
  const mustQueue =
    !useUIStore.getState().isOnline ||
    s.outbox.some((o) => o.entity === entity) ||
    isLocalId(targetId) ||
    translated;

  let lostConnection = false;
  if (!mustQueue) {
    try {
      return await online(clientKey);
    } catch (error) {
      if (!isNetworkError(error)) throw error;
      // Lost the connection mid-request — fall through and queue it.
      lostConnection = true;
    }
  }

  const id = kind === "create" ? `local-${randomId()}` : targetId!;
  const op: Op = {
    id: randomId(),
    entity,
    kind,
    targetId: id,
    body,
    clientKey,
    attempts: 0,
    createdAt: Date.now(),
  };
  enqueue(s, op);
  persist();
  scheduleFlush(1500);
  if (lostConnection || !useUIStore.getState().isOnline) {
    useOfflineStore.setState({ lastSavedLocally: { at: Date.now(), entity, kind } });
  }

  // Return what the server would have: the item as it now looks locally.
  const { idField } = ENTITIES[entity];
  const snapshot = s.snapshots[entity] ?? [];
  const local = applyOutbox(entity, snapshot, s.outbox).find((i) => i[idField] === id);
  if (kind === "create") return (local ?? buildLocalItem(entity, id, body ?? {}, op.createdAt)) as T;
  return (local ?? { [idField]: id, ...(body?.name ? { ingredient_name: body.name } : {}), ...body }) as T;
}

// ─── Sync ───────────────────────────────────────────────────────────────────

type SyncListener = () => void;
const listeners = new Set<SyncListener>();

/** Called after queued changes reach the server (screens reload their lists). */
export function onOfflineSynced(listener: SyncListener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let flushing = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = 5000;

function scheduleFlush(delay: number) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    flushOutbox();
  }, delay);
}

const errorText = (error: any) =>
  error?.response?.data?.error || error?.message || "Unknown error";

export async function flushOutbox(): Promise<void> {
  if (flushing) return;
  const s = await getState();
  if (!s || s.outbox.length === 0) return;
  if (!useUIStore.getState().isOnline) return;

  flushing = true;
  useOfflineStore.setState({ isSyncing: true });
  const failures: string[] = [];
  let sent = 0;
  let stoppedByNetwork = false;

  try {
    while (s.outbox.length > 0 && state === s) {
      const op = s.outbox[0];
      const cfg = ENTITIES[op.entity];
      try {
        if (op.kind === "create") {
          const res = await ApiClient.post(cfg.base, op.body, {
            headers: { "Idempotency-Key": op.clientKey ?? op.id },
          });
          const realId = res.data?.[cfg.idField];
          s.outbox.shift();
          if (realId) remapId(s, op.entity, op.targetId, realId);
        } else if (op.kind === "update") {
          await ApiClient[cfg.updateMethod](`${cfg.base}/${op.targetId}`, op.body);
          s.outbox.shift();
        } else if (op.kind === "purchase") {
          await ApiClient.patch(`${cfg.base}/${op.targetId}/purchase`, {});
          s.outbox.shift();
        } else {
          try {
            await ApiClient.delete(`${cfg.base}/${op.targetId}`);
          } catch (error: any) {
            if (error?.response?.status !== 404) throw error; // already gone = done
          }
          s.outbox.shift();
        }
        sent += 1;
        persist();
      } catch (error: any) {
        if (isNetworkError(error)) {
          stoppedByNetwork = true;
          break;
        }
        const status = error?.response?.status ?? 0;
        const rejected = status >= 400 && status < 500 && status !== 408 && status !== 429;
        op.attempts += 1;
        if (rejected || op.attempts >= MAX_ATTEMPTS) {
          const itemName = op.body?.name ? `"${op.body.name}"` : "An item";
          failures.push(`${itemName} (${cfg.label}): ${errorText(error)}`);
          s.outbox.shift();
          // A failed add takes its later edits with it.
          if (op.kind === "create") s.outbox = s.outbox.filter((o) => o.targetId !== op.targetId);
          persist();
          continue;
        }
        persist();
        stoppedByNetwork = true; // server hiccup — back off and retry
        break;
      }
    }
  } finally {
    flushing = false;
    useOfflineStore.setState({ isSyncing: false });
  }

  if (stoppedByNetwork && s.outbox.length > 0) {
    scheduleFlush(retryDelay);
    retryDelay = Math.min(retryDelay * 2, 5 * 60 * 1000);
  } else {
    retryDelay = 5000;
  }

  if (sent > 0 || failures.length > 0) {
    // The server now has the final say — refresh both lists' snapshots.
    await Promise.all(
      (Object.keys(ENTITIES) as OfflineEntity[]).map(async (entity) => {
        try {
          const res = await ApiClient.get(ENTITIES[entity].base);
          s.snapshots[entity] = res.data;
        } catch {
          // keep the old snapshot
        }
      }),
    );
    persist();
    listeners.forEach((listener) => {
      try {
        listener();
      } catch {
        // a screen's refresh failing shouldn't stop the others
      }
    });
  }

  if (failures.length > 0) {
    const { hainAlert } = await import("../components/hainAlert");
    hainAlert(
      failures.length === 1 ? "A change couldn't be saved" : `${failures.length} changes couldn't be saved`,
      `These were made while offline and the server didn't accept them:\n\n${failures.join("\n")}`,
      undefined,
      { variant: "warning" },
    );
  }
}

/** Number of changes still waiting for the signed-in user. */
export async function getPendingCount(): Promise<number> {
  const s = await getState();
  return s?.outbox.length ?? 0;
}

// ─── Wiring ─────────────────────────────────────────────────────────────────

let initialized = false;

/** Call once at app start: syncs on reconnect, on foreground and on sign-in. */
export function initOfflineSync() {
  if (initialized) return;
  initialized = true;

  useUIStore.subscribe((ui, prev) => {
    if (ui.isOnline && !prev.isOnline) flushOutbox();
  });

  AppState.addEventListener("change", (appState) => {
    if (appState === "active") flushOutbox();
  });

  useAuthStore.subscribe((auth, prev) => {
    const userId = auth.user?.user_id ?? null;
    if (userId === (prev.user?.user_id ?? null)) return;
    if (!userId) {
      // Signed out: forget the in-memory copy (it stays saved for that user).
      state = null;
      publish();
      return;
    }
    getState().then(() => flushOutbox());
  });

  getState().then(() => flushOutbox());
}
