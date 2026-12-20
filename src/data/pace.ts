// Each craft's pace: its progress as it changed over the last two minutes, and the time left at that pace.
//
// The first value seen of a craft is only where it stood: the time it took to get there is unknown, so the pace is
// measured between changes, which keeps a craft that was still for an hour from looking slow when someone starts on it.

export const PACE_WINDOW_MS = 120_000;
const MIN_CHANGES = 3;
const MIN_SPAN_MS = 5_000;

interface Sample {
  t: number;
  progress: number;
}

export class Pace {
  private seen = new Map<string, number>();
  private changes = new Map<string, Sample[]>();

  /** Notes a craft's progress as it stands now; only a change from the value seen before is kept. */
  note(id: string, progress: number, now: number) {
    const before = this.seen.get(id);
    this.seen.set(id, progress);
    if (before === undefined || before === progress) return;
    const list = (this.changes.get(id) ?? []).filter((s) => now - s.t <= PACE_WINDOW_MS);
    list.push({ t: now, progress });
    this.changes.set(id, list);
  }

  /** Seconds until `left` more progress at the pace of the last two minutes; null with fewer than three changes
   * there, or less than five seconds between the first and the last. A rest since the last change slows the pace,
   * counting for at most as long as the changes span: just after the page opens, a few seconds of work followed by a
   * pause would otherwise make the time left jump many times over. */
  secondsLeft(id: string, left: number, now: number): number | null {
    const list = (this.changes.get(id) ?? []).filter((s) => now - s.t <= PACE_WINDOW_MS);
    if (list.length < MIN_CHANGES) return null;
    const first = list[0];
    const last = list[list.length - 1];
    const gained = last.progress - first.progress;
    const worked = last.t - first.t;
    if (worked < MIN_SPAN_MS || gained <= 0) return null;
    const span = worked + Math.min(Math.max(now - last.t, 0), worked);
    return Math.max(0, left) / (gained / span) / 1000;
  }

  /** Forgets the crafts not in `ids` (finished, or no longer public). */
  keep(ids: Set<string>) {
    for (const id of this.seen.keys()) {
      if (ids.has(id)) continue;
      this.seen.delete(id);
      this.changes.delete(id);
    }
  }
}
