import { useAuthStore } from "../store/authStore";

/**
 * A phone-storage key for the signed-in account ("hain_recent_searches_v2"
 * → "hain_recent_searches_v2:<user id>"), so two accounts on one phone
 * never see each other's search history, grocery folders or active plan.
 */
export const userStorageKey = (base: string): string => {
  const id = useAuthStore.getState().user?.user_id;
  return id ? `${base}:${id}` : base;
};
