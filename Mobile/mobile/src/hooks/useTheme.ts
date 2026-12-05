import { useUIStore } from "../store/uiStore";

/**
 * Returns theme-aware color values for use in inline styles.
 * For NativeWind className props, use dark: variants directly.
 */
export const useTheme = () => {
  const isDark = useUIStore((s) => s.isDarkMode);

  return {
    isDark,
    // Backgrounds
    bg: isDark ? "#0f0f0f" : "#ffffff",
    bgSurface: isDark ? "#1c1c1e" : "#f9fafb",
    bgCard: isDark ? "#1c1c1e" : "#ffffff",
    bgInput: isDark ? "#2c2c2e" : "#f9fafb",
    bgSubtle: isDark ? "#2c2c2e" : "#f3f4f6",
    bgMuted: isDark ? "#3a3a3c" : "#e5e7eb",
    // Text
    text: isDark ? "#f2f2f7" : "#111827",
    textSecondary: isDark ? "#ebebf5cc" : "#374151",
    textMuted: isDark ? "#8e8e93" : "#6b7280",
    textFaint: isDark ? "#636366" : "#9ca3af",
    // Borders
    border: isDark ? "#2c2c2e" : "#e5e7eb",
    borderSubtle: isDark ? "#38383a" : "#f3f4f6",
    // Brand
    primary: "#194132",
    primaryLight: isDark ? "#1a3329" : "#f0fdf4",
    // Divider
    divider: isDark ? "#2c2c2e" : "#f3f4f6",
  } as const;
};
