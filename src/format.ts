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

/** "50k", "1.5M", "50000" or nothing. */
export function parseXp(text: string): number | null {
  const m = /^\s*([\d.,]+)\s*([kKmM]?)\s*$/.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2].toLowerCase();
  return Math.round(n * (unit === "k" ? 1e3 : unit === "m" ? 1e6 : 1));
}
