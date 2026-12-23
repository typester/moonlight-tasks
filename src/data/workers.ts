// Who is working on each public craft, from the claim feed's transactions while Details is on.
//
// A swing that lands writes a craft_event beside the craft's row: the player, the craft and the progress made. A relay
// that streams no event tables is read through the players' actions instead: a swing writes the player's action and the
// craft's row in one transaction, at its start and at its end, so a transaction holding exactly one public craft's row
// and a Craft action at that craft's station names who swung it, even where a station holds several public crafts of
// the same recipe. There, a Craft action beside no public craft is a swing at a craft that is not public: that player is
// no longer on a public one.

import type { Row } from "@/relay/schema";

/** A player stays listed this long after their last swing on a craft: as long as its bar pulses. */
export const WORKING_FOR_MS = 60_000;

type Rows = Map<string, Row[]>;

export interface Swing {
  playerId: string;
  craftId: string;
  /** What it added to the craft's progress: 0 at a swing's start. */
  gained: number;
}

export interface Reading {
  swings: Swing[];
  /** Players who swung at something other than a public craft. */
  elsewhere: string[];
  /** A craft's progress moved and nothing beside it says who moved it. */
  unnamed: boolean;
}

/** What a transaction's rows say of who works on what. */
export function readSwings(inserts: Rows, deletes: Rows): Reading {
  const events = inserts.get("craft_event") ?? [];
  if (events.length) {
    const swings = events.map((r) => ({
      playerId: String(r.actor_entity_id),
      craftId: String(r.target_entity_id),
      gained: Number(r.progress),
    }));
    return { swings, elsewhere: [], unnamed: false };
  }

  const actions = (inserts.get("player_action_state") ?? []).filter((r) => String(r.action_type).toLowerCase() === "craft");
  const before = new Map((deletes.get("progressive_action_state") ?? []).map((r) => [String(r.entity_id), Number(r.progress)]));
  const crafts = new Map<string, { buildingId: string; gained: number }>();
  for (const r of inserts.get("progressive_action_state") ?? []) {
    const id = String(r.entity_id);
    const progress = Number(r.progress);
    crafts.set(id, { buildingId: String(r.building_entity_id), gained: progress - (before.get(id) ?? progress) });
  }
  if (!crafts.size) return { swings: [], elsewhere: actions.map((r) => String(r.entity_id)), unnamed: false };

  const [[craftId, craft]] = crafts;
  const players = new Set(actions.filter((r) => String(r.target) === craft.buildingId).map((r) => String(r.entity_id)));
  if (crafts.size > 1 || players.size !== 1) {
    return { swings: [], elsewhere: [], unnamed: [...crafts.values()].some((c) => c.gained > 0) };
  }
  return { swings: [{ playerId: [...players][0], craftId, gained: craft.gained }], elsewhere: [], unnamed: false };
}

interface Place {
  craftId: string;
  since: number;
  last: number;
}

export class Workers {
  private places = new Map<string, Place>();

  swung(playerId: string, craftId: string, now: number) {
    const held = this.places.get(playerId);
    const since = held && held.craftId === craftId && now - held.last < WORKING_FOR_MS ? held.since : now;
    this.places.set(playerId, { craftId, since, last: now });
  }

  left(playerId: string) {
    this.places.delete(playerId);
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
