import { Bell } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import type { Skill } from "@/data/descs";
import { useSnapshot } from "@/data/useSnapshot";
import { parseXp, short } from "@/format";
import { chime, enableNotifications, permission, showNotification, type Permission } from "@/notify";
import { updateNotify, useSettings } from "@/settings";
import { skillColor } from "@/skillColors";
import { cn } from "@/lib/utils";

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mt-3 flex items-center justify-between gap-3 text-[13px] font-extrabold">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Panel({ skills, perm, setPerm }: { skills: Skill[]; perm: Permission; setPerm: (p: Permission) => void }) {
  const prefs = useSettings().notify;
  const snap = useSnapshot();
  const found = snap.player.lookup === "found";
  const [minText, setMinText] = useState(prefs.minXp === null ? "" : short(prefs.minXp));

  const turn = async (on: boolean) => {
    if (!on) return updateNotify({ on: false });
    const p = await enableNotifications();
    setPerm(p);
    if (p === "granted") updateNotify({ on: true });
  };

  const toggleSkill = (id: number) => {
    const picked = prefs.skills.includes(id) ? prefs.skills.filter((s) => s !== id) : [...prefs.skills, id];
    updateNotify({ skills: picked });
  };

  const test = async () => {
    const p = await enableNotifications();
    setPerm(p);
    if (p !== "granted") return;
    await showNotification("Open tasks · test", "Notifications are on.", "test");
    if (prefs.sound) chime();
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-black">Notifications</h3>
        <Switch
          checked={prefs.on && perm === "granted"}
          disabled={perm === "unsupported"}
          onCheckedChange={(on) => void turn(on)}
          aria-label="Notifications"
        />
      </div>
      <p className="mt-1.5 text-[12.5px] font-bold text-muted-foreground">
        A notification for each new task that matches these, while the page is open.
      </p>
      {perm === "unsupported" ? (
        <p className="mt-2 text-[12.5px] font-extrabold text-bad">This browser can't show notifications from a page.</p>
      ) : perm === "denied" ? (
        <p className="mt-2 text-[12.5px] font-extrabold text-bad">Notifications are blocked for this site in the browser's settings.</p>
      ) : null}
      <hr className="my-3.5 border-t-[1.5px] border-border" />

      <div className="mb-2 text-xs font-black text-muted-foreground">Professions</div>
      <div className="flex flex-wrap gap-1.5">
        {skills.map((s) => {
          const on = prefs.skills.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggleSkill(s.id)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full border-[1.5px] px-[11px] text-xs font-extrabold transition-colors",
                on ? "border-primary bg-accent text-accent-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <i className="size-[7px] rounded-full" style={{ background: skillColor(s.name) }} />
              {s.name}
            </button>
          );
        })}
      </div>
      {!prefs.skills.length ? (
        <p className="mt-2 text-[12.5px] font-bold text-muted-foreground">Pick the professions to hear about.</p>
      ) : null}

      <Line label="Members only">
        <Switch checked={prefs.membersOnly} onCheckedChange={(v) => updateNotify({ membersOnly: v })} />
      </Line>
      <Line label="Only what I can help">
        <Switch
          checked={prefs.canHelpOnly && found}
          disabled={!found}
          onCheckedChange={(v) => updateNotify({ canHelpOnly: v })}
        />
      </Line>
      <Line label="Only with at least">
        <span className="flex h-8 items-center gap-1.5 rounded-full border-[1.5px] border-border bg-soft px-3">
          <input
            value={minText}
            inputMode="decimal"
            onChange={(e) => setMinText(e.target.value)}
            onBlur={() => {
              const v = parseXp(minText);
              updateNotify({ minXp: v });
              setMinText(v === null ? "" : short(v));
            }}
            className="w-14 bg-transparent text-right font-extrabold tabular-nums outline-none"
            aria-label="Least XP left"
          />
          <span className="text-faint">XP left</span>
        </span>
      </Line>
      <Line label="Sound">
        <Switch checked={prefs.sound} onCheckedChange={(v) => updateNotify({ sound: v })} />
      </Line>
      <button
        type="button"
        onClick={() => void test()}
        disabled={perm === "unsupported"}
        className="mt-4 grid h-[38px] w-full place-items-center rounded-full bg-primary text-[13px] font-black text-primary-foreground disabled:opacity-50"
      >
        Send a test notification
      </button>
    </div>
  );
}

export function NotificationsButton({ skills }: { skills: Skill[] }) {
  const prefs = useSettings().notify;
  const [perm, setPerm] = useState<Permission>(() => permission());
  const on = prefs.on && perm === "granted";
  return (
    <Popover onOpenChange={(open) => open && setPerm(permission())}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label="Notifications"
            className={cn(
              "grid size-9 place-items-center rounded-xl border-[1.5px] transition-colors",
              on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          />
        }
      >
        <Bell className="size-[17px]" strokeWidth={2.2} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[380px] max-w-[calc(100vw-32px)] rounded-[22px] border-[1.5px] border-border bg-card p-[18px] shadow-[0_4px_0_var(--shade)] ring-0"
      >
        <Panel skills={skills} perm={perm} setPerm={setPerm} />
      </PopoverContent>
    </Popover>
  );
}
