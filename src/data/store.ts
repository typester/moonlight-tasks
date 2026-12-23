// Everything live, in one place: the claim's feed, the named character's feeds, the static rows, and what the page
// shows built from them.
//
// The claim's region (idc-14 for Moonlight Harbor) is read live: the claim, its members and buildings, the whole
// region's public crafts (filtered here to the claim's stations: a join filtered on the claim is slow on bitcraftsync
// and streams no change on bitjita), and the progress of each public craft at those stations by its entity id.
// With Details on, the same feed also streams every swing at those crafts (craft_event), which says who is on each
// (workers.ts) and what each did (contributions.ts), in a hidden tab too. relay.bitjita.com refuses event tables; there
// it streams every player's actions in the chunks holding the claim's stations instead, about three times the messages.

import { CLAIM_ID, CLAIM_NAME } from "@/config";
import { levelOf } from "@/levels";
import { chime, showNotification } from "@/notify";
import { Feed, type FeedEvent, type FeedInfo } from "@/relay/feed";
import { query } from "@/relay/oneshot";
import type { Tables } from "@/relay/protocol";
import { regionModuleOfEntity } from "@/relay/relays";
import type { Row } from "@/relay/schema";
import { getSettings } from "@/settings";
import { Contributions, sharesOf } from "./contributions";
import { Descs, GLOBAL_MODULE, GLOBAL_TABLES, type Skill } from "./descs";
import { initialLoadDone, LOAD_GIVE_UP_MS } from "./loading";
import { NewTasks } from "./newTasks";
import { notificationText, shouldNotify } from "./notifyRules";
import { Pace } from "./pace";
import { lookUp, validName } from "./player";
import { buildTasks, membershipOf, type Ability, type ClaimRows, type Member, type Membership, type Station, type Task } from "./tasks";
import { readSwings, Workers } from "./workers";

export const CLAIM_MODULE = regionModuleOfEntity(CLAIM_ID);

const REGION_TABLES = [
  "claim_state",
  "claim_member_state",
  "building_state",
  "public_progressive_action_state",
  "progressive_action_state",
  "craft_event",
  "player_action_state",
  "location_state",
  "experience_state",
  "inventory_state",
];

const ACTIVE_MS = 60_000;
const PENDING_MS = 3 * 60_000;
const TOOLBELT = 1;
const CHUNKS_RETRY_MS = 30_000;
/** Progress moving this long without one craft_event: the relay stopped streaming them. */
const SILENT_MS = 10_000;

export type Lookup = "none" | "looking" | "found" | "missing" | "failed";

export interface PlayerView {
  lookup: Lookup;
  name: string;
  ability: Ability | null;
}

export interface Snapshot {
  claimName: string;
  info: FeedInfo;
  /** The first load is complete (or given up on): the list can show. Never goes back to false. */
  ready: boolean;
  tasks: Task[];
  newIds: Set<string>;
  activeIds: Set<string>;
  player: PlayerView;
  /** Skills to pick for notifications: the professions, and any other skill a task needs. */
  notifySkills: Skill[];
  /** With Details on: who works or worked on a task and its time left, for the tasks with either. */
  work: Map<string, Work>;
}

export interface Contributor {
  id: string;
  /** "…" while it is being read. */
  name: string;
  /** As for an owner. */
  membership: Membership;
  /** Their part of the whole craft; null until a swing of theirs is counted. */
  share: string | null;
}

export interface Work {
  /** On it now, in the order they started. */
  people: Contributor[];
  /** Worked on it while the page watched and not on it now, the largest part first. */
  earlier: Contributor[];
  /** The part done while the page was not watching. */
  untracked: string | null;
  secondsLeft: number | null;
  /** When it should be done at this pace (ms), with secondsLeft. */
  doneAt: number | null;
}

interface PlayerState {
  lookup: Lookup;
  name: string;
  entityId?: string;
  module?: string;
}

const rowsOf = (tables: Tables | undefined, name: string): Row[] => [...(tables?.get(name)?.values() ?? [])];

