import AsyncStorage from "@react-native-async-storage/async-storage";

const ACCESS_TOKEN_KEY = "authAccessToken";
const REFRESH_TOKEN_KEY = "authRefreshToken";
const REMEMBER_ME_KEY = "authRememberMe";
const LEGACY_TOKEN_KEY = "authToken";
const CACHED_USER_KEY = "authCachedUser";
// Login-screen preference, kept across logouts (clearSession leaves it alone).
const REMEMBER_PREF_KEY = "loginRememberMePref";
const REMEMBERED_EMAIL_KEY = "loginRememberedEmail";

let memoryAccessToken: string | null = null;
let memoryRefreshToken: string | null = null;
let memoryRememberMe = false;

export async function getAccessToken(): Promise<string | null> {
  if (memoryAccessToken) {
    return memoryAccessToken;
  }

  const stored = await AsyncStorage.getItem(ACCESS_TOKEN_KEY);
  if (stored) {
    memoryAccessToken = stored;
  }
  return stored;
}

export async function getRefreshToken(): Promise<string | null> {
  if (memoryRefreshToken) {
    return memoryRefreshToken;
  }

  const stored = await AsyncStorage.getItem(REFRESH_TOKEN_KEY);
  if (stored) {
    memoryRefreshToken = stored;
  }
  return stored;
}

export async function shouldRememberSession(): Promise<boolean> {
  if (memoryRememberMe) {
    return true;
  }

  const stored = await AsyncStorage.getItem(REMEMBER_ME_KEY);
  const remember = stored === "true";
  memoryRememberMe = remember;
  return remember;
}

export async function persistSession(
  accessToken: string,
  refreshToken: string,
  rememberMe: boolean,
): Promise<void> {
  memoryAccessToken = accessToken;
  memoryRefreshToken = refreshToken;
  memoryRememberMe = rememberMe;

  await AsyncStorage.removeItem(LEGACY_TOKEN_KEY);

  if (rememberMe) {
    // Only persist to disk when the user opted in, so the session survives
    // app restarts. Otherwise tokens live only in memory for this run.
    await AsyncStorage.multiSet([
      [ACCESS_TOKEN_KEY, accessToken],
      [REFRESH_TOKEN_KEY, refreshToken],
      [REMEMBER_ME_KEY, "true"],
    ]);
  } else {
    await AsyncStorage.multiRemove([
      ACCESS_TOKEN_KEY,
      REFRESH_TOKEN_KEY,
      REMEMBER_ME_KEY,
    ]);
  }
}

export async function updateAccessToken(accessToken: string): Promise<void> {
  memoryAccessToken = accessToken;
  if (memoryRememberMe) {
    await AsyncStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  }
}

export async function updateRefreshToken(refreshToken: string): Promise<void> {
  memoryRefreshToken = refreshToken;
  if (memoryRememberMe) {
    await AsyncStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
}

export async function clearSession(): Promise<void> {
  memoryAccessToken = null;
  memoryRefreshToken = null;
  memoryRememberMe = false;
  await AsyncStorage.multiRemove([
    LEGACY_TOKEN_KEY,
    ACCESS_TOKEN_KEY,
    REFRESH_TOKEN_KEY,
    REMEMBER_ME_KEY,
    CACHED_USER_KEY,
  ]);
}

/**
 * Last known user profile, kept only for remembered sessions. Lets the app
 * reopen straight to Home when the network is down at launch, instead of
 * bouncing a still-valid session back to Login.
 */
export async function cacheUserSnapshot(user: unknown): Promise<void> {
  if (!(await shouldRememberSession())) return;
  try {
    await AsyncStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
  } catch {}
}

export async function getCachedUserSnapshot<T>(): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** The login screen's "Remember me" choice and email. Off when never set. */
export async function getLoginPreference(): Promise<{ rememberMe: boolean; email: string }> {
  try {
    const [[, pref], [, email]] = await AsyncStorage.multiGet([REMEMBER_PREF_KEY, REMEMBERED_EMAIL_KEY]);
    const rememberMe = pref === "true";
    return { rememberMe, email: rememberMe ? email ?? "" : "" };
  } catch {
    return { rememberMe: false, email: "" };
  }
}

export async function saveLoginPreference(rememberMe: boolean, email: string): Promise<void> {
  try {
    if (rememberMe) {
      await AsyncStorage.multiSet([[REMEMBER_PREF_KEY, "true"], [REMEMBERED_EMAIL_KEY, email]]);
    } else {
      await AsyncStorage.setItem(REMEMBER_PREF_KEY, "false");
      await AsyncStorage.removeItem(REMEMBERED_EMAIL_KEY);
    }
  } catch {}
}
