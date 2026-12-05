import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";

/** How measurement amounts are shown across the app: 0.5 cup vs ½ cup. */
export type MeasurementFormat = "decimal" | "fraction";

const KEY = "@hain_measurement_format";

interface MeasurementState {
  format: MeasurementFormat;
  setFormat: (format: MeasurementFormat) => void;
  init: () => Promise<void>;
}

export const useMeasurementStore = create<MeasurementState>((set) => ({
  format: "decimal",
  setFormat: (format) => {
    set({ format });
    AsyncStorage.setItem(KEY, format).catch(() => {});
  },
  init: async () => {
    try {
      const saved = await AsyncStorage.getItem(KEY);
      if (saved === "decimal" || saved === "fraction") set({ format: saved });
    } catch {}
  },
}));
