// A readable device name for the "Perangkat tersambung" list. A label for a person, never a decision:
// the header is whatever the client sent.
export type Device = { browser: string; os: string; mobile: boolean };

const first = (ua: string, rules: [RegExp, string][]) => rules.find(([re]) => re.test(ua))?.[1];

export function parseDevice(ua: string | null | undefined): Device {
  const s = ua ?? "";
  // Order matters: Edge, Opera and Samsung also say "Chrome", Chrome also says "Safari", Android also says "Linux".
  const browser = first(s, [
    [/\bEdg(e|A|iOS)?\//, "Edge"],
    [/\bOPR\/|\bOpera\b/, "Opera"],
    [/SamsungBrowser\//, "Samsung Internet"],
    [/Firefox\/|FxiOS\//, "Firefox"],
    [/Chrome\/|CriOS\//, "Chrome"],
    [/Safari\//, "Safari"],
  ]);
  const os = first(s, [
    [/iPhone|iPod/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/Windows/, "Windows"],
    [/CrOS/, "ChromeOS"],
    [/Mac OS X|Macintosh/, "macOS"],
    [/Linux/, "Linux"],
  ]);
  return { browser: browser ?? "Browser lain", os: os ?? "Perangkat lain", mobile: /iPhone|iPod|iPad|Android|Mobile/.test(s) };
}
