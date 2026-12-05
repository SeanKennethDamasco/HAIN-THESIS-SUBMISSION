import { hainAlert } from "../components/hainAlert";
import { useUIStore } from "../store/uiStore";
import { flushOutbox, getPendingCount } from "./offlineSync";

/**
 * Logout confirmation that knows about offline changes. If pantry/grocery
 * changes are still waiting, it first tries to sync them (when online); if
 * some remain, it warns that they'll sync the next time this user signs in
 * on this phone — nothing is deleted.
 */
export async function confirmLogout(logout: () => Promise<void> | void) {
  if (useUIStore.getState().isOnline) {
    await flushOutbox().catch(() => {});
  }
  const pending = await getPendingCount();

  if (pending > 0) {
    hainAlert(
      "Unsynced Changes",
      `${pending} change${pending !== 1 ? "s" : ""} to your pantry or grocery list ${pending !== 1 ? "aren't" : "isn't"} saved yet. ${pending !== 1 ? "They'll" : "It'll"} sync the next time you sign in on this phone.`,
      [
        { text: "Stay Signed In", style: "cancel" },
        { text: "Log Out Anyway", style: "destructive", onPress: () => { logout(); } },
      ],
      { variant: "warning" },
    );
    return;
  }

  hainAlert("Log Out", "Are you sure you want to log out?", [
    { text: "Cancel", style: "cancel" },
    { text: "Log Out", style: "destructive", onPress: () => { logout(); } },
  ]);
}
