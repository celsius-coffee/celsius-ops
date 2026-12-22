import { describe, it, expect } from "vitest";
import {
  compareSemver,
  needsStoreUpdate,
  storeUrlForPlatform,
} from "../apps/pickup-native/lib/app-version";

describe("needsStoreUpdate", () => {
  const on = { ios: "1.0.5", android: "1.0.5", forceUpdate: true };

  it("blocks a 1.0.3 store binary once the minimum is 1.0.5", () => {
    expect(needsStoreUpdate("1.0.3", on, "ios")).toBe(true);
    expect(needsStoreUpdate("1.0.3", on, "android")).toBe(true);
  });

  it("lets the new store binary through", () => {
    expect(needsStoreUpdate("1.0.5", on, "ios")).toBe(false);
    expect(needsStoreUpdate("1.0.6", on, "android")).toBe(false);
  });

  it("does not block while force-update is off, even if the binary is old", () => {
    expect(needsStoreUpdate("1.0.3", { ...on, forceUpdate: false }, "ios")).toBe(false);
  });

  it("fails open when the settings payload is missing", () => {
    expect(needsStoreUpdate("1.0.3", null, "ios")).toBe(false);
    expect(needsStoreUpdate("1.0.3", { forceUpdate: true }, "ios")).toBe(false);
  });

  it("does not apply the native store gate to the web build", () => {
    expect(needsStoreUpdate("1.0.3", on, "web")).toBe(false);
  });

  it("treats the live production floor of 1.0.1 as already satisfied by 1.0.3", () => {
    // Production min_app_version is currently 1.0.1 / forceUpdate true.
    // Shipping the client gate must not lock the installed 1.0.3 fleet
    // until Ammar raises the minimum AFTER the new store build is live.
    const live = { ios: "1.0.1", android: "1.0.1", forceUpdate: true };
    expect(needsStoreUpdate("1.0.3", live, "ios")).toBe(false);
    expect(needsStoreUpdate("1.0.3", live, "android")).toBe(false);
  });
});

describe("compareSemver", () => {
  it("orders the store versions the gate compares", () => {
    expect(compareSemver("1.0.3", "1.0.5")).toBe(-1);
    expect(compareSemver("1.0.5", "1.0.5")).toBe(0);
    expect(compareSemver("1.0.10", "1.0.5")).toBe(1);
  });
});

describe("storeUrlForPlatform", () => {
  it("points at the live Celsius Coffee listings", () => {
    expect(storeUrlForPlatform("ios")).toContain("6766792077");
    expect(storeUrlForPlatform("android")).toContain("com.celsiuscoffee.pickup.next");
  });
});
