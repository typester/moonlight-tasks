// What the visitor chose, kept in this browser only.

import { useSyncExternalStore } from "react";
import { DEFAULT_PREFS, type NotifyPrefs } from "./data/notifyRules";
import type { Sort, View } from "./data/tasks";
import type { Theme } from "./theme";

export interface Settings {
  view: View;
  name: string;
  canHelpOnly: boolean;
  skillId: number | null;
  sort: Sort;
  notify: NotifyPrefs;
  // null follows the system's colours.
  theme: Theme | null;
  // Who is working on each task, what each did and its time left; the swings are read, and counted, only while on.
  details: boolean;
}

// index.html reads `theme` from this key too, before the first paint.
const KEY = "settings:v1";
const DEFAULTS: Settings = {
  view: "members",
  name: "",
  canHelpOnly: false,
  skillId: null,
  sort: "xp",
  notify: DEFAULT_PREFS,
  theme: null,
  details: false,
};

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved ? { ...DEFAULTS, ...saved, notify: { ...DEFAULT_PREFS, ...(saved.notify ?? {}) } } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

let current = load();
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Not kept: the choice lasts until the page closes.
  }
  listeners.forEach((l) => l());
}

export function updateNotify(patch: Partial<NotifyPrefs>) {
  updateSettings({ notify: { ...current.notify, ...patch } });
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
