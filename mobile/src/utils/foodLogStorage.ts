import AsyncStorage from "@react-native-async-storage/async-storage";
import ApiClient from "../api/client";
import { useAuthStore } from "../store/authStore";
import { parseISO, isValid } from "date-fns";

export const FOOD_LOG_STORAGE_KEY = "@hain_food_log_v2";
export const LEGACY_FOOD_LOG_STORAGE_KEY = "@hain_food_log_v1";

export interface FoodLogEntry {
  id: string;
  text: string;
  createdAt: string;
  /** Photo of the dish when it was logged from the meal plan. */
  imageUrl?: string | null;
  recipeId?: string | null;
}

export interface FoodLogLabel {
  id: string;
  label: string;
  createdAt: string;
  entries: FoodLogEntry[];
}

export interface FoodLogDay {
  labels: FoodLogLabel[];
  completedAt: string | null;
}

export type FoodLogData = Record<string, FoodLogDay>;

export const emptyFoodLogDay = (): FoodLogDay => ({
  labels: [],
  completedAt: null,
});

export const createFoodLogId = () =>
  `${Date.now()}_${Math.random().toString(36).slice(2)}`;

export const normalizeFoodLogLabel = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^./, (char) => char.toUpperCase());

export const sanitizeFoodLogDay = (value: any): FoodLogDay => {
  if (!value || typeof value !== "object") return emptyFoodLogDay();

  const labels = Array.isArray(value.labels)
    ? value.labels
        .map((labelLog: any) => {
          const label = normalizeFoodLogLabel(String(labelLog?.label || ""));
          if (!label) return null;

          const entries = Array.isArray(labelLog?.entries)
            ? labelLog.entries
                .map((entry: any) => {
                  const text = String(entry?.text || "").trim();
                  if (!text) return null;
                  return {
                    id: String(entry?.id || createFoodLogId()),
                    text,
                    createdAt: String(entry?.createdAt || new Date().toISOString()),
                    ...(entry?.imageUrl ? { imageUrl: String(entry.imageUrl) } : {}),
                    ...(entry?.recipeId ? { recipeId: String(entry.recipeId) } : {}),
                  };
                })
                .filter(Boolean)
            : [];

          return {
            id: String(labelLog?.id || createFoodLogId()),
            label,
            createdAt: String(labelLog?.createdAt || new Date().toISOString()),
            entries,
          } as FoodLogLabel;
        })
        .filter(Boolean)
    : [];

  return {
    labels,
    completedAt:
      typeof value.completedAt === "string" && value.completedAt.trim()
        ? value.completedAt
        : null,
  };
};

export const migrateLegacyFoodLogData = (
  legacy: Record<string, Record<string, FoodLogEntry[]>>,
) => {
  const next: FoodLogData = {};

  Object.entries(legacy || {}).forEach(([dateKey, dayLog]) => {
    const labels: FoodLogLabel[] = Object.entries(dayLog || {})
      .map(([label, entries]) => {
        const normalizedLabel = normalizeFoodLogLabel(label);
        if (!normalizedLabel) return null;

        return {
          id: createFoodLogId(),
          label: normalizedLabel,
          createdAt: new Date().toISOString(),
          entries: (entries || [])
            .map((entry) => ({
              id: entry?.id || createFoodLogId(),
              text: String(entry?.text || "").trim(),
              createdAt: entry?.createdAt || new Date().toISOString(),
            }))
            .filter((entry) => entry.text),
        } as FoodLogLabel;
      })
      .filter((labelLog): labelLog is FoodLogLabel => Boolean(labelLog));

    next[dateKey] = {
      labels,
      completedAt: null,
    };
  });

  return next;
};

// ─── Sync with the account (server) ─────────────────────────────────────────
// The log is saved on the server so every device shows the same thing; a copy
// stays on the phone (per account) so it still works offline. Days saved while
// offline are remembered as "pending" and uploaded on the next load.

const currentUserId = () => useAuthStore.getState().user?.user_id ?? null;
const localKey = () => {
  const id = currentUserId();
  return id ? `${FOOD_LOG_STORAGE_KEY}_${id}` : FOOD_LOG_STORAGE_KEY;
};
const pendingKey = () => `${localKey()}_pending`;
const firstSyncKey = () => `${localKey()}_synced`;

