import { Platform } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { feedApi } from "../../api/feedApi";

type NotificationTapHandler = (data: Record<string, any>) => void;
type ForegroundToastHandler = (data: Record<string, any>, body?: string) => void;
type ExpoNotificationsModule = typeof import("expo-notifications");

let notificationsModule: ExpoNotificationsModule | null = null;
let responseSubscription: { remove: () => void } | null = null;
let receivedSubscription: { remove: () => void } | null = null;
let foregroundToastHandler: ForegroundToastHandler | null = null;
let tapToastHandler: ForegroundToastHandler | null = null;
// Each tapped notification is handled once (the launch tap can arrive both
// through the listener and getLastNotificationResponseAsync).
const handledResponseIds = new Set<string>();
// Screens that want to know a push just arrived (e.g. refresh the bell count).
const receivedListeners = new Set<(data: Record<string, any>) => void>();

// Expo Go on Android has no push notifications (and, since SDK 58, not the
// native modules expo-notifications loads). appOwnership is deprecated and
// no longer set, so check executionEnvironment.
function isAndroidExpoGo(): boolean {
  return (
    Platform.OS === "android" &&
    (Constants.executionEnvironment === ExecutionEnvironment.StoreClient || Constants.appOwnership === "expo")
  );
}

// Set when expo-notifications can't load in this app (e.g. a native module
// missing in Expo Go), so we don't retry on every call.
let notificationsUnavailable = false;

async function getNotificationsModule(): Promise<ExpoNotificationsModule | null> {
  if (Platform.OS === "web" || isAndroidExpoGo() || notificationsUnavailable) return null;
  if (notificationsModule) return notificationsModule;

  try {
    notificationsModule = await import("expo-notifications");
  } catch (err) {
    // Notifications are off in this build; the rest of the app keeps working.
    notificationsUnavailable = true;
    console.log("[Notifications] Not available in this app:", err);
    return null;
  }
  notificationsModule.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  return notificationsModule;
}

function getProjectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ||
    Constants.easConfig?.projectId ||
    undefined
  );
}

export class NotificationService {
  static async initialize(onTap?: NotificationTapHandler): Promise<void> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return;

    if (responseSubscription) {
      responseSubscription.remove();
      responseSubscription = null;
    }
    if (receivedSubscription) {
      receivedSubscription.remove();
      receivedSubscription = null;
    }

    receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      const data = (notification.request.content.data || {}) as Record<string, any>;
      const body = notification.request.content.body ?? undefined;
      foregroundToastHandler?.(data, body);
      receivedListeners.forEach((listener) => listener(data));
    });
    responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const responseId = response.notification.request.identifier;
      if (handledResponseIds.has(responseId)) return;
      handledResponseIds.add(responseId);
      const data = (response.notification.request.content.data || {}) as Record<string, any>;
      const body = response.notification.request.content.body ?? undefined;
      // Show toast first, then navigate
      tapToastHandler?.(data, body);
      onTap?.(data);
    });

    // The app was opened by tapping a notification while it was closed.
    try {
      const launch = await Notifications.getLastNotificationResponseAsync();
      const launchId = launch?.notification.request.identifier;
      if (launch && launchId && !handledResponseIds.has(launchId)) {
        handledResponseIds.add(launchId);
        onTap?.((launch.notification.request.content.data || {}) as Record<string, any>);
        // Don't replay it on the next launch.
        Notifications.clearLastNotificationResponseAsync?.().catch(() => {});
      }
    } catch {}
  }

  /** Runs `listener` whenever a push arrives while the app is open. */
  static addReceivedListener(listener: (data: Record<string, any>) => void): () => void {
    receivedListeners.add(listener);
    return () => {
      receivedListeners.delete(listener);
    };
  }

  /** The red number on the app icon (0 clears it). */
  static async setBadgeCount(count: number): Promise<void> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return;
    try {
      await Notifications.setBadgeCountAsync(Math.max(0, count));
    } catch {}
  }

  /** Sets the app icon badge to the server's unread count. */
  static async syncBadge(): Promise<void> {
    try {
      await this.setBadgeCount(await feedApi.getUnreadNotificationCount());
    } catch {}
  }

  static setForegroundToastHandler(handler: ForegroundToastHandler | null): void {
    foregroundToastHandler = handler;
  }

  static setTapToastHandler(handler: ForegroundToastHandler | null): void {
    tapToastHandler = handler;
  }

  static async requestPermissions(): Promise<boolean> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return false;

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;

    if (existing.status !== "granted") {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }

    return finalStatus === "granted";
  }

  static async registerPushToken(): Promise<string | null> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return null;

    const hasPermission = await this.requestPermissions();
    if (!hasPermission) return null;

    if (Platform.OS === "android") {
      await this.setupAndroidChannel();
    }

    // Expo Go on Android doesn't support Expo push tokens — permission request
    // still works (shows the dialog) but getExpoPushTokenAsync will throw.
    // Catch it so we don't crash the app.
    try {
      const projectId = getProjectId();
      const tokenResponse = await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined,
      );
      const token = tokenResponse.data;
      await feedApi.registerPushToken(token, Platform.OS);
      return token;
    } catch (err) {
      console.log("[PushToken] Could not get push token (Expo Go limitation):", err);
      return null;
    }
  }

  static async setupAndroidChannel(): Promise<void> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return;
    if (Platform.OS !== "android") return;
    await Notifications.setNotificationChannelAsync("default", {
      name: "Activity",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#1B4332",
    });
  }

  static async scheduleNotification(
    title: string,
    body: string,
    trigger: unknown,
    data?: Record<string, any>,
  ): Promise<string> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return "notifications-unavailable";

    return Notifications.scheduleNotificationAsync({
      content: { title, body, data },
      trigger: trigger as any,
    });
  }

  static async cancelNotification(notificationId: string): Promise<void> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return;

    await Notifications.cancelScheduledNotificationAsync(notificationId);
  }

  static async cancelAllNotifications(): Promise<void> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return;

    await Notifications.cancelAllScheduledNotificationsAsync();
  }

  static async getAllScheduledNotifications(): Promise<unknown[]> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return [];

    return Notifications.getAllScheduledNotificationsAsync();
  }

  static async showNotification(
    title: string,
    body: string,
    data?: Record<string, any>,
  ): Promise<void> {
    const Notifications = await getNotificationsModule();
    if (!Notifications) return;

    await Notifications.scheduleNotificationAsync({
      content: { title, body, data },
      trigger: null,
    });
  }
}

export default NotificationService;
