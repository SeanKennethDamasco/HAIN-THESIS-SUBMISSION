import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useUIStore } from "../store/uiStore";

// Optional: Uncomment when ready to use
// import NetInfo from '@react-native-community/netinfo';

interface PendingAction {
  id: string;
  type: string;
  data: any;
  timestamp: number;
}

const PENDING_ACTIONS_KEY = "@pending_actions";

/**
 * Custom hook to handle offline data synchronization
 */
export const useOfflineSync = () => {
  const { isOnline } = useUIStore();
  // const { isOnline, setOnlineStatus } = useUIStore();
  const [pendingActions, setPendingActions] = useState<PendingAction[]>([]);

  useEffect(() => {
    // Load pending actions from storage
    loadPendingActions();

    // TODO: Uncomment when NetInfo is needed
    /*
    const unsubscribe = NetInfo.addEventListener((state) => {
      setOnlineStatus(state.isConnected ?? false);
      if (state.isConnected) {
        syncPendingActions();
      }
    });
    return () => {
      unsubscribe();
    };
    */
  }, []);

  const loadPendingActions = async () => {
    try {
      const stored = await AsyncStorage.getItem(PENDING_ACTIONS_KEY);
      if (stored) {
        setPendingActions(JSON.parse(stored));
      }
    } catch (error) {
      console.error("Failed to load pending actions:", error);
    }
  };

  const savePendingActions = async (actions: PendingAction[]) => {
    try {
      await AsyncStorage.setItem(PENDING_ACTIONS_KEY, JSON.stringify(actions));
    } catch (error) {
      console.error("Failed to save pending actions:", error);
    }
  };

  const addPendingAction = async (type: string, data: any) => {
    const action: PendingAction = {
      id: Date.now().toString(),
      type,
      data,
      timestamp: Date.now(),
    };

    const updated = [...pendingActions, action];
    setPendingActions(updated);
    await savePendingActions(updated);
  };

  const syncPendingActions = async () => {
    if (pendingActions.length === 0) return;

    console.log(`Syncing ${pendingActions.length} pending actions...`);

    // TODO: Implement actual sync logic based on action types
    // For now, just clear the queue
    setPendingActions([]);
    await AsyncStorage.removeItem(PENDING_ACTIONS_KEY);
  };

  return {
    isOnline,
    pendingActions,
    addPendingAction,
    syncPendingActions,
  };
};

export default useOfflineSync;
