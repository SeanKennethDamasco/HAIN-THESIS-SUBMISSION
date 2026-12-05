import { useCallback } from "react";
import { useNavigation } from "@react-navigation/native";
import { useAuthStore } from "../store/authStore";

/**
 * Opens a user's public profile from any screen (feed, comments, search,
 * notifications, followers list, pantry, etc.).
 *
 * - Your own id opens the Profile tab instead of the public view.
 * - Uses the nearest navigator that has a UserProfile screen (Feed or
 *   Profile stack), so Back returns to where you came from; screens outside
 *   those stacks fall back to the Feed stack's UserProfile.
 */
export function navigateToProfile(
  navigation: any,
  userId: string | null | undefined,
  currentUserId?: string | null,
) {
  if (!userId || !navigation) return;

  if (currentUserId && userId === currentUserId) {
    navigation.navigate("Main", { screen: "ProfileTab" });
    return;
  }

  let nav = navigation;
  while (nav) {
    const routeNames: string[] | undefined = nav.getState?.()?.routeNames;
    if (routeNames?.includes("UserProfile")) {
      navigation.navigate("UserProfile", { userId });
      return;
    }
    nav = nav.getParent?.();
  }

  navigation.navigate("Main", {
    screen: "FeedTab",
    params: { screen: "UserProfile", params: { userId } },
  });
}

/** Hook form: `const openProfile = useNavigateToProfile(); openProfile(id);` */
export function useNavigateToProfile() {
  const navigation = useNavigation<any>();
  const currentUserId = useAuthStore((s) => s.user?.user_id);
  return useCallback(
    (userId: string | null | undefined) => navigateToProfile(navigation, userId, currentUserId),
    [navigation, currentUserId],
  );
}
