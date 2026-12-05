import { hainAlert } from "../components/hainAlert";
import { PLAN_NAMES, planLimits, upgradePlanFor } from "../constants/planLimits";
import { rootNavigationRef } from "../navigation/RootNavigator";
import { useAuthStore } from "../store/authStore";
import { useGroceryStore } from "../store/groceryStore";

/** The signed-in user's plan ("free" when signed out or unknown). */
export const currentTier = (): string => useAuthStore.getState().user?.subscription_tier ?? "free";

/** Opens Profile → Subscriptions with a plan preselected. */
export function openPlans(initialPlan: "basic" | "pro" = "basic") {
  if (!rootNavigationRef.isReady()) return;
  (rootNavigationRef as any).navigate("Main", {
    screen: "ProfileTab",
    params: { screen: "Subscriptions", params: { initialPlan } },
  });
}

/**
 * "You've hit your plan's limit" with a See Plans button. `tier` is the
 * user's current plan; the prompt suggests the next one up.
 */
export function showPlanLimit({
  title = "Plan Limit Reached",
  message,
  tier,
  icon = "lock-closed-outline",
}: {
  title?: string;
  message: string;
  tier?: string | null;
  icon?: string;
}) {
  const next = upgradePlanFor(tier ?? currentTier());
  hainAlert(
    title,
    `${message} Upgrade to HAIN ${PLAN_NAMES[next]} for more.`,
    [
      { text: "Not now", style: "cancel" },
      { text: "See Plans", onPress: () => openPlans(next === "pro" ? "pro" : "basic") },
    ],
    { icon, variant: "warning" },
  );
}

/** For API errors: shows the upgrade prompt when the server says a plan limit was hit. */
export function handlePlanLimitError(error: any, tier: string | null = currentTier()): boolean {
  const data = error?.response?.data;
  if (!data?.limit_reached) return false;
  // Server messages end with their own "Upgrade …" line; the prompt adds one.
  const message = String(data.error || "You've reached your plan's limit.").replace(/\s*Upgrade[^.]*\.?\s*$/, "");
  showPlanLimit({ message, tier });
  return true;
}

/**
 * Grocery folders live on the phone, so their limit is checked here.
 * Returns false (and shows the upgrade prompt) when the plan is full.
 */
export function ensureGroceryFolderRoom(): boolean {
  const tier = currentTier();
  const cap = planLimits(tier).groceryFolders;
  if (useGroceryStore.getState().folders.length < cap) return true;
  showPlanLimit({
    message: `Your plan allows ${cap} grocery folders. Delete one to make room.`,
    tier,
    icon: "folder-outline",
  });
  return false;
}
