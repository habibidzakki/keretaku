import React, { useCallback, useEffect } from "react";
import * as Notifications from "expo-notifications";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { DesignSystem } from "@/constants/theme";
import { setupDeviceAndChannel } from "@/lib/notificationService";

const { colors } = DesignSystem;
const handledNotificationIds = new Set<string>();

function RootNavigationGuard() {
  const { user, isLoading, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  const isAuthLoading = isLoading ?? loading ?? false;

  const routeToTargetScreen = useCallback(
    (response: Notifications.NotificationResponse) => {
      const requestId = response.notification.request.identifier;
      if (!requestId || handledNotificationIds.has(requestId)) {
        return;
      }
      handledNotificationIds.add(requestId);

      const data = response.notification.request.content.data as
        | Record<string, unknown>
        | undefined;
      const screen = data?.screen;
      const kodeBooking =
        typeof data?.kodeBooking === "string" && data.kodeBooking.trim().length > 0
          ? data.kodeBooking.trim()
          : undefined;

      if (typeof screen === "string" && screen.startsWith("/")) {
        let targetHref = screen;
        if (kodeBooking && !screen.includes("kodeBooking=")) {
          const separator = screen.includes("?") ? "&" : "?";
          targetHref = `${screen}${separator}kodeBooking=${encodeURIComponent(kodeBooking)}`;
        }
        router.push(targetHref as any);
      } else {
        router.replace("/");
      }
    },
    [router]
  );

  useEffect(() => {
    if (Platform.OS === "web") return;
    void setupDeviceAndChannel();
  }, []);

  useEffect(() => {
    if (isAuthLoading || Platform.OS === "web") return;

    let isMounted = true;

    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (isMounted && response) {
          console.log("[Keretaku][Cold-Start Notification]", {
            id: response.notification.request.identifier,
            data: response.notification.request.content.data,
          });
          routeToTargetScreen(response);
        }
      })
      .catch((err) => {
        console.warn("Gagal membaca getLastNotificationResponseAsync:", err);
      });

    const receivedSubscription = Notifications.addNotificationReceivedListener(
      (notification) => {
        console.log("[Keretaku][Foreground Notification]", {
          id: notification.request.identifier,
          title: notification.request.content.title,
          body: notification.request.content.body,
          data: notification.request.content.data,
        });
      }
    );

    const responseSubscription =
      Notifications.addNotificationResponseReceivedListener((response) => {
        console.log("[Keretaku][Background/Tap Notification]", {
          id: response.notification.request.identifier,
          data: response.notification.request.content.data,
        });
        routeToTargetScreen(response);
      });

    return () => {
      isMounted = false;
      receivedSubscription.remove();
      responseSubscription.remove();
    };
  }, [isAuthLoading, routeToTargetScreen]);

  useEffect(() => {
    if (isAuthLoading) return;

    const currentRoute = (segments as string[])[0] || "";
    const isProtectedRoute =
      currentRoute === "pembayaran" || currentRoute === "profile";
    const isAuthRoute = currentRoute === "login";

    // Route Guard:
    // 1. Jika belum login dan mengakses halaman terproteksi, arahkan ke login
    if (!user && isProtectedRoute) {
      router.replace("/login" as any);
    }
    // 2. Jika user sudah login dan berada di halaman login, arahkan ke beranda (/)
    else if (user && isAuthRoute) {
      router.replace("/");
    }
  }, [user, isAuthLoading, segments, router]);

  // Saat loading === true, tampilkan layar loading tanpa melakukan redirect (mencegah flicker)
  if (isAuthLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="detail" options={{ headerShown: false }} />
      <Stack.Screen name="pembayaran" options={{ headerShown: false }} />
      <Stack.Screen name="pilih-kursi" options={{ headerShown: false }} />
      <Stack.Screen name="profile" options={{ headerShown: false }} />
      <Stack.Screen name="notifications" options={{ headerShown: false }} />
      <Stack.Screen name="explore" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <RootNavigationGuard />
    </AuthProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: "center",
    alignItems: "center",
  },
});
