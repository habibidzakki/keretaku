import { DesignSystem } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import * as LocalAuthentication from "expo-local-authentication";
import * as Notifications from "expo-notifications";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  cancelDepartureReminder,
  scheduleDepartureReminder,
  sendBookingSuccessNotification,
} from "@/lib/notificationService";

const { colors } = DesignSystem;

type PaymentCategory = "qris" | "va" | "ewallet" | "retail";

interface VABankOption {
  id: string;
  name: string;
  vaNumber: string;
  badge: string;
}

const bulanIndonesia: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  Mei: 4,
  Jun: 5,
  Jul: 6,
  Agu: 7,
  Sep: 8,
  Okt: 9,
  Nov: 10,
  Des: 11,
};

function buatTanggalKeberangkatan(tanggal: string, waktu: string): Date | null {
  let hari: number;
  let bulan: number;
  let tahun: number;

  if (tanggal === "Hari ini") {
    const sekarang = new Date();
    hari = sekarang.getDate();
    bulan = sekarang.getMonth();
    tahun = sekarang.getFullYear();
  } else {
    const bagianTanggal = tanggal.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);

    if (!bagianTanggal) return null;

    hari = Number(bagianTanggal[1]);
    bulan = bulanIndonesia[bagianTanggal[2]];
    tahun = Number(bagianTanggal[3]);

    if (bulan === undefined) return null;
  }

  const bagianWaktu = waktu.match(/^(\d{1,2}):(\d{2})$/);
  if (!bagianWaktu) return null;

  const jam = Number(bagianWaktu[1]);
  const menit = Number(bagianWaktu[2]);

  const tanggalKeberangkatan = new Date(tahun, bulan, hari, jam, menit);

  if (
    tanggalKeberangkatan.getDate() !== hari ||
    tanggalKeberangkatan.getMonth() !== bulan ||
    tanggalKeberangkatan.getFullYear() !== tahun
  ) {
    return null;
  }

  return tanggalKeberangkatan;
}

async function jadwalkanPengingatKereta(
  namaKereta: string,
  asal: string,
  tujuan: string,
  tanggal: string,
  waktu: string,
) {
  const keberangkatan = buatTanggalKeberangkatan(tanggal, waktu);

  if (!keberangkatan) {
    return null;
  }

  const waktuPengingat = new Date(keberangkatan.getTime() - 60 * 60 * 1000);

  if (waktuPengingat.getTime() <= Date.now()) {
    return null;
  }

  try {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Pengingat Keberangkatan",
      importance: Notifications.AndroidImportance.HIGH,
    });

    const izin = await Notifications.requestPermissionsAsync();

    if (!izin.granted) {
      return null;
    }

    return await Notifications.scheduleNotificationAsync({
      content: {
        title: "Pengingat Keberangkatan Kereta",
        body: `${namaKereta}: perjalanan ${asal} menuju ${tujuan} dimulai satu jam lagi.`,
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: waktuPengingat,
        channelId: "default",
      },
    });
  } catch (error) {
    console.error("Gagal menjadwalkan pengingat:", error);
    return null;
  }
}

