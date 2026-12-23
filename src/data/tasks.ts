// The open tasks, from the claim's rows and the game's static rows: pure functions, so they are tested without a relay.

import { thingKey, type Recipe, type Skill, type Thing } from "./descs";

/** A full member has the claim's storage (inventory) permission; the claim's own word for them is Citizen. */
export type Membership = "member" | "claim" | "visitor";

export interface Member {
  name: string;
  storage: boolean;
}

export interface Station {
  name: string;
  tier: number;
}

export interface PublicCraft {
  buildingId: string;
  ownerId: string;
}

export interface Progress {
  recipeId: number;
  progress: number;
  craftCount: number;
  ownerId: string;
}

export interface ClaimRows {
  members: Map<string, Member>;
  /** The claim's buildings with crafting slots, by entity id. */
  stations: Map<string, Station>;
  /** Public crafts at those stations, by craft entity id. */
  publicCrafts: Map<string, PublicCraft>;
  progress: Map<string, Progress>;
}

export interface DescView {
  recipes: Map<number, Recipe>;
  things: Map<string, Thing>;
  skills: Map<number, Skill>;
  toolTypes: Map<number, string>;
  names: Map<string, string>;
}

export interface Need {
  skillId: number;
  skill: string;
  level: number;
}

export interface ToolNeed {
  toolType: number;
  tool: string;
  tier: number;
}

export interface Task {
  id: string;
  buildingId: string;
  station: string;
  stationTier: number;
  ownerId: string;
  owner: string | null;
  membership: Membership;
  skillId: number | null;
  skill: string;
  levels: Need[];
  tools: ToolNeed[];
  item: string;
  /** -1 for an item without a tier, 0 until the item is read. */
  itemTier: number;
  icon: string;
  count: number;
  progress: number;
  total: number;
  xpLeft: number;
}

export function membershipOf(ownerId: string, members: Map<string, Member>): Membership {
  const m = members.get(ownerId);
  if (!m) return "visitor";
  return m.storage ? "member" : "claim";
}

/**
 * The claim's open tasks: public crafts at its stations whose recipe is known and that are not finished. A finished
 * craft stays public until its owner collects it; those are left out.
 */
export function buildTasks(rows: ClaimRows, d: DescView): Task[] {
  const tasks: Task[] = [];
  for (const [id, pub] of rows.publicCrafts) {
    const station = rows.stations.get(pub.buildingId);
    const p = rows.progress.get(id);
    if (!station || !p) continue;
    const recipe = d.recipes.get(p.recipeId);
    if (!recipe) continue;
    const total = recipe.actions * p.craftCount;
    if (total <= 0 || p.progress >= total) continue;
    const thing = recipe.out ? d.things.get(thingKey(recipe.out.kind, recipe.out.id)) : undefined;
    const skillName = (sid: number | null) => (sid === null ? "?" : (d.skills.get(sid)?.name ?? "?"));
    const ownerId = p.ownerId || pub.ownerId;
    tasks.push({
      id,
      buildingId: pub.buildingId,
      station: station.name,
      stationTier: station.tier,
      ownerId,
      owner: rows.members.get(ownerId)?.name ?? d.names.get(ownerId) ?? null,
      membership: membershipOf(ownerId, rows.members),
      skillId: recipe.skillId,
      skill: skillName(recipe.skillId),
      levels: recipe.levels.map((l) => ({ skillId: l.skillId, skill: skillName(l.skillId), level: l.level })),
      tools: recipe.tools.map((t) => ({ toolType: t.toolType, tool: d.toolTypes.get(t.toolType) ?? "Tool", tier: t.tier })),
      item: thing?.name ?? "…",
      itemTier: thing?.tier ?? 0,
      icon: thing?.icon ?? "",
      count: (recipe.out?.qty ?? 1) * p.craftCount,
      progress: p.progress,
      total,
      xpLeft: Math.round(recipe.xpPerProgress * (total - p.progress)),
    });
  }
  return tasks;
}

/** What a named character can swing: their level in each skill, and the best tier of each tool type on their belt. */
export interface Ability {
  entityId: string;
  levels: Map<number, number>;
  tools: Map<number, number>;
}

export interface Help {
  /** "own" for the character's own craft, which is theirs to work, not help. */
  verdict: "yes" | "no" | "own";
  levels: boolean[];
  tools: boolean[];
}

export function helpOf(task: Task, who: Ability): Help {
  const levels = task.levels.map((l) => (who.levels.get(l.skillId) ?? 0) >= l.level);
  const tools = task.tools.map((t) => (who.tools.get(t.toolType) ?? 0) >= t.tier);
  if (task.ownerId === who.entityId) return { verdict: "own", levels, tools };
  return { verdict: levels.every(Boolean) && tools.every(Boolean) ? "yes" : "no", levels, tools };
}

export type View = "members" | "everyone";
export type Sort = "xp" | "done" | "new";

export interface Filter {
  view: View;
  canHelpOnly: boolean;
  skillId: number | null;
}

/** The tasks the list shows before the profession chip: by view, and by what the character can help with. */
export function scoped(tasks: Task[], f: Omit<Filter, "skillId">, who: Ability | null): Task[] {
  return tasks.filter((t) => {
    if (f.view === "members" && t.membership !== "member") return false;
    if (f.canHelpOnly && who && helpOf(t, who).verdict !== "yes") return false;
    return true;
  });
}

export function bySkill(tasks: Task[], skillId: number | null): Task[] {
  return skillId === null ? tasks : tasks.filter((t) => t.skillId === skillId);
}

/** The professions in a list with their counts, the most first. */
export function skillCounts(tasks: Task[]): { skillId: number; skill: string; count: number }[] {
  const counts = new Map<number, { skillId: number; skill: string; count: number }>();
  for (const t of tasks) {
    if (t.skillId === null) continue;
    const c = counts.get(t.skillId) ?? { skillId: t.skillId, skill: t.skill, count: 0 };
    c.count += 1;
    counts.set(t.skillId, c);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.skill.localeCompare(b.skill));
}

const idOrder = (a: string, b: string) => {
  const x = BigInt(a);
  const y = BigInt(b);
  return x === y ? 0 : x > y ? -1 : 1;
};

export function sortTasks(tasks: Task[], sort: Sort): Task[] {
  const out = [...tasks];
  if (sort === "xp") out.sort((a, b) => b.xpLeft - a.xpLeft || idOrder(a.id, b.id));
  else if (sort === "done") out.sort((a, b) => b.progress / b.total - a.progress / a.total || a.xpLeft - b.xpLeft);
  else out.sort((a, b) => idOrder(a.id, b.id));
  return out;
}
