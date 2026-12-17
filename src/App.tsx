import { TooltipProvider } from "@/components/ui/tooltip";
import { Controls } from "@/components/Controls";
import { Header } from "@/components/Header";
import { TaskRow, TaskRowSkeleton } from "@/components/TaskRow";
import { useSnapshot } from "@/data/useSnapshot";
import { bySkill, scoped, skillCounts, sortTasks } from "@/data/tasks";
import { short } from "@/format";
import { useIconsLoaded } from "@/icons";
import { updateSettings, useSettings } from "@/settings";
import { skillColor } from "@/skillColors";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex h-8 flex-none items-center gap-[7px] rounded-full border-[1.5px] px-[13px] text-[13px] font-extrabold transition-colors",
        on ? "border-primary bg-accent text-accent-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Stat({ value, label, className }: { value: string; label: string; className: string }) {
  return (
    <div className={cn("min-w-[120px] rounded-2xl px-4 py-[11px]", className)}>
      <b className="block text-[22px] leading-tight font-black tabular-nums">{value}</b>
      <span className="text-xs font-bold text-muted-foreground">{label}</span>
    </div>
  );
}

export function App() {
  const snap = useSnapshot();
  const s = useSettings();
  useIconsLoaded();

  const ability = snap.player.lookup === "found" ? snap.player.ability : null;
  const canHelpOnly = s.canHelpOnly && snap.player.lookup === "found";
  const inScope = scoped(snap.tasks, { view: s.view, canHelpOnly }, ability);
  const chips = skillCounts(inScope);
  if (s.skillId !== null && !chips.some((c) => c.skillId === s.skillId)) {
    const t = snap.tasks.find((x) => x.skillId === s.skillId);
    chips.push({ skillId: s.skillId, skill: t?.skill ?? "…", count: 0 });
  }
  const list = sortTasks(bySkill(inScope, s.skillId), s.sort);
  const totalXp = list.reduce((sum, t) => sum + t.xpLeft, 0);
  const professions = new Set(list.map((t) => t.skillId)).size;
  const counts = {
    members: snap.tasks.filter((t) => t.membership === "member").length,
    everyone: snap.tasks.length,
  };

  const heading = canHelpOnly ? (
    <>
      Tasks you can <em className="text-primary not-italic">help with</em>
    </>
  ) : s.view === "members" ? (
    <>
      Help our <em className="text-primary not-italic">members</em>
    </>
  ) : (
    <>
      Every <em className="text-primary not-italic">open task</em>
    </>
  );

  return (
    <TooltipProvider>
      <Header claimName={snap.claimName} info={snap.info} skills={snap.notifySkills} />
      <main className="mx-auto max-w-[1180px] px-4 sm:px-7">
        <section className="flex items-center justify-between gap-6 pt-5 pb-3.5 sm:pt-7 sm:pb-5">
          <h1 className="text-[25px] leading-tight font-black tracking-[-0.015em] sm:text-[31px]">{heading}</h1>
          <div className="hidden gap-2.5 sm:flex">
            <Stat value={String(list.length)} label="open tasks" className="bg-accent" />
            <Stat value={short(totalXp)} label="XP left in them" className="bg-ok-soft" />
            <Stat value={String(professions)} label="professions" className="bg-peach" />
          </div>
        </section>

        <Controls player={snap.player} counts={counts} />

        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pt-3.5 pb-1 sm:mx-0 sm:px-0">
          <Chip on={s.skillId === null} onClick={() => updateSettings({ skillId: null })}>
            All <span className="text-xs tabular-nums opacity-80">{inScope.length}</span>
          </Chip>
          {chips.map((c) => (
            <Chip key={c.skillId} on={s.skillId === c.skillId} onClick={() => updateSettings({ skillId: s.skillId === c.skillId ? null : c.skillId })}>
              <i className="size-2 rounded-full" style={{ background: skillColor(c.skill) }} />
              {c.skill} <span className="text-xs tabular-nums opacity-80">{c.count}</span>
            </Chip>
          ))}
        </div>

        <div className="task-grid hidden px-5 pt-[18px] pb-2 text-[11.5px] font-black tracking-[0.06em] text-faint uppercase sm:grid">
          <span />
          <span>Task</span>
          <span>Owner</span>
          <span>Progress</span>
          <span>Needs</span>
          <span className="text-right">XP left</span>
        </div>

        <div className="flex flex-col gap-3 pt-3 pb-7 sm:gap-2.5 sm:pt-0">
          {!snap.ready ? (
            Array.from({ length: 6 }, (_, i) => <TaskRowSkeleton key={i} />)
          ) : list.length ? (
            list.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                everyone={s.view === "everyone"}
                ability={ability}
                isNew={snap.newIds.has(t.id)}
                active={snap.activeIds.has(t.id)}
              />
            ))
          ) : (
            <div className="rounded-[20px] border-[1.5px] border-dashed border-border px-5 py-10 text-center font-extrabold text-muted-foreground">
              {canHelpOnly ? "Nothing you can help with right now." : "No open tasks right now."}
            </div>
          )}
        </div>

        <footer className="flex flex-col gap-1 border-t-[1.5px] border-border pt-[18px] pb-7 text-xs font-bold text-faint sm:flex-row sm:justify-between sm:gap-5">
          <span>Live from the community relays (bitcraftsync, bitjita). Item icons from BitCraft by Clockwork Labs.</span>
          <span>Not affiliated with Clockwork Labs.</span>
        </footer>
      </main>
    </TooltipProvider>
  );
}
