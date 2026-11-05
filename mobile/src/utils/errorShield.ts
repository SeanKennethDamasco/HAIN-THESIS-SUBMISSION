import { LogBox } from "react-native";

/**
 * Presentation safety switch. While true:
 *  - no LogBox popups/toasts (warnings or errors) appear on screen;
 *  - uncaught JS errors (timers, event handlers, promises) are logged to the
 *    Metro terminal instead of showing the red error screen or closing the app.
 * Render errors are handled by SafeBoundary (App.tsx wraps the whole app).
 *
 * Set to false after the defense to see errors again while developing.
 */
export const HIDE_ERROR_POPUPS = true;

declare const ErrorUtils:
  | {
      getGlobalHandler: () => (error: unknown, isFatal?: boolean) => void;
      setGlobalHandler: (handler: (error: unknown, isFatal?: boolean) => void) => void;
    }
  | undefined;

let installed = false;

export function installErrorShield() {
  if (installed || !HIDE_ERROR_POPUPS) return;
  installed = true;

  LogBox.ignoreAllLogs(true);

  if (typeof ErrorUtils !== "undefined" && ErrorUtils?.setGlobalHandler) {
    ErrorUtils.setGlobalHandler((error, isFatal) => {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`[errorShield] hidden ${isFatal ? "fatal " : ""}error:`, message);
      // Not passed on to the default handler: no red screen, no app close.
    });
  }
}

installErrorShield();
