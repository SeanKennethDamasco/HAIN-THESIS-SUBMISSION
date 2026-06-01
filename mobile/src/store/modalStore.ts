import { create } from "zustand";

export type ModalButton = {
  label: string;
  onPress: () => void;
  style?: "primary" | "secondary" | "danger";
};

export type ModalConfig = {
  title: string;
  message?: string;
  imageUrl?: string;
  buttons: ModalButton[];
};

interface ModalState {
  visible: boolean;
  config: ModalConfig | null;
  showModal: (config: ModalConfig) => void;
  hideModal: () => void;
}

export const useModalStore = create<ModalState>((set) => ({
  visible: false,
  config: null,
  showModal: (config) => set({ visible: true, config }),
  hideModal: () => set({ visible: false, config: null }),
}));
