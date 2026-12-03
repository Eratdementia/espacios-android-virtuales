import { describe, expect, it } from "vitest";
import { patchConfig } from "../server/sdk.ts";

const base = [
  "PlayStore.enabled=no",
  "hw.cpu.ncore=4",
  "hw.ramSize=2G",
  "hw.lcd.width=1080",
  "hw.lcd.height=2400",
  "hw.lcd.density=420",
  "image.sysdir.1=system-images/android-35/google_apis_playstore/arm64-v8a/",
].join("\n");

const get = (text: string, key: string) => text.split("\n").find((l) => l.startsWith(key + "="))?.split("=")[1];

describe("patchConfig", () => {
  it("celular: Play Store, 2 núcleos, 2048 MB y 720x1600", () => {
    const t = patchConfig(base, "celular");
    expect(get(t, "PlayStore.enabled")).toBe("yes");
    expect(get(t, "hw.cpu.ncore")).toBe("2");
    expect(get(t, "hw.ramSize")).toBe("2048M");
    expect(get(t, "hw.lcd.width")).toBe("720");
    expect(get(t, "hw.lcd.height")).toBe("1600");
    expect(get(t, "hw.lcd.density")).toBe("320");
  });
  it("tablet: resolución horizontal reducida", () => {
    const t = patchConfig(base, "tablet");
    expect(get(t, "hw.lcd.width")).toBe("1280");
    expect(get(t, "hw.lcd.height")).toBe("800");
  });
  it("conserva las demás líneas y añade las que faltan", () => {
    const t = patchConfig("image.sysdir.1=x/", "celular");
    expect(get(t, "image.sysdir.1")).toBe("x/");
    expect(get(t, "hw.ramSize")).toBe("2048M");
  });
});