class Store {
  private listeners = new Set<() => void>();
  private snap: Snapshot;
  private descs: Descs;
  private claimFeed: Feed;
  private playerFeed: Feed | null = null;
  private globalFeed: Feed | null = null;
  private progressIds: string[] = [];
  private wantedProgress: string[] = [];
  private resubTimer: ReturnType<typeof setTimeout> | null = null;
  private rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  private lastProgress = new Map<string, number>();
  private activeAt = new Map<string, number>();
  private newTasks = new NewTasks();
  private pending = new Map<string, number>();
  private player: PlayerState = { lookup: "none", name: "" };
  private loaded = false;
  private firstAnswerAt: number | null = null;
  private playerToken = 0;
  private details = getSettings().details;
  private workers = new Workers();
  private contributions = new Contributions();
  private silentSince: number | null = null;
  private pace = new Pace();
  /** The claim's stations, and the chunks they stand in, once read for them. */
  private stationKey = "";
  private chunks: { key: string; list: string[] } | null = null;
  private chunksReading = false;
  private chunksFailedAt = 0;

  constructor() {
    this.snap = {
      claimName: CLAIM_NAME,
      info: { status: "connecting", relay: "" },
      ready: false,
      tasks: [],
      newIds: new Set(),
      activeIds: new Set(),
      player: { lookup: "none", name: "", ability: null },
      notifySkills: [],
      work: new Map(),
    };
    this.descs = new Descs(() => this.schedule());
    this.claimFeed = new Feed(CLAIM_MODULE, REGION_TABLES, (e) => this.onFeed(e), () => this.schedule());
    this.subscribeClaim();
    // Not through schedule(), nor ahead of a rebuild that is waiting: in a tab hidden for long, Chrome runs the timers
    // set from here once a minute, and one of them would hold back what the feed's messages ask for.
    setInterval(() => {
      if (!this.rebuildTimer) this.rebuild();
    }, 15_000);
    if (typeof document !== "undefined") {
      const leave = () => this.contributions.save(Date.now(), true);
      window.addEventListener("pagehide", leave);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") leave();
      });
    }
  }

  /** Details on or off: the swings are read only while on. */
  setDetails(on: boolean) {
    if (on === this.details) return;
    this.details = on;
    this.workers.clear();
    this.silentSince = null;
    this.subscribeClaim();
    this.schedule();
  }

  /** Reads which chunks the claim's stations stand in, once for each set of stations. */
  private readChunks(stationIds: string[]) {
    if (this.chunksReading || this.chunks?.key === this.stationKey || Date.now() - this.chunksFailedAt < CHUNKS_RETRY_MS) return;
    const key = this.stationKey;
    this.chunksReading = true;
    query(CLAIM_MODULE, REGION_TABLES, stationIds.map((id) => `SELECT * FROM location_state WHERE entity_id = ${id}`)).then(
      (rows) => {
        this.chunksReading = false;
        const list = [...new Set((rows.get("location_state") ?? []).map((r) => String(r.chunk_index)))].filter((c) => /^\d+$/.test(c) && c !== "0").sort();
        this.chunks = { key, list };
        this.subscribeClaim();
        this.schedule();
      },
      () => {
        this.chunksReading = false;
        this.chunksFailedAt = Date.now();
      },
    );
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snap;

  private playerQueries(): string[] {
    const p = this.player.entityId;
    if (!p) return [];
    return [
      `SELECT * FROM experience_state WHERE entity_id = ${p}`,
      `SELECT * FROM inventory_state WHERE owner_entity_id = ${p} AND inventory_index = ${TOOLBELT}`,
    ];
  }

  private subscribeClaim() {
    const queries = [
      `SELECT * FROM claim_state WHERE entity_id = ${CLAIM_ID}`,
      `SELECT * FROM claim_member_state WHERE claim_entity_id = ${CLAIM_ID}`,
      `SELECT * FROM building_state WHERE claim_entity_id = ${CLAIM_ID}`,
      "SELECT * FROM public_progressive_action_state",
      ...this.progressIds.map((id) => `SELECT * FROM progressive_action_state WHERE entity_id = ${id}`),
      ...(this.player.module === CLAIM_MODULE ? this.playerQueries() : []),
    ];
    if (!this.details || !this.progressIds.length) {
      this.claimFeed.setQueries(queries);
      return;
    }
    // A change of stations keeps the chunks read before until their new ones are read.
    this.claimFeed.setQueries(
      [...queries, ...this.progressIds.map((id) => `SELECT * FROM craft_event WHERE target_entity_id = ${id}`)],
      [...queries, ...(this.chunks?.list ?? []).map((c) => `SELECT * FROM player_action_state WHERE chunk_index = ${c}`)],
    );
  }

  private onFeed(e: FeedEvent) {
    if (e.initial && this.firstAnswerAt === null) {
      this.firstAnswerAt = Date.now();
      setTimeout(() => this.schedule(), LOAD_GIVE_UP_MS + 50);
    }
    // Not while Details is off: rows sent before the relay took the subscription without them would bring back players
    // the switch just cleared.
    if (this.details) this.observeWork(e);
    this.schedule();
  }

  private observeWork(e: FeedEvent) {
    const now = Date.now();
    const { swings, elsewhere, unnamed } = readSwings(e.inserts, e.deletes);
    for (const id of elsewhere) this.workers.left(id);
    for (const s of swings) {
      this.workers.swung(s.playerId, s.craftId, now);
      if (s.gained > 0) this.contributions.add(s.craftId, s.playerId, s.gained, now);
    }
    this.contributions.save(now);

    if (e.initial || swings.length) this.silentSince = null;
    else if (unnamed && !this.claimFeed.fellBack) {
      this.silentSince ??= now;
      if (now - this.silentSince > SILENT_MS) this.claimFeed.fallBack();
    }
  }

  private schedule() {
    if (this.rebuildTimer) return;
    this.rebuildTimer = setTimeout(() => {
      this.rebuildTimer = null;
      this.rebuild();
    }, 200);
  }

  /** Asks the claim's feed for the progress of exactly these crafts, a few seconds after the set last changed. */
  private wantProgress(ids: string[]) {
    const sorted = [...ids].sort();
    if (sorted.join() === this.wantedProgress.join()) return;
    this.wantedProgress = sorted;
    if (this.resubTimer) clearTimeout(this.resubTimer);
    this.resubTimer = setTimeout(
      () => {
        this.resubTimer = null;
        this.progressIds = this.wantedProgress;
        this.subscribeClaim();
      },
      this.progressIds.length ? 1500 : 0,
    );
  }

  private rebuild() {
    const now = Date.now();
    const t = this.claimFeed.tables;
    const descs = this.descs;

    const claim = rowsOf(t, "claim_state")[0];
    const members = new Map<string, Member>();
    for (const m of rowsOf(t, "claim_member_state")) {
      members.set(String(m.player_entity_id), { name: String(m.user_name), storage: Boolean(m.inventory_permission) });
    }

    const buildingTypes = new Map<string, number>();
    for (const b of rowsOf(t, "building_state")) buildingTypes.set(String(b.entity_id), Number(b.building_description_id));
    descs.wantBuildings(new Set(buildingTypes.values()));
    const stations = new Map<string, Station>();
    let stationsKnown = buildingTypes.size > 0;
    for (const [id, type] of buildingTypes) {
      const st = descs.buildings.get(type);
      if (st === undefined) stationsKnown = false;
      else if (st) stations.set(id, st);
    }
    if (!stationsKnown && descs.settled && buildingTypes.size > 0) stationsKnown = true;
    if (stationsKnown && stations.size) {
      const stationIds = [...stations.keys()].sort();
      this.stationKey = stationIds.join();
      if (this.claimFeed.fellBack && this.chunks?.key !== this.stationKey) this.readChunks(stationIds);
    }

    const publicCrafts = new Map<string, { buildingId: string; ownerId: string }>();
    for (const p of rowsOf(t, "public_progressive_action_state")) {
      const buildingId = String(p.building_entity_id);
      if (stations.has(buildingId)) publicCrafts.set(String(p.entity_id), { buildingId, ownerId: String(p.owner_entity_id) });
    }
    if (stationsKnown) this.wantProgress([...publicCrafts.keys()]);

    const progress = new Map<string, { recipeId: number; progress: number; craftCount: number; ownerId: string }>();
    const recipes = new Set<number>();
    const owners = new Set<string>();
    for (const r of rowsOf(t, "progressive_action_state")) {
      const id = String(r.entity_id);
      if (!publicCrafts.has(id)) continue;
      const value = Number(r.progress);
      const before = this.lastProgress.get(id);
      if (before !== undefined && before !== value) this.activeAt.set(id, now);
      this.lastProgress.set(id, value);
      this.pace.note(id, value, now);
      progress.set(id, { recipeId: Number(r.recipe_id), progress: value, craftCount: Number(r.craft_count), ownerId: String(r.owner_entity_id) });
      recipes.add(Number(r.recipe_id));
      const owner = String(r.owner_entity_id);
      if (!members.has(owner)) owners.add(owner);
    }
    descs.wantRecipes(recipes);
    descs.wantNames(owners);

    const fresh = stationsKnown && this.claimFeed.info.status === "live" ? this.newTasks.observe(publicCrafts.keys(), now) : [];
    for (const id of fresh) this.pending.set(id, now);

    if (!this.loaded) {
      this.loaded = initialLoadDone({
        firstAnswerAt: this.firstAnswerAt,
        stationsKnown,
        publicIds: publicCrafts.keys(),
        progress,
        descsSettled: descs.settled,
        now,
      });
    }

    const rows: ClaimRows = { members, stations, publicCrafts, progress };
    const tasks = buildTasks(rows, descs);
    const ability = this.ability();
    this.notifyPending(tasks, ability, now);

    const seenSkills = new Map<number, Skill>();
    for (const s of descs.skills.values()) if (s.profession) seenSkills.set(s.id, s);
    for (const task of tasks) {
      const s = task.skillId === null ? undefined : descs.skills.get(task.skillId);
      if (s) seenSkills.set(s.id, s);
    }

    if (stationsKnown) {
      this.pace.keep(new Set(publicCrafts.keys()));
      this.contributions.keep(publicCrafts.keys(), now);
    }
    const work = this.details ? this.workOf(tasks, members, now) : new Map<string, Work>();

    this.snap = {
      claimName: claim ? String(claim.name) : CLAIM_NAME,
      info: this.claimFeed.info,
      ready: this.loaded,
      tasks,
      newIds: new Set(tasks.filter((x) => this.newTasks.isNew(x.id, now)).map((x) => x.id)),
      activeIds: new Set(tasks.filter((x) => now - (this.activeAt.get(x.id) ?? 0) < ACTIVE_MS).map((x) => x.id)),
      player: { lookup: this.player.lookup, name: this.player.name, ability },
      notifySkills: [...seenSkills.values()].sort((a, b) => a.name.localeCompare(b.name)),
      work,
    };
    this.listeners.forEach((l) => l());
  }

  /** Who is or was on each task, and its time left at the pace of the last two minutes, while its bar pulses. */
  private workOf(tasks: Task[], members: Map<string, Member>, now: number): Map<string, Work> {
    const byCraft = this.workers.byCraft(now);
    const unnamed: string[] = [];
    const out = new Map<string, Work>();
    const contributor = (id: string, share: string | null): Contributor => {
      const name = members.get(id)?.name ?? this.descs.names.get(id);
      if (name === undefined) unnamed.push(id);
      return { id, name: name ?? "…", membership: membershipOf(id, members), share };
    };
    for (const task of tasks) {
      const working = byCraft.get(task.id) ?? [];
      const shares = sharesOf(this.contributions.of(task.id), task.progress, task.total);
      const people = working.map((id) => contributor(id, shares?.byPlayer.get(id) ?? null));
      const earlier = [...(shares?.byPlayer ?? [])].filter(([id]) => !working.includes(id)).map(([id, share]) => contributor(id, share));
      const active = now - (this.activeAt.get(task.id) ?? 0) < ACTIVE_MS;
      const secondsLeft = active ? this.pace.secondsLeft(task.id, task.total - task.progress, now) : null;
      if (people.length || shares || secondsLeft !== null) {
        const doneAt = secondsLeft === null ? null : now + secondsLeft * 1000;
        out.set(task.id, { people, earlier, untracked: shares?.untracked ?? null, secondsLeft, doneAt });
      }
    }
    if (unnamed.length) this.descs.wantNames(unnamed);
    return out;
  }

  private notifyPending(tasks: Task[], ability: Ability | null, now: number) {
    if (!this.pending.size) return;
    const byId = new Map(tasks.map((x) => [x.id, x]));
    const prefs = getSettings().notify;
    let sound = false;
    for (const [id, since] of this.pending) {
      const task = byId.get(id);
      if (task && task.owner !== null && task.item !== "…") {
        this.pending.delete(id);
        if (shouldNotify(task, prefs, ability)) {
          const { title, body } = notificationText(task);
          void showNotification(title, body, task.id);
          sound = sound || prefs.sound;
        }
      } else if (now - since > PENDING_MS) {
        this.pending.delete(id);
      }
    }
    if (sound) chime();
  }

  private ability(): Ability | null {
    const p = this.player.entityId;
    if (!p || this.player.lookup !== "found" || !this.player.module) return null;
    const tables = this.player.module === CLAIM_MODULE ? this.claimFeed.tables : this.playerFeed?.tables;
    const exp = rowsOf(tables, "experience_state").find((r) => String(r.entity_id) === p);
    if (!exp) return null;
    const levels = new Map<number, number>();
    for (const s of (exp.experience_stacks as { skill_id: number; quantity: number }[]) ?? []) {
      levels.set(Number(s.skill_id), levelOf(Number(s.quantity)));
    }
    const items: number[] = [];
    for (const inv of rowsOf(tables, "inventory_state")) {
      if (String(inv.owner_entity_id) !== p || Number(inv.inventory_index) !== TOOLBELT) continue;
      for (const pocket of (inv.pockets as { contents: { item_id: number } | null }[]) ?? []) {
        if (pocket?.contents) items.push(Number(pocket.contents.item_id));
      }
    }
    this.descs.wantTools(items);
    const tools = new Map<number, number>();
    for (const item of items) {
      const tool = this.descs.tools.get(item);
      if (tool) tools.set(tool.toolType, Math.max(tools.get(tool.toolType) ?? 0, tool.tier));
    }
    return { entityId: p, levels, tools };
  }

  /** Looks a character up by name and follows their skills and toolbelt; an empty name stops. */
  setPlayerName(raw: string) {
    const name = raw.trim();
    if (name.toLowerCase() === this.player.name.toLowerCase() && this.player.lookup !== "failed") return;
    const token = ++this.playerToken;
    this.stopPlayer();
    if (!name) {
      this.player = { lookup: "none", name: "" };
    } else if (!validName(name)) {
      this.player = { lookup: "missing", name };
    } else {
      this.player = { lookup: "looking", name };
      lookUp(name).then(
        (found) => {
          if (token !== this.playerToken) return;
          if (!found) {
            this.player = { lookup: "missing", name };
          } else {
            this.player = { lookup: "found", name: found.name, entityId: found.entityId };
            this.globalFeed = new Feed(GLOBAL_MODULE, GLOBAL_TABLES, (e) => this.onRegion(e, token), () => undefined);
            this.globalFeed.setQueries([`SELECT * FROM user_region_state WHERE identity = ${found.identity}`]);
          }
          this.schedule();
        },
        () => {
          if (token !== this.playerToken) return;
          this.player = { lookup: "failed", name };
          this.schedule();
        },
      );
    }
    this.schedule();
  }

  private onRegion(e: FeedEvent, token: number) {
    if (token !== this.playerToken) return;
    const row = rowsOf(e.tables, "user_region_state")[0];
    if (!row) return;
    const module = `idc-${row.region_id}`;
    if (module === this.player.module) return;
    this.player = { ...this.player, module };
    this.playerFeed?.close();
    this.playerFeed = null;
    if (module !== CLAIM_MODULE) {
      this.playerFeed = new Feed(module, REGION_TABLES, () => this.schedule(), () => undefined);
      this.playerFeed.setQueries(this.playerQueries());
    }
    this.subscribeClaim();
    this.schedule();
  }

  private stopPlayer() {
    this.globalFeed?.close();
    this.playerFeed?.close();
    this.globalFeed = null;
    this.playerFeed = null;
    const wasHere = this.player.module === CLAIM_MODULE;
    this.player = { lookup: "none", name: "" };
    if (wasHere) this.subscribeClaim();
  }
}

let store: Store | null = null;

export function getStore(): Store {
  store ??= new Store();
  return store;
}
