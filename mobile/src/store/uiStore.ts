import { create } from 'zustand';
import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const DARK_MODE_KEY = '@hain_dark_mode';

/**
 * What the top connection banner should say, or null to hide it.
 * - offline: the device has no network at all (NetInfo)
 * - slow: a request has been pending for a while
 * - unreachable: a request failed without any server response
 */
export type ConnectionIssue = "offline" | "slow" | "unreachable" | null;

interface UIState {
  isDarkMode: boolean;
  isOnline: boolean;
  connectionIssue: ConnectionIssue;
  activeModal: string | null;
  toast: {
    message: string;
    type: 'success' | 'error' | 'info';
    visible: boolean;
  } | null;
  isTabBarHidden: boolean;

  // Actions
  toggleDarkMode: () => void;
  setDarkMode: (value: boolean) => void;
  initDarkMode: () => Promise<void>;
  setOnlineStatus: (status: boolean) => void;
  setConnectionIssue: (issue: ConnectionIssue) => void;
  showModal: (modalId: string) => void;
  hideModal: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  hideToast: () => void;
  setTabBarHidden: (hidden: boolean) => void;
}

export const useUIStore = create<UIState>((set, get) => ({
  isDarkMode: false,
  isOnline: true,
  connectionIssue: null,
  activeModal: null,
  toast: null,
  isTabBarHidden: false,

  toggleDarkMode: () => {
    const next = !get().isDarkMode;
    set({ isDarkMode: next });
    Appearance.setColorScheme(next ? 'dark' : 'light');
    AsyncStorage.setItem(DARK_MODE_KEY, JSON.stringify(next)).catch(() => {});
  },

  setDarkMode: (value: boolean) => {
    set({ isDarkMode: value });
    Appearance.setColorScheme(value ? 'dark' : 'light');
  },

  // Dark mode was removed from Settings (no dark interface design yet), so
  // always start in light mode — including for users who turned it on
  // earlier, and regardless of the phone's system theme (NativeWind's
  // dark: classes follow Appearance).
  initDarkMode: async () => {
    set({ isDarkMode: false });
    Appearance.setColorScheme('light');
    AsyncStorage.removeItem(DARK_MODE_KEY).catch(() => {});
  },

  setOnlineStatus: (status) =>
    set((state) => ({
      isOnline: status,
      // Going offline always shows the banner; coming back clears it.
      connectionIssue: status ? (state.connectionIssue === "offline" ? null : state.connectionIssue) : "offline",
    })),
  setConnectionIssue: (issue) =>
    set((state) => ({
      // While there's no network at all, keep saying so.
      connectionIssue: !state.isOnline && issue !== null ? "offline" : issue,
    })),
  showModal: (modalId) => set({ activeModal: modalId }),
  hideModal: () => set({ activeModal: null }),
  showToast: (message, type = 'info') =>
    set({ toast: { message, type, visible: true } }),
  hideToast: () => set({ toast: null }),
  setTabBarHidden: (hidden) => set({ isTabBarHidden: hidden }),
}));
