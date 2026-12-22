import { useEffect, useState } from "react";
import { AppState, Linking, Platform, Pressable, Text, View } from "react-native";
import * as Application from "expo-application";
import { needsStoreUpdate, storeUrlForPlatform, type MinAppVersionConfig } from "../lib/app-version";

const API_BASE = "https://order.celsiuscoffee.com";

function nativeBinaryVersion(): string {
  // Application.nativeApplicationVersion is the store binary
  // (CFBundleShortVersionString / versionName). expoConfig.version
  // follows the currently running OTA and would let an old binary skip
  // the store update after it received a newer JS bundle.
  const native = Application.nativeApplicationVersion;
  if (typeof native === "string" && native.trim()) return native.trim();
  // Missing native version: fail open rather than reading the OTA
  // manifest, which would hide an old binary behind a new JS version.
  return "";
}

async function fetchMinAppVersion(): Promise<MinAppVersionConfig | null> {
  try {
    const res = await fetch(`${API_BASE}/api/settings?key=${encodeURIComponent("min_app_version")}`, {
      headers: {
        "Content-Type": "application/json",
        Origin: API_BASE,
        Referer: API_BASE + "/",
      },
    });
    if (!res.ok) return null;
    const value = (await res.json()) as MinAppVersionConfig | null;
    if (!value || typeof value !== "object") return null;
    return value;
  } catch {
    // Fail open: a settings outage must not lock every customer out of
    // ordering. The next poll retries.
    return null;
  }
}

// Full-screen block shown when Office › Pickup › Settings has
// force-update on and this phone's STORE BINARY is below the minimum.
// Polls on launch, every 60s, and whenever the app returns to the
// foreground, so flipping the setting does not wait for a relaunch.
export function ForceUpdateGate() {
  const [blocked, setBlocked] = useState(false);
  const [minVersion, setMinVersion] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const sync = () => {
      fetchMinAppVersion().then((cfg) => {
        if (cancelled || !cfg) return;
        const platform = Platform.OS;
        const native = nativeBinaryVersion();
        const mustUpdate = needsStoreUpdate(native, cfg, platform);
        setBlocked(mustUpdate);
        setMinVersion(mustUpdate ? (platform === "ios" ? cfg.ios ?? null : cfg.android ?? null) : null);
      });
    };

    sync();
    const interval = setInterval(sync, 60_000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });
    return () => {
      cancelled = true;
      clearInterval(interval);
      sub.remove();
    };
  }, []);

  if (!blocked) return null;

  const storeUrl = storeUrlForPlatform(Platform.OS);

  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        zIndex: 20000,
        backgroundColor: "#160800",
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 28,
      }}
    >
      <Text
        style={{
          color: "#FFFFFF",
          fontFamily: "Peachi-Bold",
          fontSize: 22,
          textAlign: "center",
        }}
      >
        Update Celsius Coffee
      </Text>
      <Text
        style={{
          color: "rgba(255,255,255,0.78)",
          fontFamily: "SpaceGrotesk_400Regular",
          fontSize: 15,
          textAlign: "center",
          marginTop: 12,
          lineHeight: 22,
        }}
      >
        This version can hide orders you already paid for. Update from the
        {Platform.OS === "ios" ? " App Store" : " Play Store"} to keep seeing
        your orders.
        {minVersion ? ` Version ${minVersion} or later is required.` : ""}
      </Text>
      {storeUrl ? (
        <Pressable
          onPress={() => {
            Linking.openURL(storeUrl).catch(() => {});
          }}
          style={{
            marginTop: 28,
            backgroundColor: "#A2492C",
            borderRadius: 999,
            paddingHorizontal: 22,
            paddingVertical: 14,
          }}
        >
          <Text
            style={{
              color: "#FFFFFF",
              fontFamily: "Peachi-Bold",
              fontSize: 15,
            }}
          >
            {Platform.OS === "ios" ? "Open App Store" : "Open Play Store"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
