export const APP_VERSION = "1.10.1";
export const FORMAT_VERSION = "1.5";

// Newer formats are refused because ignoring unknown fields could ignore spoiler controls.
export function checkFormatVersion(v: unknown): { ok: true; legacy: boolean } | { ok: false; message: string } {
  if (v === "0.1") return { ok: true, legacy: true };
  if (typeof v !== "string") return { ok: false, message: "対応していない形式の番号です" };

  const match = /^(\d+)\.(\d+)$/.exec(v);
  if (!match) return { ok: false, message: "対応していない形式の番号です" };

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const [supportedMajor, supportedMinor] = FORMAT_VERSION.split(".").map(Number) as [number, number];
  if (major > supportedMajor || (major === supportedMajor && minor > supportedMinor)) {
    return {
      ok: false,
      message: `このデータは形式 ${v} です。このアプリは形式 ${FORMAT_VERSION} まで対応しています。新しいアプリで開いてください`,
    };
  }
  if (major === supportedMajor && minor <= supportedMinor) return { ok: true, legacy: false };
  return { ok: false, message: "対応していない形式の番号です" };
}