export default function PembayaranScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const namaKereta = (params.nama as string) || "Kereta Api";
  const kelasKereta = (params.kelas as string) || "Eksekutif";
  const totalHarga = Number(params.totalHarga) || 0;
  const jumlahTiket = Number(params.jumlah) || 1;
  const gerbong = (params.gerbong as string) || "Eksekutif 1";
  const kursi = (params.kursi as string) || "3A";
  const asalKode =
    (params.asalKode as string) ||
    (params.asal as string)?.split("-")[0]?.trim() ||
    "SUB";
  const asalNama = (params.asalNama as string) || "";
  const asalKota = (params.asalKota as string) || "";
  const tujuanKode =
    (params.tujuanKode as string) ||
    (params.tujuan as string)?.split("-")[0]?.trim() ||
    "ML";
  const tujuanNama = (params.tujuanNama as string) || "";
  const tujuanKota = (params.tujuanKota as string) || "";
  const asal =
    (params.asal as string) || `${asalKode} - ${asalNama} (${asalKota})`;
  const tujuan =
    (params.tujuan as string) ||
    `${tujuanKode} - ${tujuanNama} (${tujuanKota})`;
  const tanggal = (params.tanggal as string) || "Hari ini";
  const waktu = (params.waktu as string) || "08:00";

  // Kode Pembayaran Unik / Booking Code
  const kodeBooking = useMemo(() => {
    const randomNum = Math.floor(100000 + Math.random() * 900000);
    return `KAI-${randomNum}`;
  }, []);

  // Format Mata Uang IDR
  const formatRupiah = (angka: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
    }).format(angka);
  };

  // ==========================================
  // COUNTDOWN TIMER (15 Menit = 900 Detik)
  // ==========================================
  const [timeLeft, setTimeLeft] = useState(900);
  const [isExpired, setIsExpired] = useState(false);

  useEffect(() => {
    if (timeLeft <= 0) {
      setIsExpired(true);
      return;
    }

    const timer = setInterval(() => {
      setTimeLeft((prev) => prev - 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [timeLeft]);

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  // ==========================================
  // STATE METODE PEMBAYARAN
  // ==========================================
  const [selectedCategory, setSelectedCategory] =
    useState<PaymentCategory>("qris");
  const [selectedBank, setSelectedBank] = useState("BCA");
  const [selectedEwallet, setSelectedEwallet] = useState("GoPay");
  const [selectedRetail, setSelectedRetail] = useState("Indomaret");
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Data Bank Virtual Account
  const bankOptions: VABankOption[] = [
    {
      id: "BCA",
      name: "BCA Virtual Account",
      vaNumber: "8801908234918231",
      badge: "Otomatis",
    },
    {
      id: "Mandiri",
      name: "Mandiri Virtual Account",
      vaNumber: "8992108234918231",
      badge: "Otomatis",
    },
    {
      id: "BRI",
      name: "BRI Virtual Account (BRIVA)",
      vaNumber: "1284108234918231",
      badge: "Otomatis",
    },
    {
      id: "BNI",
      name: "BNI Virtual Account",
      vaNumber: "9882108234918231",
      badge: "Otomatis",
    },
  ];

  const currentVa =
    bankOptions.find((b) => b.id === selectedBank)?.vaNumber ||
    bankOptions[0].vaNumber;

  // Handle Salin Text
  const handleCopy = (text: string, label: string) => {
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 2000);
  };

  // ==========================================
  // VERIFIKASI KEAMANAN BIOMETRIK (expo-local-authentication)
  // ==========================================
  const [isBiometricVerified, setIsBiometricVerified] =
    useState<boolean>(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);
  const [supportedAuthTypes, setSupportedAuthTypes] = useState<
    LocalAuthentication.AuthenticationType[]
  >([]);

  const formatAuthTypeLabel = (
    type: LocalAuthentication.AuthenticationType,
  ): string => {
    switch (type) {
      case LocalAuthentication.AuthenticationType.FINGERPRINT:
        return "Sidik Jari";
      case LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION:
        return "Pengenalan Wajah";
      case LocalAuthentication.AuthenticationType.IRIS:
        return "Pemindai Iris";
      default:
        return "Biometrik";
    }
  };

  const handleBiometricVerification = async () => {
    setAuthMessage(null);
    setIsAuthenticating(true);

    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      if (!hasHardware) {
        setIsBiometricVerified(false);
        setAuthMessage(
          "Perangkat ini tidak mendukung autentikasi biometrik (Sidik Jari / Face ID). Pembayaran memerlukan perangkat dengan sensor biometrik.",
        );
        return;
      }

      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (!isEnrolled) {
        setIsBiometricVerified(false);
        setAuthMessage(
          "Belum ada biometrik yang terdaftar di perangkat ini. Silakan daftarkan Sidik Jari atau Face ID pada pengaturan perangkat Anda terlebih dahulu.",
        );
        return;
      }

      const authTypes =
        await LocalAuthentication.supportedAuthenticationTypesAsync();
      setSupportedAuthTypes(authTypes);

      const result: LocalAuthentication.LocalAuthenticationResult =
        await LocalAuthentication.authenticateAsync({
          promptMessage: "Verifikasi identitas untuk melanjutkan pembayaran",
          cancelLabel: "Batal",
        });

      if (result.success) {
        setIsBiometricVerified(true);
        setAuthMessage(null);
      } else {
        setIsBiometricVerified(false);
        const failReason =
          result.error === "user_cancel" || result.error === "app_cancel"
            ? "Verifikasi biometrik dibatalkan oleh pengguna. Silakan verifikasi ulang untuk melanjutkan pembayaran."
            : `Verifikasi biometrik gagal (${result.error}). Silakan coba lagi.`;
        setAuthMessage(failReason);
      }
    } catch (err: any) {
      setIsBiometricVerified(false);
      setAuthMessage(
        err?.message ||
          "Terjadi kendala saat mengakses autentikasi biometrik perangkat.",
      );
    } finally {
      setIsAuthenticating(false);
    }
  };

  // ==========================================
  // SIMULASI PROSES PEMBAYARAN
  // ==========================================
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccessModalVisible, setIsSuccessModalVisible] = useState(false);
  const [insertedBookingId, setInsertedBookingId] = useState<string | null>(null);
  const [reminderNotificationId, setReminderNotificationId] = useState<string | null>(null);
  const [isSchedulingReminder, setIsSchedulingReminder] = useState(false);

  const handleScheduleModalReminder = async () => {
    setIsSchedulingReminder(true);
    try {
      const id = await scheduleDepartureReminder(namaKereta, 20, {
        bookingId: insertedBookingId || undefined,
        kodeBooking,
        route: `${asalKode} ➔ ${tujuanKode}`,
      });
      if (id) {
        setReminderNotificationId(id);
        Alert.alert(
          "Pengingat Dijadwalkan ⏰",
          `Pengingat keberangkatan ${namaKereta} akan muncul dalam 20 detik.\nID: ${id.slice(0, 12)}...`
        );
      } else {
        Alert.alert(
          "Pengingat Tidak Tersedia",
          "Pastikan izin notifikasi aktif pada perangkat Android/iOS."
        );
      }
    } finally {
      setIsSchedulingReminder(false);
    }
  };

  const handleCancelModalReminder = async () => {
    if (!reminderNotificationId) return;
    const cancelled = await cancelDepartureReminder(reminderNotificationId);
    if (cancelled) {
      setReminderNotificationId(null);
      Alert.alert(
        "Pengingat Dibatalkan",
        "Pengingat keberangkatan untuk tiket ini telah dibatalkan."
      );
    }
  };

  const handleSimulatePayment = async () => {
    if (isExpired) {
      Alert.alert(
        "Kedaluwarsa",
        "Waktu pembayaran telah habis. Silakan buat pesanan baru.",
      );
      return;
    }

    if (!isBiometricVerified) {
      const warnMsg =
        "Harap selesaikan verifikasi keamanan biometrik terlebih dahulu sebelum melanjutkan pembayaran.";
      setAuthMessage(warnMsg);
      Alert.alert("Verifikasi Biometrik Diperlukan 🔐", warnMsg);
      return;
    }

    if (!user) {
      Alert.alert(
        "Gagal Memproses Transaksi 🔐",
        "User belum login atau sesi autentikasi Supabase tidak ditemukan. Silakan login terlebih dahulu untuk menyimpan tiket ke akun Anda.",
        [
          { text: "Batal", style: "cancel" },
          {
            text: "Masuk Sekarang",
            onPress: () => router.push("/login" as any),
          },
        ],
      );
      return;
    }

    setIsProcessing(true);

    try {
      let targetScheduleId = (params.schedule_id as string) || null;
      const isUUID =
        targetScheduleId &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          targetScheduleId,
        );

      if (!isUUID) {
        // Jika jadwal berasal dari data fallback lokal yang tidak memiliki UUID valid di Supabase,
        // ambil id jadwal pertama yang tersedia dari tabel schedules Supabase agar tidak melanggar foreign key constraint
        const { data: firstSchedule, error: schedErr } = await supabase
          .from("schedules")
          .select("id")
          .limit(1)
          .maybeSingle();

        if (firstSchedule?.id) {
          targetScheduleId = firstSchedule.id;
        } else if (schedErr) {
          console.warn(
            "Gagal mengambil fallback schedule id dari Supabase:",
            schedErr.message,
          );
        }
      }

      // Pastikan targetScheduleId tidak kosong
      if (!targetScheduleId) {
        Alert.alert(
          "Gagal Memproses Transaksi",
          "ID Jadwal (schedule_id) tidak valid dan tidak ditemukan jadwal di tabel schedules Supabase. Harap pastikan tabel schedules telah terisi minimal 1 data.",
        );
        setIsProcessing(false);
        return;
      }

      // Validasi tegas: user dan targetScheduleId wajib ada
      if (!user || !targetScheduleId) {
        Alert.alert(
          "Data Tidak Lengkap",
          `Gagal melanjutkan: ${!user ? "User tidak terautentikasi. " : ""}${!targetScheduleId ? "Schedule ID tidak ditemukan." : ""}`,
        );
        setIsProcessing(false);
        return;
      }

      // Pastikan semua kolom yang di-insert sesuai dengan skema tabel public.bookings:
      // user_id, schedule_id, passenger_name, seat_number, travel_date, total_price, status: 'paid'
      const bookingPayload: any = {
        user_id: user.id,
        schedule_id: targetScheduleId,
        passenger_name:
          user.user_metadata?.full_name ||
          (user.email ? user.email.split("@")[0] : "Penumpang Keretaku"),
        seat_number: `${gerbong} - ${kursi} • ${asalKode} ➔ ${tujuanKode} • ${namaKereta}`,
        travel_date: tanggal,
        total_price: totalHarga,
        status: "paid",
      };

      const { data, error } = await supabase
        .from("bookings")
        .insert([bookingPayload])
        .select();

      console.log("INSERT BOOKING RESULT:", { data, error });

      if (error) {
        console.error("Gagal simpan booking ke Supabase:", error);
        Alert.alert(
          "Gagal Menyimpan Transaksi",
          `Terjadi kesalahan pada Supabase:\n\n${error.message || JSON.stringify(error)}`,
        );
        return;
      }

      const createdId =
        Array.isArray(data) && data[0]?.id ? String(data[0].id) : null;
      setInsertedBookingId(createdId);

      void sendBookingSuccessNotification(namaKereta, kodeBooking);
      await jadwalkanPengingatKereta(namaKereta, asal, tujuan, tanggal, waktu);

      setIsSuccessModalVisible(true);
    } catch (err: any) {
      console.error("Exception saat insert booking:", err);
      Alert.alert(
        "Gagal Menyimpan Transaksi",
        `Terjadi kendala jaringan atau sistem:\n\n${err.message || String(err)}`,
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <View style={styles.outerWrapper}>
      <View style={styles.container}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 100 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* ========================================================
              COUNTDOWN TIMER BANNER
             ======================================================== */}
          <View
            style={[styles.timerBanner, isExpired && styles.timerBannerExpired]}
          >
            <View style={styles.timerLeftCol}>
              <Text style={styles.timerTitle}>
                {isExpired
                  ? "Waktu Pembayaran Habis!"
                  : "Selesaikan Pembayaran Dalam"}
              </Text>
              <Text style={styles.timerSubtitle}>
                {isExpired
                  ? "Pemesanan otomatis dibatalkan sistem"
                  : "Agar tiket Anda tidak otomatis dibatalkan"}
              </Text>
            </View>
            <View
              style={[styles.timerBadge, isExpired && styles.timerBadgeExpired]}
            >
              <Text style={styles.timerIcon}>{isExpired ? "⚠️" : "⏳"}</Text>
              <Text style={styles.timerValue}>{formatTimer(timeLeft)}</Text>
            </View>
          </View>

          {/* ========================================================
              KARTU RINGKASAN TAGIHAN
             ======================================================== */}
          <View style={styles.billCard}>
            <View style={styles.billRowHeader}>
              <View>
                <Text style={styles.billLabel}>Total Pembayaran</Text>
                <Text style={styles.billAmount}>
                  {formatRupiah(totalHarga)}
                </Text>
              </View>
              <View style={styles.pnrContainer}>
                <Text style={styles.pnrLabel}>KODE BOOKING</Text>
                <Text style={styles.pnrCode}>{kodeBooking}</Text>
              </View>
            </View>

            <View style={styles.cardDivider} />

            {/* Rincian Singkat Tiket */}
            <View style={styles.ticketSummaryBox}>
              <View style={styles.summaryTrainRow}>
                <Text style={styles.summaryTrainName}>{namaKereta}</Text>
                <Text style={styles.summaryTrainClass}>{kelasKereta}</Text>
              </View>
              <Text style={styles.summaryRoute}>
                {asalKode} ➔ {tujuanKode} • {tanggal} ({waktu} WIB)
              </Text>
              <View style={styles.summarySeatRow}>
                <Text style={styles.summarySeatText}>
                  Gerbong: <Text style={styles.highlightText}>{gerbong}</Text> •
                  Kursi: <Text style={styles.highlightText}>{kursi}</Text> (
                  {jumlahTiket} Penumpang)
                </Text>
              </View>
            </View>
          </View>

          {/* ========================================================
              TAB PILIHAN KATEGORI PEMBAYARAN
             ======================================================== */}
          <Text style={styles.sectionTitle}>PILIH METODE PEMBAYARAN</Text>
          <View style={styles.paymentMethodTabs}>
            <TouchableOpacity
              style={[
                styles.methodTab,
                selectedCategory === "qris" && styles.methodTabActive,
              ]}
              onPress={() => setSelectedCategory("qris")}
              activeOpacity={0.8}
            >
              <Text style={styles.methodTabIcon}>📱</Text>
              <Text
                style={[
                  styles.methodTabTitle,
                  selectedCategory === "qris" && styles.methodTabTitleActive,
                ]}
              >
                QRIS
              </Text>
              <Text style={styles.methodTabSub}>Instan / Bebas Biaya</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.methodTab,
                selectedCategory === "va" && styles.methodTabActive,
              ]}
              onPress={() => setSelectedCategory("va")}
              activeOpacity={0.8}
            >
              <Text style={styles.methodTabIcon}>🏦</Text>
              <Text
                style={[
                  styles.methodTabTitle,
                  selectedCategory === "va" && styles.methodTabTitleActive,
                ]}
              >
                Virtual Account
              </Text>
              <Text style={styles.methodTabSub}>BCA, Mandiri, BRI, BNI</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.methodTab,
                selectedCategory === "ewallet" && styles.methodTabActive,
              ]}
              onPress={() => setSelectedCategory("ewallet")}
              activeOpacity={0.8}
            >
              <Text style={styles.methodTabIcon}>👛</Text>
              <Text
                style={[
                  styles.methodTabTitle,
                  selectedCategory === "ewallet" && styles.methodTabTitleActive,
                ]}
              >
                E-Wallet
              </Text>
              <Text style={styles.methodTabSub}>GoPay, OVO, Dana</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.methodTab,
                selectedCategory === "retail" && styles.methodTabActive,
              ]}
              onPress={() => setSelectedCategory("retail")}
              activeOpacity={0.8}
            >
              <Text style={styles.methodTabIcon}>🏪</Text>
              <Text
                style={[
                  styles.methodTabTitle,
                  selectedCategory === "retail" && styles.methodTabTitleActive,
                ]}
              >
                Gerai Retail
              </Text>
              <Text style={styles.methodTabSub}>Indomaret / Alfamart</Text>
            </TouchableOpacity>
          </View>

          {/* ========================================================
              KONTEN METODE 1: QRIS DINAMIS
             ======================================================== */}
          {selectedCategory === "qris" && (
            <View style={styles.methodDetailsCard}>
              <View style={styles.qrisHeaderRow}>
                <View style={styles.qrisLogoBadge}>
                  <Text style={styles.qrisLogoText}>QRIS</Text>
                </View>
                <Text style={styles.gpnText}>
                  GPN • Standar Pembayaran Nasional
                </Text>
              </View>

              <Text style={styles.qrisMerchantName}>
                PT KERETAKU INDONESIA (PERSERO)
              </Text>
              <Text style={styles.qrisNmid}>NMID: ID10202688192301</Text>

              {/* Simulasi Tampilan QR Code */}
              <View style={styles.qrCodeWrapper}>
                <View style={styles.qrCodeBox}>
                  {/* Visual Pattern Matrix QR Code */}
                  <View style={styles.qrPatternGrid}>
                    <View style={styles.qrCornerBlock} />
                    <View style={styles.qrMiddleDots}>
                      <Text style={styles.qrIconOverlay}>🚆</Text>
                    </View>
                    <View
                      style={[styles.qrCornerBlock, { alignSelf: "flex-end" }]}
                    />
                  </View>
                  <Text style={styles.qrHelperText}>
                    Scan QR ini dengan aplikasi pembayaran apapun
                  </Text>
                </View>
              </View>

              <View style={styles.paymentGuideBox}>
                <Text style={styles.guideTitle}>Dapat dibayar dengan:</Text>
                <Text style={styles.guideText}>
                  • GoPay, OVO, Dana, ShopeePay, LinkAja{"\n"}• BCA Mobile,
                  Livin' by Mandiri, BRImo, BNI Mobile, Seabank, Jago, dll.
                </Text>
              </View>
            </View>
          )}

          {/* ========================================================
              KONTEN METODE 2: VIRTUAL ACCOUNT
             ======================================================== */}
          {selectedCategory === "va" && (
            <View style={styles.methodDetailsCard}>
              <Text style={styles.methodSubheading}>
                Pilih Bank Penerbit VA:
              </Text>
              <View style={styles.bankGrid}>
                {bankOptions.map((bank) => {
                  const isSelected = selectedBank === bank.id;
                  return (
                    <TouchableOpacity
                      key={bank.id}
                      style={[
                        styles.bankButton,
                        isSelected && styles.bankButtonSelected,
                      ]}
                      onPress={() => setSelectedBank(bank.id)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.bankName,
                          isSelected && styles.bankNameSelected,
                        ]}
                      >
                        {bank.name}
                      </Text>
                      <View style={styles.bankBadge}>
                        <Text style={styles.bankBadgeText}>{bank.badge}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.vaDisplayContainer}>
                <Text style={styles.vaLabel}>
                  Nomor Virtual Account ({selectedBank}):
                </Text>
                <View style={styles.vaNumberRow}>
                  <Text style={styles.vaNumberText}>{currentVa}</Text>
                  <TouchableOpacity
                    style={styles.copyButton}
                    onPress={() => handleCopy(currentVa, "Nomor VA")}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.copyButtonText}>
                      {copiedText === "Nomor VA" ? "✓ Tersalin" : "Salin"}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.paymentGuideBox}>
                <Text style={styles.guideTitle}>
                  Petunjuk Pembayaran ATM / m-Banking:
                </Text>
                <Text style={styles.guideText}>
                  1. Masuk ke menu Transfer &gt; Virtual Account pada m-Banking
                  Anda.{"\n"}
                  2. Masukkan nomor VA di atas: {currentVa}.{"\n"}
                  3. Pastikan nama merchant adalah PT KERETAKU dan total tagihan
                  sesuai.{"\n"}
                  4. Masukkan PIN transaksi Anda dan pembayaran terverifikasi
                  otomatis.
                </Text>
              </View>
            </View>
          )}

          {/* ========================================================
              KONTEN METODE 3: E-WALLET
             ======================================================== */}
          {selectedCategory === "ewallet" && (
            <View style={styles.methodDetailsCard}>
              <Text style={styles.methodSubheading}>Pilih E-Wallet Anda:</Text>
              <View style={styles.ewalletRow}>
                {["GoPay", "OVO", "DANA", "ShopeePay"].map((ew) => {
                  const isSelected = selectedEwallet === ew;
                  return (
                    <TouchableOpacity
                      key={ew}
                      style={[
                        styles.ewalletButton,
                        isSelected && styles.ewalletButtonSelected,
                      ]}
                      onPress={() => setSelectedEwallet(ew)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.ewalletName,
                          isSelected && styles.ewalletNameSelected,
                        ]}
                      >
                        {ew}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.phoneInputContainer}>
                <Text style={styles.inputLabel}>
                  Nomor Handphone Terdaftar ({selectedEwallet}):
                </Text>
                <TextInput
                  style={styles.phoneInput}
                  defaultValue="0812-3456-7890"
                  keyboardType="phone-pad"
                  placeholder="08xxxxxxxxxx"
                />
              </View>

              <View style={styles.paymentGuideBox}>
                <Text style={styles.guideTitle}>Panduan Pembayaran:</Text>
                <Text style={styles.guideText}>
                  Notifikasi pembayaran akan langsung dikirim ke aplikasi{" "}
                  {selectedEwallet} di ponsel Anda. Buka aplikasi dan konfirmasi
                  pembayaran dalam 15 menit.
                </Text>
              </View>
            </View>
          )}

          {/* ========================================================
              KONTEN METODE 4: GERAI RETAIL
             ======================================================== */}
          {selectedCategory === "retail" && (
            <View style={styles.methodDetailsCard}>
              <Text style={styles.methodSubheading}>Pilih Gerai Retail:</Text>
              <View style={styles.ewalletRow}>
                {["Indomaret", "Alfamart"].map((ret) => {
                  const isSelected = selectedRetail === ret;
                  return (
                    <TouchableOpacity
                      key={ret}
                      style={[
                        styles.ewalletButton,
                        isSelected && styles.ewalletButtonSelected,
                      ]}
                      onPress={() => setSelectedRetail(ret)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.ewalletName,
                          isSelected && styles.ewalletNameSelected,
                        ]}
                      >
                        {ret}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.vaDisplayContainer}>
                <Text style={styles.vaLabel}>Kode Pembayaran Kasir:</Text>
                <View style={styles.vaNumberRow}>
                  <Text style={styles.vaNumberText}>KTK-8921-3091</Text>
                  <TouchableOpacity
                    style={styles.copyButton}
                    onPress={() => handleCopy("KTK-8921-3091", "Kode Kasir")}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.copyButtonText}>
                      {copiedText === "Kode Kasir" ? "✓ Tersalin" : "Salin"}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.paymentGuideBox}>
                <Text style={styles.guideTitle}>
                  Petunjuk Pembayaran di Kasir:
                </Text>
                <Text style={styles.guideText}>
                  1. Datangi kasir {selectedRetail} terdekat.{"\n"}
                  2. Sampaikan ingin membayar tiket Keretaku / KAI.{"\n"}
                  3. Tunjukkan Kode Pembayaran KTK-8921-3091 kepada kasir.{"\n"}
                  4. Bayar sesuai total tagihan dan simpan struk pembayaran.
                </Text>
              </View>
            </View>
          )}

          {/* ========================================================
              KARTU VERIFIKASI KEAMANAN BIOMETRIK (expo-local-authentication)
             ======================================================== */}
          <Text style={styles.sectionTitle}>
            VERIFIKASI KEAMANAN PEMBAYARAN
          </Text>
          <View
            style={[
              styles.biometricCard,
              isBiometricVerified && styles.biometricCardVerified,
            ]}
          >
            <View style={styles.biometricHeaderRow}>
              <View style={styles.biometricTitleGroup}>
                <Text style={styles.biometricIcon}>
                  {isBiometricVerified ? "✅" : "🔐"}
                </Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.biometricTitle}>
                    Verifikasi Biometrik Perangkat
                  </Text>
                  <Text style={styles.biometricSubtitle}>
                    {isBiometricVerified
                      ? "Identitas berhasil diverifikasi. Anda dapat menyelesaikan pembayaran."
                      : "Konfirmasi identitas dengan Sidik Jari / Face ID sebelum membayar."}
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.biometricStatusBadge,
                  isBiometricVerified
                    ? styles.biometricBadgeSuccess
                    : styles.biometricBadgePending,
                ]}
              >
                <Text
                  style={[
                    styles.biometricStatusBadgeText,
                    isBiometricVerified
                      ? styles.biometricBadgeTextSuccess
                      : styles.biometricBadgeTextPending,
                  ]}
                >
                  {isBiometricVerified ? "Terverifikasi" : "Wajib"}
                </Text>
              </View>
            </View>

            {supportedAuthTypes.length > 0 && (
              <Text style={styles.biometricMethodInfo}>
                Metode terdeteksi:{" "}
                {supportedAuthTypes.map(formatAuthTypeLabel).join(", ")}
              </Text>
            )}

            <TouchableOpacity
              style={[
                styles.biometricActionBtn,
                isBiometricVerified && styles.biometricActionBtnVerified,
                (isAuthenticating || isExpired) && styles.payButtonDisabled,
              ]}
              onPress={handleBiometricVerification}
              disabled={isAuthenticating || isExpired}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Verifikasi Biometrik"
            >
              {isAuthenticating ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text style={styles.biometricActionBtnText}>
                  {isBiometricVerified
                    ? "✓ Identitas Terverifikasi (Verifikasi Ulang)"
                    : "🔒 Verifikasi Biometrik Sekarang"}
                </Text>
              )}
            </TouchableOpacity>

            {authMessage && (
              <View style={styles.authErrorBox}>
                <Text style={styles.authErrorText}>⚠️ {authMessage}</Text>
              </View>
            )}
          </View>
        </ScrollView>

        {/* ========================================================
            BOTTOM FLOATING ACTION BAR
           ======================================================== */}
        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          <View style={styles.bottomBarCol}>
            <Text style={styles.bottomTotalLabel}>Total Tagihan:</Text>
            <Text style={styles.bottomTotalAmount}>
              {formatRupiah(totalHarga)}
            </Text>
          </View>

          <TouchableOpacity
            style={[
              styles.paySimulateButton,
              (isExpired || isProcessing || !isBiometricVerified) &&
                styles.payButtonDisabled,
            ]}
            onPress={handleSimulatePayment}
            disabled={isExpired || isProcessing || !isBiometricVerified}
            activeOpacity={0.85}
          >
            {isProcessing ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.paySimulateButtonText}>
                {isExpired
                  ? "Waktu Habis"
                  : !isBiometricVerified
                    ? "Verifikasi Dulu"
                    : "Bayar Sekarang (Simulasi)"}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* ========================================================
            MODAL PEMBAYARAN BERHASIL (SUCCESS MODAL)
           ======================================================== */}
        <Modal
          visible={isSuccessModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => {}}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.successModalCard}>
              <View style={styles.successIconCircle}>
                <Text style={styles.successCheckmark}>✓</Text>
              </View>

              <Text style={styles.successTitle}>Pembayaran Berhasil!</Text>
              <Text style={styles.successSubtitle}>
                Transaksi Anda telah lunas dan tiket perjalanan resmi
                diterbitkan.
              </Text>

              <View style={styles.successDetailBox}>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Kode Booking (PNR):</Text>
                  <Text style={styles.successValBold}>{kodeBooking}</Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Nama Kereta:</Text>
                  <Text style={styles.successVal}>{namaKereta}</Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Rute Perjalanan:</Text>
                  <Text style={styles.successValBold}>
                    {asalKode} ➔ {tujuanKode}
                  </Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Gerbong & Kursi:</Text>
                  <Text style={styles.successVal}>
                    {gerbong} ({kursi})
                  </Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Jadwal:</Text>
                  <Text style={styles.successVal}>
                    {tanggal} • {waktu} WIB
                  </Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Total Bayar:</Text>
                  <Text
                    style={[styles.successValBold, { color: colors.success }]}
                  >
                    {formatRupiah(totalHarga)}
                  </Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successLabel}>Metode:</Text>
                  <Text style={styles.successVal}>
                    {selectedCategory === "qris"
                      ? "QRIS Dinamis (GPN)"
                      : selectedCategory === "va"
                        ? `Virtual Account ${selectedBank}`
                        : selectedCategory === "ewallet"
                          ? `E-Wallet ${selectedEwallet}`
                          : `Gerai ${selectedRetail}`}
                  </Text>
                </View>
              </View>

              <View style={styles.modalReminderBox}>
                {!reminderNotificationId ? (
                  <TouchableOpacity
                    style={[
                      styles.modalReminderBtn,
                      isSchedulingReminder && { opacity: 0.7 },
                    ]}
                    onPress={handleScheduleModalReminder}
                    disabled={isSchedulingReminder}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.modalReminderBtnText}>
                      {isSchedulingReminder
                        ? "Menjadwalkan..."
                        : "⏰ Pengingat Keberangkatan (20 dtk)"}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.modalReminderActiveRow}>
                    <Text style={styles.modalReminderActiveText}>
                      ⏰ Pengingat aktif ({reminderNotificationId.slice(0, 8)}...)
                    </Text>
                    <TouchableOpacity
                      style={styles.modalReminderCancelBtn}
                      onPress={handleCancelModalReminder}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.modalReminderCancelText}>
                        Batalkan
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              <TouchableOpacity
                style={styles.successActionBtn}
                onPress={() => {
                  setIsSuccessModalVisible(false);
                  router.replace({
                    pathname: "/",
                    params: { tab: "tiket" },
                  });
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.successActionBtnText}>
                  🎟️ Selesai & Lihat Tiket Saya
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.successActionBtn,
                  {
                    backgroundColor: "transparent",
                    borderWidth: 1,
                    borderColor: "#CBD5E1",
                    marginTop: 8,
                  },
                ]}
                onPress={() => {
                  setIsSuccessModalVisible(false);
                  router.replace("/");
                }}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.successActionBtnText,
                    { color: colors.textSecondary },
                  ]}
                >
                  Kembali ke Beranda
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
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
  container: {
    flex: 1,
    width: "100%",
    maxWidth: 520,
    backgroundColor: colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  timerBanner: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  timerBannerExpired: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  timerLeftCol: {
    flex: 1,
    paddingRight: 10,
  },
  timerTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#B45309",
  },
  timerSubtitle: {
    fontSize: 11,
    color: "#78350F",
    marginTop: 2,
  },
  timerBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F59E0B",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  timerBadgeExpired: {
    backgroundColor: colors.danger,
  },
  timerIcon: {
    fontSize: 14,
  },
  timerValue: {
    color: colors.white,
    fontWeight: "800",
    fontSize: 15,
    fontVariant: ["tabular-nums"],
  },
  billCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 20,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  billRowHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  billLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: "600",
  },
  billAmount: {
    fontSize: 22,
    fontWeight: "800",
    color: colors.activeOrange,
    marginTop: 2,
  },
  pnrContainer: {
    alignItems: "flex-end",
  },
  pnrLabel: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  pnrCode: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.primary,
    marginTop: 2,
    letterSpacing: 0.8,
  },
  cardDivider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: 14,
  },
  ticketSummaryBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  summaryTrainRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  summaryTrainName: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.textPrimary,
  },
  summaryTrainClass: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: "700",
  },
  summaryRoute: {
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  summarySeatRow: {
    marginTop: 2,
  },
  summarySeatText: {
    fontSize: 12,
    color: colors.textPrimary,
  },
  highlightText: {
    fontWeight: "700",
    color: colors.primary,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  paymentMethodTabs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  methodTab: {
    width: "48.5%",
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    borderRadius: 14,
    padding: 12,
  },
  methodTabActive: {
    borderColor: colors.primary,
    backgroundColor: "#F0F7FF",
  },
  methodTabIcon: {
    fontSize: 20,
    marginBottom: 4,
  },
  methodTabTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.textPrimary,
  },
  methodTabTitleActive: {
    color: colors.primary,
  },
  methodTabSub: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2,
  },
  methodDetailsCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  qrisHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  qrisLogoBadge: {
    backgroundColor: "#1E293B",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  qrisLogoText: {
    color: colors.white,
    fontWeight: "900",
    fontSize: 12,
    letterSpacing: 1,
  },
  gpnText: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: "600",
  },
  qrisMerchantName: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.textPrimary,
  },
  qrisNmid: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  qrCodeWrapper: {
    alignItems: "center",
    marginVertical: 18,
  },
  qrCodeBox: {
    width: 200,
    height: 200,
    backgroundColor: "#F8FAFC",
    borderWidth: 2,
    borderColor: "#CBD5E1",
    borderRadius: 16,
    padding: 12,
    alignItems: "center",
    justifyContent: "space-between",
  },
  qrPatternGrid: {
    flex: 1,
    width: "100%",
    justifyContent: "space-between",
    flexDirection: "row",
    alignItems: "center",
  },
  qrCornerBlock: {
    width: 44,
    height: 44,
    backgroundColor: "#1E293B",
    borderRadius: 6,
  },
  qrMiddleDots: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.lightBlue,
    alignItems: "center",
    justifyContent: "center",
  },
  qrIconOverlay: {
    fontSize: 20,
  },
  qrHelperText: {
    fontSize: 10,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: 6,
  },
  methodSubheading: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.textPrimary,
    marginBottom: 10,
  },
  bankGrid: {
    gap: 8,
    marginBottom: 16,
  },
  bankButton: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 12,
    borderRadius: 10,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  bankButtonSelected: {
    backgroundColor: "#EFF6FF",
    borderColor: colors.primary,
  },
  bankName: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.textPrimary,
  },
  bankNameSelected: {
    color: colors.primary,
    fontWeight: "700",
  },
  bankBadge: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  bankBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#15803D",
  },
  vaDisplayContainer: {
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  vaLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: "600",
    marginBottom: 6,
  },
  vaNumberRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  vaNumberText: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.textPrimary,
    letterSpacing: 1.2,
  },
  copyButton: {
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  copyButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.primary,
  },
  ewalletRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  ewalletButton: {
    flex: 1,
    minWidth: 70,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
  },
  ewalletButtonSelected: {
    backgroundColor: "#EFF6FF",
    borderColor: colors.primary,
  },
  ewalletName: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textPrimary,
  },
  ewalletNameSelected: {
    color: colors.primary,
    fontWeight: "700",
  },
  phoneInputContainer: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: "600",
    marginBottom: 6,
  },
  phoneInput: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: "600",
    color: colors.textPrimary,
  },
  paymentGuideBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  guideTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textPrimary,
    marginBottom: 4,
  },
  guideText: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  bottomBar: {
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
    paddingHorizontal: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: -3 },
        shadowOpacity: 0.08,
        shadowRadius: 4,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  bottomBarCol: {
    flex: 1,
  },
  bottomTotalLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: "600",
  },
  bottomTotalAmount: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.activeOrange,
    marginTop: 1,
  },
  paySimulateButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 180,
  },
  payButtonDisabled: {
    backgroundColor: "#94A3B8",
  },
  paySimulateButtonText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: "800",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  successModalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: colors.white,
    borderRadius: 24,
    padding: 24,
    alignItems: "center",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.25,
        shadowRadius: 20,
      },
      android: {
        elevation: 10,
      },
    }),
  },
  successIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#DCFCE7",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  successCheckmark: {
    fontSize: 32,
    fontWeight: "900",
    color: colors.success,
  },
  successTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: colors.textPrimary,
    marginBottom: 4,
  },
  successSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: "center",
    marginBottom: 18,
    lineHeight: 18,
  },
  successDetailBox: {
    width: "100%",
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 20,
    gap: 8,
  },
  successRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  successLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  successVal: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textPrimary,
  },
  successValBold: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.textPrimary,
  },
  successActionBtn: {
    width: "100%",
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  successActionBtnText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: "800",
  },

  // Biometric Security Verification Styles
  biometricCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 16,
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
    }),
  },
  biometricCardVerified: {
    borderColor: "#86EFAC",
    backgroundColor: "#F0FDF4",
  },
  biometricHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 12,
  },
  biometricTitleGroup: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  biometricIcon: {
    fontSize: 22,
    marginTop: 1,
  },
  biometricTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.textPrimary,
  },
  biometricSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
  biometricStatusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  biometricBadgePending: {
    backgroundColor: "#FEF3C7",
  },
  biometricBadgeSuccess: {
    backgroundColor: "#DCFCE7",
  },
  biometricStatusBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  biometricBadgeTextPending: {
    color: "#B45309",
  },
  biometricBadgeTextSuccess: {
    color: "#15803D",
  },
  biometricMethodInfo: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.primary,
    marginBottom: 10,
  },
  biometricActionBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  biometricActionBtnVerified: {
    backgroundColor: colors.success,
  },
  biometricActionBtnText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: "700",
  },
  authErrorBox: {
    marginTop: 10,
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  authErrorText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
    lineHeight: 17,
  },
  modalReminderBox: {
    width: "100%",
    marginBottom: 12,
  },
  modalReminderBtn: {
    backgroundColor: colors.lightBlue,
    borderWidth: 1,
    borderColor: "#93C5FD",
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  modalReminderBtnText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: "700",
  },
  modalReminderActiveRow: {
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  modalReminderActiveText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#B45309",
  },
  modalReminderCancelBtn: {
    backgroundColor: "#FEE2E2",
    borderWidth: 1,
    borderColor: "#FCA5A5",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  modalReminderCancelText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#DC2626",
  },
});
