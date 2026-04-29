import AsyncStorage from "@react-native-async-storage/async-storage";

const PROFILE_COMPLETION_BYPASS_KEY_PREFIX = "@hain_profile_completion_bypass:";

function getKey(userId: string) {
  return `${PROFILE_COMPLETION_BYPASS_KEY_PREFIX}${userId}`;
}

export async function getProfileCompletionBypass(userId?: string | null): Promise<boolean> {
  if (!userId) {
    return false;
  }

  const value = await AsyncStorage.getItem(getKey(userId));
  return value === "true";
}

export async function setProfileCompletionBypass(userId?: string | null): Promise<void> {
  if (!userId) {
    return;
  }

  await AsyncStorage.setItem(getKey(userId), "true");
}

export async function clearProfileCompletionBypass(userId?: string | null): Promise<void> {
  if (!userId) {
    return;
  }

  await AsyncStorage.removeItem(getKey(userId));
}
