import { create } from 'zustand';
import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const DARK_MODE_KEY = '@hain_dark_mode';

interface UIState {
  isDarkMode: boolean;
  isOnline: boolean;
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
  showModal: (modalId: string) => void;
  hideModal: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  hideToast: () => void;
  setTabBarHidden: (hidden: boolean) => void;
}

export const useUIStore = create<UIState>((set, get) => ({
  isDarkMode: false,
  isOnline: true,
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

  initDarkMode: async () => {
    try {
      const stored = await AsyncStorage.getItem(DARK_MODE_KEY);
      if (stored !== null) {
        const value = JSON.parse(stored) as boolean;
        set({ isDarkMode: value });
        Appearance.setColorScheme(value ? 'dark' : 'light');
      }
    } catch {}
  },

  setOnlineStatus: (status) => set({ isOnline: status }),
  showModal: (modalId) => set({ activeModal: modalId }),
  hideModal: () => set({ activeModal: null }),
  showToast: (message, type = 'info') =>
    set({ toast: { message, type, visible: true } }),
  hideToast: () => set({ toast: null }),
  setTabBarHidden: (hidden) => set({ isTabBarHidden: hidden }),
}));
