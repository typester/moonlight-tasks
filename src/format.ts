// Numbers as the page shows them: 1.63M, 494k.

function millions(n: number, fixed: boolean): string {
  const s = (n / 1e6).toFixed(2);
  return `${fixed ? s : s.replace(/\.?0+$/, "")}M`;
}

/** XP and totals: 1.63M, 2.4M, 494k, 812. */
export function short(n: number): string {
  if (n >= 999_500) return millions(n, false);
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

/** Effort done and needed, side by side: 1.51M / 2.40M, 269k / 866k. */
export function effort(n: number): string {
  if (n >= 999_500) return millions(n, true);
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

export function count(n: number): string {
  return n.toLocaleString("en-US");
}

/** A whole percent, rounded down: 99.9% is not done, and the parts of a task never add up to more than its bar says. */
export function percent(part: number, total: number): number {
  return Math.floor((part * 100) / total);
}

/** Time left, roughly: <1m, ~26m, ~1h 47m, ~1d 13h. */
export function timeLeft(seconds: number): string {
  if (seconds < 60) return "<1m";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `~${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `~${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  return `~${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** When something at `at` (ms) happens, in the visitor's own clock: "3:12 PM", or "Tue 3:12 PM" on another day. */
export function clockAt(at: number, now: number): string {
  const when = new Date(at);
  const sameDay = when.toDateString() === new Date(now).toDateString();
  return when.toLocaleString([], sameDay ? { hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
}

/** "50k", "1.5M", "50000" or nothing. */
export function parseXp(text: string): number | null {
  const m = /^\s*([\d.,]+)\s*([kKmM]?)\s*$/.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2].toLowerCase();
  return Math.round(n * (unit === "k" ? 1e3 : unit === "m" ? 1e6 : 1));
}
