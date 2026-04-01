import { create } from 'zustand';

interface UIState {
  isDarkMode: boolean;
  isOnline: boolean;
  activeModal: string | null;
  toast: {
    message: string;
    type: 'success' | 'error' | 'info';
    visible: boolean;
  } | null;

  // Actions
  toggleDarkMode: () => void;
  setOnlineStatus: (status: boolean) => void;
  showModal: (modalId: string) => void;
  hideModal: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  hideToast: () => void;
  setTabBarHidden: (hidden: boolean) => void;
  isTabBarHidden: boolean;
}

export const useUIStore = create<UIState>((set) => ({
  isDarkMode: false,
  isOnline: true,
  activeModal: null,
  toast: null,
  isTabBarHidden: false,

  toggleDarkMode: () =>
    set((state) => ({ isDarkMode: !state.isDarkMode })),

  setOnlineStatus: (status) =>
    set({ isOnline: status }),

  showModal: (modalId) =>
    set({ activeModal: modalId }),

  hideModal: () =>
    set({ activeModal: null }),

  showToast: (message, type = 'info') =>
    set({
      toast: {
        message,
        type,
        visible: true,
      },
    }),

  hideToast: () =>
    set({ toast: null }),

  setTabBarHidden: (hidden) =>
    set({ isTabBarHidden: hidden }),
}));
