import { hainAlert } from "../components/hainAlert";

/**
 * Legacy modal API — kept so existing callers keep working, but it now opens
 * the shared HAIN dialog (see components/hainAlert.ts) instead of its own
 * separately-styled modal.
 */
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

const showModal = (config: ModalConfig) =>
  hainAlert(
    config.title,
    config.message,
    config.buttons.map((b) => ({
      text: b.label,
      onPress: b.onPress,
      style: b.style === "danger" ? "destructive" : b.style === "secondary" ? "cancel" : "default",
    })),
    { imageUrl: config.imageUrl },
  );

const state = { showModal, hideModal: () => {} };

/** Same shape as before: `const { showModal } = useModalStore();` */
export const useModalStore = Object.assign(
  <T = typeof state>(selector?: (s: typeof state) => T): T =>
    (selector ? selector(state) : state) as T,
  { getState: () => state },
);
