// How much each player did on each public craft while Details was on and the page open, kept in this browser. Nothing
// says who did the rest here: it is what the craft's own progress has beyond what was seen.

import { percent } from "@/format";

const KEY = "contributions:v1";
const SAVE_EVERY_MS = 5_000;
/** A craft off the list is kept this long: one made private for a moment comes back. */
const KEEP_MS = 86_400_000;

interface Craft {
  /** When it was last on the list. */
  at: number;
  by: Map<string, number>;
}

function read(): Map<string, Craft> {
  const out = new Map<string, Craft>();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, { at: number; by: Record<string, number> }>;
    for (const [id, craft] of Object.entries(saved)) out.set(id, { at: craft.at, by: new Map(Object.entries(craft.by)) });
  } catch {
    // A broken copy: the counting starts over.
  }
  return out;
}

function write(crafts: Map<string, Craft>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...crafts].map(([id, c]) => [id, { at: c.at, by: Object.fromEntries(c.by) }]))));
  } catch {
    // Not kept: the counts last until the page closes.
  }
}

function dropGone(crafts: Map<string, Craft>, now: number) {
  for (const [id, craft] of crafts) if (now - craft.at > KEEP_MS) crafts.delete(id);
}

export class Contributions {
  private crafts = read();
  private unsaved = false;
  private savedAt = 0;

  add(craftId: string, playerId: string, amount: number, now: number) {
    const craft = this.crafts.get(craftId) ?? { at: now, by: new Map<string, number>() };
    craft.by.set(playerId, (craft.by.get(playerId) ?? 0) + amount);
    this.crafts.set(craftId, craft);
    this.unsaved = true;
  }

  /** What each player did on a craft, the most first. */
  of(craftId: string): [playerId: string, amount: number][] {
    return [...(this.crafts.get(craftId)?.by ?? [])].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }

  /** Takes the crafts on the list now, and forgets those off it for a day. */
  keep(listed: Iterable<string>, now: number) {
    for (const id of listed) {
      const craft = this.crafts.get(id);
      if (craft) craft.at = now;
    }
    dropGone(this.crafts, now);
  }

  /** Saves what is new, every five seconds at most, or at once as the page goes away. */
  save(now: number, leaving = false) {
    if (!this.unsaved || (!leaving && now - this.savedAt < SAVE_EVERY_MS)) return;
    this.unsaved = false;
    this.savedAt = now;
    // Another tab counts the same swings, so of the two counts of a player the larger stands. It is never taken into
    // this tab's own counts, which would add to it what the other tab had already added.
    const all = read();
    for (const [id, craft] of this.crafts) {
      const held = all.get(id);
      const by = new Map(held?.by);
      for (const [playerId, amount] of craft.by) by.set(playerId, Math.max(amount, by.get(playerId) ?? 0));
      all.set(id, { at: Math.max(craft.at, held?.at ?? 0), by });
    }
    dropGone(all, now);
    write(all);
  }
}

export interface Shares {
  /** Each player's part of the whole craft, the largest first. */
  byPlayer: Map<string, string>;
  /** The part of it done unseen; null under 1%. */
  untracked: string | null;
}

const shareOf = (part: number, total: number) => {
  const n = percent(part, total);
  return n ? `${n}%` : "<1%";
};

/** The shares to show of a craft, or null while nothing of it was seen: only "not tracked" would say nothing. */
export function sharesOf(amounts: [playerId: string, amount: number][], progress: number, total: number): Shares | null {
  const seen = amounts.reduce((sum, [, amount]) => sum + amount, 0);
  if (!seen) return null;
  const unseen = progress - seen;
  return {
    byPlayer: new Map(amounts.map(([playerId, amount]) => [playerId, shareOf(amount, total)])),
    untracked: unseen * 100 >= total ? shareOf(unseen, total) : null,
  };
}