// Combine two versions of a day: labels matched by name, entries kept once each.
function mergeDays(a: FoodLogDay, b: FoodLogDay): FoodLogDay {
  const labels: FoodLogLabel[] = a.labels.map((l) => ({ ...l, entries: [...l.entries] }));
  for (const label of b.labels) {
    const match = labels.find((l) => l.label.toLowerCase() === label.label.toLowerCase());
    if (!match) {
      labels.push({ ...label, entries: [...label.entries] });
      continue;
    }
    const seen = new Set(match.entries.map((e) => e.id));
    for (const entry of label.entries) if (!seen.has(entry.id)) match.entries.push(entry);
  }
  return { labels, completedAt: a.completedAt ?? b.completedAt };
}
// Last version of each day the server is known to have (JSON).
let serverSnapshot: Record<string, string> = {};

const sanitizeAll = (raw: any): FoodLogData =>
  Object.fromEntries(
    Object.entries(raw || {}).map(([key, value]) => [key, sanitizeFoodLogDay(value)]),
  );

const isEmptyDay = (day: FoodLogDay) => day.labels.length === 0 && !day.completedAt;

async function readLocal(): Promise<FoodLogData> {
  const scoped = await AsyncStorage.getItem(localKey());
  if (scoped) return sanitizeAll(JSON.parse(scoped));
  // Older builds kept one log for the whole phone — adopt it once.
  const unscoped = await AsyncStorage.getItem(FOOD_LOG_STORAGE_KEY);
  if (unscoped && localKey() !== FOOD_LOG_STORAGE_KEY) return sanitizeAll(JSON.parse(unscoped));
  const legacyRaw = await AsyncStorage.getItem(LEGACY_FOOD_LOG_STORAGE_KEY);
  if (legacyRaw) return migrateLegacyFoodLogData(JSON.parse(legacyRaw));
  return {};
}

async function readPending(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(pendingKey());
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

async function uploadDay(dateKey: string, day: FoodLogDay): Promise<boolean> {
  try {
    await ApiClient.put(`/food-log/${dateKey}`, { day });
    serverSnapshot[dateKey] = JSON.stringify(day);
    return true;
  } catch {
    return false;
  }
}

export const loadFoodLogData = async (): Promise<FoodLogData> => {
  const local = await readLocal();
  if (!currentUserId()) return local;

  try {
    const response = await ApiClient.get<{ days: Record<string, any> }>("/food-log");
    const server = sanitizeAll(response.data?.days);
    serverSnapshot = Object.fromEntries(
      Object.entries(server).map(([k, v]) => [k, JSON.stringify(v)]),
    );

    // Local changes the server doesn't have yet: offline saves, and logs
    // made before the log was synced to the account.
    const pending = new Set(await readPending());
    // First sync on this device: merge its log into the account's so nothing
    // logged on either side is lost. Afterwards the account copy wins.
    const firstSync = !(await AsyncStorage.getItem(firstSyncKey()));
    const merged: FoodLogData = { ...server };
    const toUpload: string[] = [];
    for (const [dateKey, day] of Object.entries(local)) {
      if (isEmptyDay(day)) continue;
      if (!server[dateKey] || pending.has(dateKey)) {
        merged[dateKey] = server[dateKey] && firstSync ? mergeDays(server[dateKey], day) : day;
        toUpload.push(dateKey);
      } else if (firstSync) {
        const combined = mergeDays(server[dateKey], day);
        if (JSON.stringify(combined) !== JSON.stringify(server[dateKey])) {
          merged[dateKey] = combined;
          toUpload.push(dateKey);
        }
      }
    }
    const stillPending: string[] = [];
    for (const dateKey of toUpload) {
      if (!(await uploadDay(dateKey, merged[dateKey]))) stillPending.push(dateKey);
    }
    await AsyncStorage.multiSet([
      [localKey(), JSON.stringify(merged)],
      [pendingKey(), JSON.stringify(stillPending)],
      [firstSyncKey(), "1"],
    ]).catch(() => {});
    return merged;
  } catch {
    // Offline: use the copy on this phone.
    return local;
  }
};

export const persistFoodLogData = async (data: FoodLogData) => {
  await AsyncStorage.setItem(localKey(), JSON.stringify(data));
  if (!currentUserId()) return;

  // Upload only the days that changed since the server last saw them.
  const changed = Object.entries(data).filter(
    ([dateKey, day]) => serverSnapshot[dateKey] !== JSON.stringify(day),
  );
  if (changed.length === 0) return;
  const pending = new Set(await readPending());
  for (const [dateKey, day] of changed) {
    if (await uploadDay(dateKey, day)) pending.delete(dateKey);
    else pending.add(dateKey);
  }
  await AsyncStorage.setItem(pendingKey(), JSON.stringify([...pending])).catch(() => {});
};

export const getInitialFoodLogDate = (initialDate?: string) => {
  if (!initialDate) return new Date();
  const parsed = parseISO(initialDate);
  return isValid(parsed) ? parsed : new Date();
};
