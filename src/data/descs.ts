// The game's static rows the page needs, read from idc-global by id as they come up (recipes, their outputs, the
// claim's building types, tool items, names of non-members), and kept in localStorage for a week.

import { query } from "@/relay/oneshot";
import type { Row } from "@/relay/schema";

export const GLOBAL_MODULE = "idc-global";
export const GLOBAL_TABLES = [
  "crafting_recipe_desc",
  "item_desc",
  "cargo_desc",
  "building_desc",
  "skill_desc",
  "tool_type_desc",
  "tool_desc",
  "player_username_state",
  "player_lowercase_username_state",
  "user_state",
  "user_region_state",
];

export type ThingKind = "Item" | "Cargo";

export interface Recipe {
  skillId: number | null;
  xpPerProgress: number;
  levels: { skillId: number; level: number }[];
  tools: { toolType: number; tier: number }[];
  actions: number;
  out: { kind: ThingKind; id: number; qty: number } | null;
}

export interface Thing {
  name: string;
  tier: number;
  icon: string;
}

/** A building type with crafting slots (a station), or null for any other building. */
export interface StationType {
  name: string;
  tier: number;
}

export interface Skill {
  id: number;
  name: string;
  profession: boolean;
}

export interface ToolItem {
  toolType: number;
  tier: number;
}

const STORE_KEY = "descs:v1";
const KEEP_MS = 7 * 86_400_000;
const RETRY_MISS_MS = 3_600_000;

export const thingKey = (kind: ThingKind, id: number) => `${kind}:${id}`;

const kindOf = (v: unknown): ThingKind => (String(v).toLowerCase() === "cargo" ? "Cargo" : "Item");

export function recipeOf(r: Row): Recipe {
  const xp = (r.experience_per_progress as { skill_id: number; quantity: number }[]) ?? [];
  const out = ((r.crafted_item_stacks as { item_id: number; quantity: number; item_type: unknown }[]) ?? [])[0];
  return {
    skillId: xp[0]?.skill_id ?? null,
    xpPerProgress: xp[0]?.quantity ?? 0,
    levels: ((r.level_requirements as { skill_id: number; level: number }[]) ?? []).map((l) => ({
      skillId: l.skill_id,
      level: l.level,
    })),
    tools: ((r.tool_requirements as { tool_type: number; level: number }[]) ?? []).map((t) => ({
      toolType: t.tool_type,
      tier: t.level,
    })),
    actions: Number(r.actions_required ?? 0),
    out: out ? { kind: kindOf(out.item_type), id: out.item_id, qty: out.quantity } : null,
  };
}

export function stationTypeOf(r: Row): StationType | null {
  const fns = (r.functions as { crafting_slots: number; level: number }[]) ?? [];
  const crafting = fns.find((f) => f.crafting_slots > 0);
  return crafting ? { name: String(r.name), tier: crafting.level } : null;
}

type Wanted = {
  recipes: Set<number>;
  things: Set<string>;
  buildings: Set<number>;
  tools: Set<number>;
  names: Set<string>;
};

export class Descs {
  recipes = new Map<number, Recipe>();
  things = new Map<string, Thing>();
  buildings = new Map<number, StationType | null>();
  skills = new Map<number, Skill>();
  toolTypes = new Map<number, string>();
  tools = new Map<number, ToolItem | null>();
  names = new Map<string, string>();

  private wanted: Wanted = { recipes: new Set(), things: new Set(), buildings: new Set(), tools: new Set(), names: new Set() };
  private missed = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private savedAt = Date.now();

  constructor(private readonly onChange: () => void) {
    this.load();
    if (!this.skills.size) this.schedule();
  }

