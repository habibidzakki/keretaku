import { DesignSystem } from "@/constants/theme";
import {
  KERETAKU_CHANNEL_ID,
  cancelDepartureReminder,
  fetchDevicePushToken,
  getEasProjectId,
  isDailyReminderActive,
  scheduleDepartureReminder,
  sendBookingSuccessNotification,
  setupDeviceAndChannel,
  toggleDailyReminder,
} from "@/lib/notificationService";
import * as Clipboard from "expo-clipboard";
import * as Device from "expo-device";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const { colors } = DesignSystem;

export default function NotificationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [permissionStatus, setPermissionStatus] =
    useState<string>("Belum diperiksa");
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [isLoadingToken, setIsLoadingToken] = useState(false);
  const [copied, setCopied] = useState(false);

  const [demoReminderId, setDemoReminderId] = useState<string | null>(null);
  const [isTestingLocal, setIsTestingLocal] = useState(false);
  const [localStatusMessage, setLocalStatusMessage] = useState<string | null>(
    null,
  );

  const [isDailyOn, setIsDailyOn] = useState(false);

  useEffect(() => {
    isDailyReminderActive().then(setIsDailyOn);
  }, []);

  const handleToggleDaily = async (value: boolean) => {
    setIsDailyOn(value);
    const active = await toggleDailyReminder(value, 8, 0);
    setIsDailyOn(active);
    setLocalStatusMessage(
      active
        ? "Pengingat harian diaktifkan  pkl 08:00."
        : "Pengingat harian dinonaktifkan.",
    );
  };

  const projectId = getEasProjectId();

  const showFeedback = (title: string, message: string) => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.alert(`${title}\n${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const handleRegisterAndFetchToken = async () => {
    setIsLoadingToken(true);
    setTokenError(null);
    setCopied(false);

    try {
      const setup = await setupDeviceAndChannel();
      setPermissionStatus(
        setup.granted ? "Diizinkan (granted)" : `Tidak aktif (${setup.status})`,
      );

      if (!setup.granted) {
        setPushToken(null);
        setTokenError(setup.message || "Izin notifikasi belum diberikan.");
        return;
      }

      const tokenResult = await fetchDevicePushToken();
      if (tokenResult.token) {
        setPushToken(tokenResult.token);
        setTokenError(null);
      } else {
        setPushToken(null);
        setTokenError(
          tokenResult.error || "Tidak dapat mengambil ExponentPushToken.",
        );
      }
    } catch (err: any) {
      setPushToken(null);
      setTokenError(err?.message || "Terjadi kendala saat mendaftarkan token.");
    } finally {
      setIsLoadingToken(false);
    }
  };

  const handleCopyToken = async () => {
    if (!pushToken) return;
    try {
      await Clipboard.setStringAsync(pushToken);
      setCopied(true);
      showFeedback(
        "Token Tersalin",
        "ExponentPushToken berhasil disalin ke clipboard. Tempelkan ke https://expo.dev/notifications untuk pengujian.",
      );
      setTimeout(() => setCopied(false), 3000);
    } catch (err: any) {
      showFeedback(
        "Gagal Menyalin",
        err?.message || "Tidak dapat menyalin token.",
      );
    }
  };

  const handleTestInstantNotification = async () => {
    setIsTestingLocal(true);
    setLocalStatusMessage(null);
    try {
      const id = await sendBookingSuccessNotification(
        "Argo Bromo Demo",
        "KTK-DEMO01",
      );
      if (id) {
        setLocalStatusMessage(
          `Notifikasi instan terkirim (ID: ${id.slice(0, 12)}...)`,
        );
      } else {
        setLocalStatusMessage(
          "Notifikasi lokal tidak terkirim. Pastikan izin aktif di perangkat Android/iOS.",
        );
      }
    } finally {
      setIsTestingLocal(false);
    }
  };

  const handleTestScheduleReminder = async () => {
    setIsTestingLocal(true);
    setLocalStatusMessage(null);
    try {
      const id = await scheduleDepartureReminder("Argo Bromo Demo", 20, {
        kodeBooking: "KTK-DEMO01",
        route: "ML ➔ GMR",
      });
      if (id) {
        setDemoReminderId(id);
        setLocalStatusMessage(
          `Pengingat dijadwalkan dalam 20 detik (ID: ${id.slice(0, 14)}...)`,
        );
      } else {
        setLocalStatusMessage(
          "Gagal menjadwalkan pengingat. Pastikan izin notifikasi aktif.",
        );
      }
    } finally {
      setIsTestingLocal(false);
    }
  };

  const handleCancelDemoReminder = async () => {
    if (!demoReminderId) return;
    const ok = await cancelDepartureReminder(demoReminderId);
    if (ok) {
      setLocalStatusMessage("Pengingat keberangkatan berhasil dibatalkan.");
      setDemoReminderId(null);
    } else {
      setLocalStatusMessage("Gagal membatalkan pengingat.");
    }
  };

  const samplePayload = JSON.stringify(
    {
      to: pushToken || "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]",
      sound: "default",
      title: "Info Keberangkatan Keretaku 🚆",
      body: "Kereta Gajayana siap berangkat di Jalur 2.",
      data: {
        screen: "/?tab=tiket",
        kodeBooking: "KTK-DEMO01",
      },
    },
    null,
    2,
  );

  return (
    <View style={styles.outerWrapper}>
      <View style={styles.responsiveContainer}>
        <View
          style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}
        >
          <TouchableOpacity
            style={styles.backIconBtn}
            onPress={() => router.back()}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Kembali"
          >
            <Text style={styles.backIconText}>←</Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Pusat Notifikasi</Text>
            <Text style={styles.headerSub}>
              Expo Push Token & Uji Notifikasi Lokal
            </Text>
          </View>
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 24) + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Informasi Perangkat</Text>

            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Tipe Perangkat</Text>
              <Text
                style={[
                  styles.infoValue,
                  {
                    color: Device.isDevice
                      ? colors.success
                      : colors.activeOrange,
                  },
                ]}
              >
                {Platform.OS === "web"
                  ? "Web Browser"
                  : Device.isDevice
                    ? "Perangkat Fisik"
                    : "Emulator / Simulator"}
              </Text>
            </View>
            <View style={styles.divider} />

            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Model & OS</Text>
              <Text style={styles.infoValue}>
                {Device.modelName || Device.deviceName || "Tidak diketahui"} •{" "}
                {Platform.OS.toUpperCase()} {Device.osVersion || ""}
              </Text>
            </View>
            <View style={styles.divider} />

            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Android Channel</Text>
              <Text style={styles.infoValue}>{KERETAKU_CHANNEL_ID} (HIGH)</Text>
            </View>
            <View style={styles.divider} />

            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Status Izin</Text>
              <Text style={styles.infoValue}>{permissionStatus}</Text>
            </View>
            <View style={styles.divider} />

            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>EAS Project ID</Text>
              <Text style={[styles.infoValue, styles.monoSmall]}>
                {projectId || "Belum diset di app.json"}
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Expo Push Token</Text>
            <Text style={styles.cardDesc}>
              Daftarkan perangkat untuk mendapatkan ExponentPushToken yang dapat
              diuji di expo.dev/notifications.
            </Text>

            <TouchableOpacity
              style={[
                styles.primaryButton,
                isLoadingToken && styles.buttonDisabled,
              ]}
              onPress={handleRegisterAndFetchToken}
              disabled={isLoadingToken}
              activeOpacity={0.85}
            >
              {isLoadingToken ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator
                    size="small"
                    color={colors.white}
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.primaryButtonText}>
                    Mendaftarkan Perangkat...
                  </Text>
                </View>
              ) : (
                <Text style={styles.primaryButtonText}>
                  🔔 Daftarkan & Ambil Push Token
                </Text>
              )}
            </TouchableOpacity>

            {pushToken && (
              <View style={styles.tokenBox}>
                <Text style={styles.tokenLabel}>ExponentPushToken Anda:</Text>
                <Text style={styles.tokenText} selectable>
                  {pushToken}
                </Text>
                <TouchableOpacity
                  style={[
                    styles.copyTokenBtn,
                    copied && { backgroundColor: colors.success },
                  ]}
                  onPress={handleCopyToken}
                  activeOpacity={0.8}
                >
                  <Text style={styles.copyTokenBtnText}>
                    {copied ? "✓ Token Tersalin" : "📋 Salin Token"}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {tokenError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>⚠️ {tokenError}</Text>
              </View>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Simulasi Notifikasi Lokal</Text>
            <Text style={styles.cardDesc}>
              Uji notifikasi pemesanan instan dan pengingat keberangkatan 20
              detik langsung di perangkat.
            </Text>

            <View style={styles.buttonGroup}>
              <TouchableOpacity
                style={[
                  styles.secondaryButton,
                  isTestingLocal && styles.buttonDisabled,
                ]}
                onPress={handleTestInstantNotification}
                disabled={isTestingLocal}
                activeOpacity={0.8}
              >
                <Text style={styles.secondaryButtonText}>
                  ⚡ Tes Notifikasi Instan
                </Text>
              </TouchableOpacity>

              {!demoReminderId ? (
                <TouchableOpacity
                  style={[
                    styles.orangeButton,
                    isTestingLocal && styles.buttonDisabled,
                  ]}
                  onPress={handleTestScheduleReminder}
                  disabled={isTestingLocal}
                  activeOpacity={0.8}
                >
                  <Text style={styles.orangeButtonText}>
                    ⏰ Jadwalkan Pengingat (20 dtk)
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.dangerOutlineButton}
                  onPress={handleCancelDemoReminder}
                  activeOpacity={0.8}
                >
                  <Text style={styles.dangerOutlineButtonText}>
                    Batalkan Pengingat Demo
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.dailyRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.dailyTitle}>Pengingat Harian (08:00)</Text>
                <Text style={styles.dailySub}>
                  {isDailyOn ? "Aktif setiap hari" : "Nonaktif"}
                </Text>
              </View>
              <Switch value={isDailyOn} onValueChange={handleToggleDaily} />
            </View>

            {localStatusMessage && (
              <View style={styles.statusBox}>
                <Text style={styles.statusText}>ℹ️ {localStatusMessage}</Text>
              </View>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Contoh Payload Pengujian</Text>
            <Text style={styles.cardDesc}>
              Gunakan format JSON berikut pada https://expo.dev/notifications
              untuk menguji in-app routing.
            </Text>
            <View style={styles.payloadBox}>
              <Text style={styles.payloadText} selectable>
                {samplePayload}
              </Text>
            </View>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerWrapper: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: "center",
  },
  responsiveContainer: {
    flex: 1,
    width: "100%",
    maxWidth: 520,
    backgroundColor: colors.background,
  },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingBottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  backIconText: {
    color: colors.white,
    fontSize: 20,
    fontWeight: "700",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.white,
  },
  headerSub: {
    fontSize: 12,
    color: colors.lightBlue,
    marginTop: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#EBF1F7",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
      web: {
        boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
      },
    }),
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.textPrimary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  cardDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    marginBottom: 12,
  },
  infoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    gap: 10,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  infoValue: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textPrimary,
    textAlign: "right",
    flexShrink: 1,
  },
  monoSmall: {
    fontFamily: Platform.select({
      ios: "Menlo",
      android: "monospace",
      default: "monospace",
    }),
    fontSize: 11,
  },
  divider: {
    height: 1,
    backgroundColor: "#F1F5F9",
  },
  primaryButton: {
    backgroundColor: colors.primary,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: "700",
  },
  tokenBox: {
    marginTop: 12,
    backgroundColor: "#F0F9FF",
    borderWidth: 1,
    borderColor: "#BAE6FD",
    borderRadius: 12,
    padding: 12,
  },
  tokenLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0369A1",
    marginBottom: 4,
  },
  tokenText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textPrimary,
    fontFamily: Platform.select({
      ios: "Menlo",
      android: "monospace",
      default: "monospace",
    }),
    marginBottom: 10,
  },
  copyTokenBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: "center",
  },
  copyTokenBtnText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: "700",
  },
  errorBox: {
    marginTop: 10,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
    lineHeight: 17,
  },
  buttonGroup: {
    gap: 8,
  },
  secondaryButton: {
    backgroundColor: colors.lightBlue,
    borderWidth: 1,
    borderColor: "#93C5FD",
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  secondaryButtonText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: "700",
  },
  orangeButton: {
    backgroundColor: colors.activeOrange,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  orangeButtonText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: "700",
  },
  dangerOutlineButton: {
    backgroundColor: "#FEE2E2",
    borderWidth: 1,
    borderColor: "#FCA5A5",
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  dangerOutlineButtonText: {
    color: "#DC2626",
    fontSize: 13,
    fontWeight: "700",
  },
  dailyRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dailyTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.textPrimary,
  },
  dailySub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusBox: {
    marginTop: 10,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 10,
    padding: 10,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#1D4ED8",
  },
  payloadBox: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    padding: 12,
  },
  payloadText: {
    color: "#E2E8F0",
    fontSize: 11,
    lineHeight: 16,
    fontFamily: Platform.select({
      ios: "Menlo",
      android: "monospace",
      default: "monospace",
    }),
  },
});
