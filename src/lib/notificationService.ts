import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

export const KERETAKU_CHANNEL_ID = "keretaku-alerts";
export const DEFAULT_CHANNEL_ID = "default";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    priority: Notifications.AndroidNotificationPriority.HIGH,
  }),
});

export interface NotificationSetupResult {
  granted: boolean;
  isDevice: boolean;
  status: Notifications.PermissionStatus | "unsupported";
  channelId: string;
  message?: string;
}

export interface PushTokenResult {
  token: string | null;
  isDevice: boolean;
  projectId: string | null;
  error?: string;
}

export interface DepartureReminderData {
  bookingId?: string;
  kodeBooking?: string;
  route?: string;
}

const bookingReminderRegistry = new Map<string, string>();

export function setBookingReminderId(
  bookingKey: string,
  notificationId: string,
): void {
  if (!bookingKey || !notificationId) return;
  bookingReminderRegistry.set(bookingKey, notificationId);
}

export function getBookingReminderId(bookingKey: string): string | undefined {
  return bookingReminderRegistry.get(bookingKey);
}

export function removeBookingReminderId(bookingKey: string): void {
  bookingReminderRegistry.delete(bookingKey);
}

export function getAllBookingReminders(): Record<string, string> {
  return Object.fromEntries(bookingReminderRegistry.entries());
}

export function getEasProjectId(): string | null {
  const fromExpoConfig = Constants.expoConfig?.extra?.eas?.projectId;
  const fromEasConfig = Constants.easConfig?.projectId;
  if (typeof fromExpoConfig === "string" && fromExpoConfig.trim().length > 0) {
    return fromExpoConfig.trim();
  }
  if (typeof fromEasConfig === "string" && fromEasConfig.trim().length > 0) {
    return fromEasConfig.trim();
  }
  return null;
}

export async function setupDeviceAndChannel(): Promise<NotificationSetupResult> {
  if (Platform.OS === "web") {
    return {
      granted: false,
      isDevice: false,
      status: "unsupported",
      channelId: KERETAKU_CHANNEL_ID,
      message:
        "Notifikasi native Expo tidak didukung di browser web. Uji di perangkat Android/iOS (Expo Go / Dev Build).",
    };
  }

  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(KERETAKU_CHANNEL_ID, {
        name: "Notifikasi Keretaku",
        description:
          "Peringatan pemesanan tiket dan pengingat keberangkatan kereta.",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#087CF0",
        sound: "default",
      });

      await Notifications.setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
        name: "Umum",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#087CF0",
        sound: "default",
      });
    }

    const existingPermission = await Notifications.getPermissionsAsync();
    let finalStatus = existingPermission.status;

    if (finalStatus !== "granted") {
      const requestedPermission = await Notifications.requestPermissionsAsync();
      finalStatus = requestedPermission.status;
    }

    const isPhysicalDevice = Device.isDevice;

    if (finalStatus !== "granted") {
      return {
        granted: false,
        isDevice: isPhysicalDevice,
        status: finalStatus,
        channelId: KERETAKU_CHANNEL_ID,
        message:
          "Izin notifikasi belum diberikan. Aktifkan izin notifikasi di pengaturan perangkat.",
      };
    }

    return {
      granted: true,
      isDevice: isPhysicalDevice,
      status: finalStatus,
      channelId: KERETAKU_CHANNEL_ID,
      message: isPhysicalDevice
        ? undefined
        : "Berjalan di emulator/simulator. Notifikasi lokal dapat diuji, namun remote Push Token membutuhkan perangkat fisik.",
    };
  } catch (err: any) {
    return {
      granted: false,
      isDevice: Device.isDevice,
      status: Notifications.PermissionStatus.UNDETERMINED,
      channelId: KERETAKU_CHANNEL_ID,
      message: err?.message || "Gagal menyiapkan channel dan izin notifikasi.",
    };
  }
}

export async function fetchDevicePushToken(): Promise<PushTokenResult> {
  const projectId = getEasProjectId();

  if (Platform.OS === "web") {
    return {
      token: null,
      isDevice: false,
      projectId,
      error: "Pengambilan ExponentPushToken hanya tersedia di Android/iOS.",
    };
  }

  if (!Device.isDevice) {
    return {
      token: null,
      isDevice: false,
      projectId,
      error:
        "Harus menggunakan perangkat fisik (Device.isDevice = true) untuk mendapatkan ExponentPushToken.",
    };
  }

  const setup = await setupDeviceAndChannel();
  if (!setup.granted) {
    return {
      token: null,
      isDevice: true,
      projectId,
      error: setup.message || "Izin notifikasi ditolak.",
    };
  }

  try {
    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    return {
      token: tokenResponse.data,
      isDevice: true,
      projectId,
    };
  } catch (err: any) {
    return {
      token: null,
      isDevice: true,
      projectId,
      error:
        err?.message ||
        "Gagal mengambil ExponentPushToken. Pastikan projectId EAS sudah dikonfigurasi di app.json (extra.eas.projectId).",
    };
  }
}