  private load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
      if (!saved || Date.now() - saved.at > KEEP_MS) return;
      this.savedAt = saved.at;
      this.recipes = new Map(saved.recipes);
      this.things = new Map(saved.things);
      this.buildings = new Map(saved.buildings);
      this.skills = new Map((saved.skills as Skill[]).map((s) => [s.id, s]));
      this.toolTypes = new Map(saved.toolTypes);
      this.tools = new Map(saved.tools);
      this.names = new Map(saved.names);
    } catch {
      // A broken copy is read again from the relays.
    }
  }

  private save() {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          at: this.savedAt,
          recipes: [...this.recipes],
          things: [...this.things],
          buildings: [...this.buildings],
          skills: [...this.skills.values()],
          toolTypes: [...this.toolTypes],
          tools: [...this.tools],
          names: [...this.names],
        }),
      );
    } catch {
      // Storage full or blocked: the page reads again next time.
    }
  }

  private missedRecently(key: string) {
    const at = this.missed.get(key);
    return at !== undefined && Date.now() - at < RETRY_MISS_MS;
  }

  private want<K>(set: Set<K>, held: Map<K, unknown>, ids: Iterable<K>, prefix: string) {
    let added = false;
    for (const id of ids) {
      if (held.has(id) || set.has(id) || this.missedRecently(`${prefix}:${id}`)) continue;
      set.add(id);
      added = true;
    }
    if (added) this.schedule();
  }

  wantRecipes(ids: Iterable<number>) {
    this.want(this.wanted.recipes, this.recipes, ids, "recipe");
  }
  wantThings(keys: Iterable<string>) {
    this.want(this.wanted.things, this.things, keys, "thing");
  }
  wantBuildings(ids: Iterable<number>) {
    this.want(this.wanted.buildings, this.buildings, ids, "building");
  }
  wantTools(itemIds: Iterable<number>) {
    this.want(this.wanted.tools, this.tools, itemIds, "tool");
  }
  wantNames(entityIds: Iterable<string>) {
    this.want(this.wanted.names, this.names, entityIds, "name");
  }

  /** Whether every id asked for so far has been read or found missing. */
  get settled() {
    const w = this.wanted;
    return !this.busy && !this.timer && !w.recipes.size && !w.things.size && !w.buildings.size && !w.tools.size && !w.names.size;
  }

  private schedule() {
    if (this.timer || this.busy) return;
    this.timer = setTimeout(() => void this.flush(), 120);
  }

  private async flush() {
    this.timer = null;
    const w = this.wanted;
    this.wanted = { recipes: new Set(), things: new Set(), buildings: new Set(), tools: new Set(), names: new Set() };
    const queries: string[] = [];
    if (!this.skills.size) queries.push("SELECT * FROM skill_desc", "SELECT * FROM tool_type_desc");
    for (const id of w.recipes) queries.push(`SELECT * FROM crafting_recipe_desc WHERE id = ${id}`);
    for (const key of w.things) {
      const [kind, id] = key.split(":");
      queries.push(`SELECT * FROM ${kind === "Cargo" ? "cargo_desc" : "item_desc"} WHERE id = ${Number(id)}`);
    }
    for (const id of w.buildings) queries.push(`SELECT * FROM building_desc WHERE id = ${id}`);
    for (const id of w.tools) queries.push(`SELECT * FROM tool_desc WHERE item_id = ${id}`);
    for (const id of w.names) if (/^\d+$/.test(id)) queries.push(`SELECT * FROM player_username_state WHERE entity_id = ${id}`);
    if (!queries.length) return;

    this.busy = true;
    let rows: Map<string, Row[]>;
    try {
      rows = await query(GLOBAL_MODULE, GLOBAL_TABLES, queries);
    } catch {
      // Both relays failed: ask again shortly.
      this.busy = false;
      for (const id of w.recipes) this.wanted.recipes.add(id);
      for (const k of w.things) this.wanted.things.add(k);
      for (const id of w.buildings) this.wanted.buildings.add(id);
      for (const id of w.tools) this.wanted.tools.add(id);
      for (const id of w.names) this.wanted.names.add(id);
      this.timer = setTimeout(() => void this.flush(), 10_000);
      return;
    }
    this.busy = false;
    const now = Date.now();

    for (const r of rows.get("skill_desc") ?? []) {
      const name = String(r.name);
      if (name === "ANY") continue;
      const profession = String(r.skill_category).toLowerCase() === "profession";
      this.skills.set(Number(r.id), { id: Number(r.id), name, profession });
    }
    for (const r of rows.get("tool_type_desc") ?? []) this.toolTypes.set(Number(r.id), String(r.name));

    const outputs: string[] = [];
    for (const r of rows.get("crafting_recipe_desc") ?? []) {
      const recipe = recipeOf(r);
      this.recipes.set(Number(r.id), recipe);
      if (recipe.out) outputs.push(thingKey(recipe.out.kind, recipe.out.id));
    }
    for (const id of w.recipes) if (!this.recipes.has(id)) this.missed.set(`recipe:${id}`, now);

    for (const [table, kind] of [["item_desc", "Item"], ["cargo_desc", "Cargo"]] as const) {
      for (const r of rows.get(table) ?? []) {
        this.things.set(thingKey(kind, Number(r.id)), {
          name: String(r.name),
          tier: Number(r.tier ?? 0),
          icon: String(r.icon_asset_name ?? ""),
        });
      }
    }
    for (const k of w.things) if (!this.things.has(k)) this.missed.set(`thing:${k}`, now);

    for (const r of rows.get("building_desc") ?? []) this.buildings.set(Number(r.id), stationTypeOf(r));
    for (const id of w.buildings) if (!this.buildings.has(id)) this.missed.set(`building:${id}`, now);

    for (const r of rows.get("tool_desc") ?? []) {
      this.tools.set(Number(r.item_id), { toolType: Number(r.tool_type), tier: Number(r.level) });
    }
    for (const id of w.tools) if (!this.tools.has(id)) this.tools.set(id, null);

    for (const r of rows.get("player_username_state") ?? []) this.names.set(String(r.entity_id), String(r.username));
    for (const id of w.names) if (!this.names.has(id)) this.missed.set(`name:${id}`, now);

    this.save();
    this.wantThings(outputs);
    this.onChange();
    if (this.wanted.recipes.size || this.wanted.things.size || this.wanted.buildings.size || this.wanted.tools.size || this.wanted.names.size) {
      this.schedule();
    }
  }
}
