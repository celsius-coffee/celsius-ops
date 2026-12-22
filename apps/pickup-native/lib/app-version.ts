// Store-update gate helpers. Kept free of React Native imports so the
// root vitest suite can cover the comparison without the Expo runtime.
//
// The marketing version inside an OTA (`expoConfig.version`) is NOT the
// binary the customer installed. A 1.0.3 phone that already pulled a
// 1.0.5 JS bundle would look current if we compared the OTA version,
// and the store update that embeds the fixed Orders bundle would never
// be required. Always compare the native binary version.

export type MinAppVersionConfig = {
  ios?: string;
  android?: string;
  forceUpdate?: boolean;
};

export const STORE_URLS = {
  ios: "https://apps.apple.com/app/id6766792077",
  android: "https://play.google.com/store/apps/details?id=com.celsiuscoffee.pickup.next",
} as const;

/** Numeric semver compare. Returns -1 if a < b, 0 equal, 1 if a > b. */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const core = v.split(/[-+]/)[0] ?? "0";
    return core.split(".").map((n) => Number(n) || 0);
  };
  const av = parse(a);
  const bv = parse(b);
  const len = Math.max(av.length, bv.length);
  for (let i = 0; i < len; i++) {
    const ai = av[i] ?? 0;
    const bi = bv[i] ?? 0;
    if (ai < bi) return -1;
    if (ai > bi) return 1;
  }
  return 0;
}

export function minVersionForPlatform(
  cfg: MinAppVersionConfig | null | undefined,
  platform: string,
): string | null {
  if (!cfg) return null;
  if (platform === "ios") return cfg.ios?.trim() || null;
  if (platform === "android") return cfg.android?.trim() || null;
  return null;
}

/** True only when the admin has turned force-update on AND this binary
 *  is below the configured minimum for its store. Missing config, a
 *  failed fetch, or a web/PWA platform all fail open. */
export function needsStoreUpdate(
  nativeVersion: string,
  cfg: MinAppVersionConfig | null | undefined,
  platform: string,
): boolean {
  if (!cfg || cfg.forceUpdate !== true) return false;
  const min = minVersionForPlatform(cfg, platform);
  if (!min) return false;
  if (!nativeVersion.trim()) return false;
  return compareSemver(nativeVersion, min) < 0;
}

export function storeUrlForPlatform(platform: string): string | null {
  if (platform === "ios") return STORE_URLS.ios;
  if (platform === "android") return STORE_URLS.android;
  return null;
}
