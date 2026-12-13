import { describe, expect, it } from "vitest";
import { defaultTools, execPlan, patchConfig, stopHint, systemImage, toShellCommand } from "../server/sdk.ts";

describe("systemImage", () => {
  it("Mac con Apple Silicon usa arm64-v8a", () => {
    expect(systemImage("darwin", "arm64")).toBe("system-images;android-35;google_apis_playstore;arm64-v8a");
  });
  it("Windows Intel/AMD usa x86_64", () => {
    expect(systemImage("win32", "x64")).toBe("system-images;android-35;google_apis_playstore;x86_64");
  });
});

describe("defaultTools en Windows", () => {
  const home = "C:\\Users\\ana";
  it("usa %LOCALAPPDATA%\\Android\\Sdk y los .exe/.bat", () => {
    const t = defaultTools("win32", { LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local" }, home);
    const sdk = "C:\\Users\\ana\\AppData\\Local\\Android\\Sdk";
    expect(t.adb).toBe(`${sdk}\\platform-tools\\adb.exe`);
    expect(t.emulator).toBe(`${sdk}\\emulator\\emulator.exe`);
    expect(t.avdmanager).toBe(`${sdk}\\cmdline-tools\\latest\\bin\\avdmanager.bat`);
    expect(t.avdHome).toBe("C:\\Users\\ana\\.android\\avd");
    expect(t.env.ANDROID_HOME).toBe(sdk);
  });
  it("respeta ANDROID_HOME", () => {
    const t = defaultTools("win32", { ANDROID_HOME: "D:\\Sdk", LOCALAPPDATA: "C:\\x" }, home);
    expect(t.adb).toBe("D:\\Sdk\\platform-tools\\adb.exe");
  });
  it("sin LOCALAPPDATA cae en <home>\\AppData\\Local", () => {
    const t = defaultTools("win32", {}, home);
    expect(t.emulator).toBe("C:\\Users\\ana\\AppData\\Local\\Android\\Sdk\\emulator\\emulator.exe");
  });
});

describe("carpeta de los espacios (AVD)", () => {
  const home = "C:\\Users\\ana";
  it("ESPACIOS_AVD_HOME manda: se usa y se pasa al SDK como ANDROID_AVD_HOME", () => {
    const t = defaultTools("win32", { ESPACIOS_AVD_HOME: "D:\\EspaciosAndroid\\avd", ANDROID_AVD_HOME: "E:\\otro" }, home);
    expect(t.avdHome).toBe("D:\\EspaciosAndroid\\avd");
    expect(t.env.ANDROID_AVD_HOME).toBe("D:\\EspaciosAndroid\\avd");
  });
  it("sin ESPACIOS_AVD_HOME respeta un ANDROID_AVD_HOME ya definido", () => {
    const t = defaultTools("win32", { ANDROID_AVD_HOME: "E:\\avd" }, home);
    expect(t.avdHome).toBe("E:\\avd");
    expect(t.env.ANDROID_AVD_HOME).toBe("E:\\avd");
  });
  it("sin nada, ~/.android/avd y no se define ANDROID_AVD_HOME", () => {
    const t = defaultTools("win32", {}, home);
    expect(t.avdHome).toBe("C:\\Users\\ana\\.android\\avd");
    expect(t.env.ANDROID_AVD_HOME).toBeUndefined();
  });
  it("también en Mac", () => {
    const t = defaultTools("darwin", { ESPACIOS_AVD_HOME: "/Volumes/Datos/avd" }, "/Users/ana");
    expect(t.avdHome).toBe("/Volumes/Datos/avd");
    expect(t.env.ANDROID_AVD_HOME).toBe("/Volumes/Datos/avd");
  });
});

describe("defaultTools en Mac (sin cambios)", () => {
  it("usa ~/Library/Android/sdk y avdmanager de Homebrew", () => {
    const t = defaultTools("darwin", {}, "/Users/ana");
    expect(t.adb).toBe("/Users/ana/Library/Android/sdk/platform-tools/adb");
    expect(t.emulator).toBe("/Users/ana/Library/Android/sdk/emulator/emulator");
    expect(t.avdmanager).toBe("/opt/homebrew/bin/avdmanager");
    expect(t.avdHome).toBe("/Users/ana/.android/avd");
  });
});

describe("toShellCommand (lista blanca para avdmanager.bat)", () => {
  const bat = "C:\\Users\\José\\AppData\\Local\\Android\\Sdk\\cmdline-tools\\latest\\bin\\avdmanager.bat";
  it("entrecomilla el .bat y cada argumento (el ; del paquete queda protegido)", () => {
    expect(toShellCommand(bat, ["create", "avd", "-n", "espacio_3", "-k", "system-images;android-35;google_apis_playstore;x86_64", "-d", "pixel_6"]))
      .toBe(`"${bat}" "create" "avd" "-n" "espacio_3" "-k" "system-images;android-35;google_apis_playstore;x86_64" "-d" "pixel_6"`);
  });
  it("acepta rutas con espacios y paréntesis", () => {
    expect(() => toShellCommand("C:\\Program Files (x86)\\Android\\avdmanager.bat", ["list"])).not.toThrow();
  });
  for (const bad of ["a&calc", "a|b", "a>b", "a<b", "a^b", "%PATH%", "!x!", 'a"b', "a b", "(x)", "a\nb", ""]) {
    it(`rechaza el argumento ${JSON.stringify(bad)}`, () => {
      expect(() => toShellCommand(bat, ["delete", "avd", "-n", bad])).toThrow(/no permitido/);
    });
  }
  for (const bad of ["C:\\a&b\\avdmanager.bat", "C:\\%x%\\avdmanager.bat", 'C:\\a"\\avdmanager.bat', "C:\\a\\avdmanager.exe"]) {
    it(`rechaza la ruta ${JSON.stringify(bad)}`, () => {
      expect(() => toShellCommand(bad, ["list"])).toThrow(/no permitid/);
    });
  }
});

describe("execPlan", () => {
  it("en Windows, un .bat va por el shell con la lista blanca", () => {
    expect(execPlan("C:\\sdk\\avdmanager.bat", ["list", "avd"], "win32")).toEqual({ shell: true, command: '"C:\\sdk\\avdmanager.bat" "list" "avd"' });
  });
  it("en Windows, un .exe se ejecuta sin shell", () => {
    expect(execPlan("C:\\sdk\\adb.exe", ["devices"], "win32")).toEqual({ shell: false, file: "C:\\sdk\\adb.exe", args: ["devices"] });
  });
  it("en Mac nunca usa shell", () => {
    expect(execPlan("/opt/homebrew/bin/avdmanager", ["list"], "darwin")).toEqual({ shell: false, file: "/opt/homebrew/bin/avdmanager", args: ["list"] });
  });
});

describe("stopHint", () => {
  it("Windows nombra el Administrador de tareas", () => {
    expect(stopHint("win32")).toMatch(/Administrador de tareas/);
  });
  it("Mac nombra el Monitor de Actividad", () => {
    expect(stopHint("darwin")).toMatch(/Monitor de Actividad/);
  });
  it("los acentos llegan bien (sin «Ã©»)", () => {
    expect(stopHint("win32")).toMatch(/^Ciérralo /);
    expect(stopHint("darwin")).toMatch(/^Ciérralo /);
  });
});

describe("patchConfig con finales de línea de Windows", () => {
  it("no deja \\r sueltos", () => {
    const t = patchConfig("hw.cpu.ncore=4\r\nimage.sysdir.1=x/\r\n", "celular");
    expect(t).not.toContain("\r");
    expect(t).toContain("hw.cpu.ncore=2\n");
    expect(t).toContain("image.sysdir.1=x/\n");
  });
});
