import { TurboModuleRegistry } from "react-native";

type GoogleSigninPackage = typeof import("@react-native-google-signin/google-signin");

/**
 * Google Sign-In needs the native `RNGoogleSignin` module, which only exists in
 * our own builds (`expo run:*`, dev client, EAS APK/IPA) — not in Expo Go.
 * Importing the package in Expo Go crashes the app at startup, so we check for
 * the native module first and only `require` the package when it's there.
 * `null` means Google Sign-In is unavailable and the UI should hide it.
 */
function loadGoogleSignin(): GoogleSigninPackage | null {
  if (TurboModuleRegistry.get("RNGoogleSignin") == null) return null;

  const pkg: GoogleSigninPackage = require("@react-native-google-signin/google-signin");
  pkg.GoogleSignin.configure({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  });
  return pkg;
}

export const googleSignin = loadGoogleSignin();
