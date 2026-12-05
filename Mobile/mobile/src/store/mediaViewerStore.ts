import { create } from "zustand";

/**
 * Android only: screens render <MediaViewerModal> as usual, but the viewer
 * itself is drawn once by <MediaViewerHost> at the app root (above every
 * navigator), because a VideoView inside a screen or a <Modal> plays audio
 * without showing the picture. `owner` identifies which mounted screen
 * instance currently controls the viewer, since several tab screens (Feed,
 * Profile, ...) keep their <MediaViewerModal> mounted at the same time.
 */
interface MediaViewerState {
  owner: symbol | null;
  props: Record<string, any> | null;
  show: (owner: symbol, props: Record<string, any>) => void;
  release: (owner: symbol) => void;
}

export const useMediaViewerStore = create<MediaViewerState>((set, get) => ({
  owner: null,
  props: null,
  show: (owner, props) => set({ owner, props }),
  release: (owner) => {
    if (get().owner === owner) set({ owner: null, props: null });
  },
}));
