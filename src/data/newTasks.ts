// Which public crafts are new since the page opened. The first set seen is the baseline; any id that enters the set
// later is new, including one that came while the connection was down (it shows in the next first answer).

export const NEW_FOR_MS = 10 * 60_000;

export class NewTasks {
  private known = new Set<string>();
  private since = new Map<string, number>();
  private baseline = false;

  /** Takes the current ids; returns those that are new. */
  observe(ids: Iterable<string>, now: number): string[] {
    const fresh: string[] = [];
    for (const id of ids) {
      if (this.known.has(id)) continue;
      this.known.add(id);
      if (this.baseline) {
        fresh.push(id);
        this.since.set(id, now);
      }
    }
    this.baseline = true;
    return fresh;
  }

  isNew(id: string, now: number): boolean {
    const at = this.since.get(id);
    return at !== undefined && now - at < NEW_FOR_MS;
  }
}
