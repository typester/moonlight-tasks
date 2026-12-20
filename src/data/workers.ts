// Who is working on each public craft, from the claim feed's transactions while Details is on.
//
// A swing writes the player's action and the craft's row in one transaction, at its start and at its end, so a
// transaction holding exactly one public craft's row and a Craft action at that craft's station names who swung it,
// even where a station holds several public crafts of the same recipe. A Craft action beside no public craft is a
// swing at a craft that is not public: that player is no longer on a public one.

/** A player stays listed this long after their last swing on a craft: as long as its bar pulses. */
export const WORKING_FOR_MS = 60_000;

export interface SwingRows {
  /** The public crafts whose rows the transaction inserted, with their stations. */
  crafts: { id: string; buildingId: string }[];
  /** The Craft actions it inserted: the player and the building the action targets. */
  actions: { playerId: string; target: string | null }[];
}

interface Place {
  craftId: string;
  since: number;
  last: number;
}

export class Workers {
  private places = new Map<string, Place>();

  observe(tx: SwingRows, now: number) {
    if (!tx.actions.length) return;
    if (tx.crafts.length === 0) {
      for (const a of tx.actions) this.places.delete(a.playerId);
      return;
    }
    if (tx.crafts.length > 1) return;
    const craft = tx.crafts[0];
    for (const a of tx.actions) {
      if (a.target !== craft.buildingId) continue;
      const held = this.places.get(a.playerId);
      const since = held && held.craftId === craft.id && now - held.last < WORKING_FOR_MS ? held.since : now;
      this.places.set(a.playerId, { craftId: craft.id, since, last: now });
    }
  }

  /** The players working on each craft, in the order they started on it. */
  byCraft(now: number): Map<string, string[]> {
    const lists = new Map<string, { playerId: string; since: number }[]>();
    for (const [playerId, p] of this.places) {
      if (now - p.last >= WORKING_FOR_MS) {
        this.places.delete(playerId);
        continue;
      }
      const list = lists.get(p.craftId) ?? [];
      list.push({ playerId, since: p.since });
      lists.set(p.craftId, list);
    }
    const out = new Map<string, string[]>();
    for (const [craftId, list] of lists) {
      list.sort((a, b) => a.since - b.since || a.playerId.localeCompare(b.playerId));
      out.set(craftId, list.map((x) => x.playerId));
    }
    return out;
  }

  clear() {
    this.places.clear();
  }
}