export async function sendBookingSuccessNotification(
  trainName: string,
  bookingCode: string,
): Promise<string | null> {
  if (Platform.OS === "web") return null;

  const setup = await setupDeviceAndChannel();
  if (!setup.granted) return null;

  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: "Tiket Keretaku Berhasil Dipesan! 🚆",
        body: `${trainName} (Kode: ${bookingCode}) telah lunas. Ketuk untuk melihat e-tiket Anda.`,
        sound: "default",
        priority: Notifications.AndroidNotificationPriority.HIGH,
        data: {
          screen: "/?tab=tiket",
          kodeBooking: bookingCode,
          trainName,
          type: "booking_success",
        },
      },
      trigger: null,
    });
    return notificationId;
  } catch (err) {
    console.warn("Gagal mengirim notifikasi instan pemesanan:", err);
    return null;
  }
}

export async function scheduleDepartureReminder(
  trainName: string,
  seconds: number = 20,
  extraData?: DepartureReminderData,
): Promise<string | null> {
  if (Platform.OS === "web") return null;

  const setup = await setupDeviceAndChannel();
  if (!setup.granted) return null;

  const safeSeconds = Math.max(1, Math.round(seconds));
  const routeSuffix = extraData?.route ? ` (${extraData.route})` : "";
  const codeSuffix = extraData?.kodeBooking
    ? ` • Kode ${extraData.kodeBooking}`
    : "";

  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: "Pengingat Keberangkatan Kereta ⏰",
        body: `Kereta ${trainName}${routeSuffix}${codeSuffix} akan segera berangkat. Siapkan e-tiket & identitas Anda!`,
        sound: "default",
        priority: Notifications.AndroidNotificationPriority.HIGH,
        data: {
          screen: "/?tab=tiket",
          trainName,
          bookingId: extraData?.bookingId,
          kodeBooking: extraData?.kodeBooking,
          type: "departure_reminder",
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: safeSeconds,
        repeats: false,
        channelId: KERETAKU_CHANNEL_ID,
      },
    });

    if (extraData?.bookingId) {
      setBookingReminderId(extraData.bookingId, notificationId);
    }
    if (extraData?.kodeBooking) {
      setBookingReminderId(extraData.kodeBooking, notificationId);
    }

    return notificationId;
  } catch (err) {
    console.warn("Gagal menjadwalkan pengingat keberangkatan:", err);
    return null;
  }
}

export async function cancelDepartureReminder(
  notificationId: string,
): Promise<boolean> {
  if (!notificationId || Platform.OS === "web") return false;

  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
    for (const [key, id] of bookingReminderRegistry.entries()) {
      if (id === notificationId) {
        bookingReminderRegistry.delete(key);
      }
    }
    return true;
  } catch (err) {
    console.warn("Gagal membatalkan pengingat keberangkatan:", err);
    return false;
  }
}

export const DAILY_REMINDER_ID = "keretaku-daily-reminder";

export async function isDailyReminderActive(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return scheduled.some((item) => item.identifier === DAILY_REMINDER_ID);
  } catch (err) {
    console.warn("Gagal memeriksa status pengingat harian:", err);
    return false;
  }
}

export async function toggleDailyReminder(
  enabled: boolean,
  hour: number = 8,
  minute: number = 0,
): Promise<boolean> {
  if (Platform.OS === "web") return false;

  if (!enabled) {
    try {
      await Notifications.cancelScheduledNotificationAsync(DAILY_REMINDER_ID);
      return false;
    } catch (err) {
      console.warn("Gagal membatalkan pengingat harian:", err);
      return false;
    }
  }

  const setup = await setupDeviceAndChannel();
  if (!setup.granted) return false;

  try {
    await Notifications.scheduleNotificationAsync({
      identifier: DAILY_REMINDER_ID,
      content: {
        title: "Cek Jadwal Keretaku ",
        body: "Jangan lupa cek tiket dan jadwalmu hari ini!",
        sound: "default",
        priority: Notifications.AndroidNotificationPriority.HIGH,
        data: {
          screen: "/?tab=tiket",
          type: "daily_reminder",
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute,
        channelId: KERETAKU_CHANNEL_ID,
      },
    });
    return true;
  } catch (err) {
    console.warn("Gagal menjadwalkan pengingat harian:", err);
    return false;
  }
}
