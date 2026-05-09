import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseISO, isValid } from "date-fns";

export const FOOD_LOG_STORAGE_KEY = "@hain_food_log_v2";
export const LEGACY_FOOD_LOG_STORAGE_KEY = "@hain_food_log_v1";

export interface FoodLogEntry {
  id: string;
  text: string;
  createdAt: string;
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

export const loadFoodLogData = async (): Promise<FoodLogData> => {
  const currentRaw = await AsyncStorage.getItem(FOOD_LOG_STORAGE_KEY);
  if (currentRaw) {
    const parsed = JSON.parse(currentRaw);
    return Object.fromEntries(
      Object.entries(parsed || {}).map(([key, value]) => [key, sanitizeFoodLogDay(value)]),
    );
  }

  const legacyRaw = await AsyncStorage.getItem(LEGACY_FOOD_LOG_STORAGE_KEY);
  if (legacyRaw) {
    const migrated = migrateLegacyFoodLogData(JSON.parse(legacyRaw));
    await AsyncStorage.setItem(FOOD_LOG_STORAGE_KEY, JSON.stringify(migrated));
    return migrated;
  }

  return {};
};

export const persistFoodLogData = async (data: FoodLogData) => {
  await AsyncStorage.setItem(FOOD_LOG_STORAGE_KEY, JSON.stringify(data));
};

export const getInitialFoodLogDate = (initialDate?: string) => {
  if (!initialDate) return new Date();
  const parsed = parseISO(initialDate);
  return isValid(parsed) ? parsed : new Date();
};
