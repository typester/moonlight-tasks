// When a new task notifies, and what the notification says. The title alone carries the gist.

import { count, short } from "@/format";
import { helpOf, type Ability, type Task } from "./tasks";

export interface NotifyPrefs {
  on: boolean;
  /** Skill ids picked; none picked means no notification. */
  skills: number[];
  membersOnly: boolean;
  canHelpOnly: boolean;
  /** Least XP left, or null for no limit. */
  minXp: number | null;
  sound: boolean;
}

export const DEFAULT_PREFS: NotifyPrefs = {
  on: false,
  skills: [],
  membersOnly: true,
  canHelpOnly: true,
  minXp: null,
  sound: true,
};

/** "Only what I can help" counts only while a character is found; without one it is not applied. */
export function shouldNotify(task: Task, prefs: NotifyPrefs, who: Ability | null): boolean {
  if (!prefs.on || task.skillId === null || !prefs.skills.includes(task.skillId)) return false;
  if (prefs.membersOnly && task.membership !== "member") return false;
  if (prefs.canHelpOnly && who && helpOf(task, who).verdict !== "yes") return false;
  if (prefs.minXp !== null && task.xpLeft < prefs.minXp) return false;
  return true;
}

export function notificationText(task: Task): { title: string; body: string } {
  return {
    title: `${task.skill} · ${short(task.xpLeft)} XP · ${task.item}`,
    body: `×${count(task.count)} at ${task.station} · ${task.owner ?? "someone"}`,
  };
}
