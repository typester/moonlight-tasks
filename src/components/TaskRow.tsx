import { Check, ExternalLink, History, Timer, Users } from "lucide-react";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Contributor, Work } from "@/data/store";
import { helpOf, type Ability, type Task } from "@/data/tasks";
import { clockAt, count, effort, percent, short, timeLeft } from "@/format";
import { iconUrl } from "@/icons";
import { skillColor } from "@/skillColors";
import { cn } from "@/lib/utils";

interface Props {
  task: Task;
  everyone: boolean;
  ability: Ability | null;
  isNew: boolean;
  active: boolean;
  /** With Details on: who works or worked on it and its time left. */
  work?: Work;
}

/** A craft's page on bitjita, which has everyone's part from its start. */
const bitjitaUrl = (craftId: string) => `https://bitjita.com/crafts/${craftId}`;

/** A name marked as the owner column marks an owner: members plain, the others in its colours and words. Filled for
 * those on the task now, outlined for those who were earlier. */
function Person({ person, earlier = false }: { person: Contributor; earlier?: boolean }) {
  const { name, membership, share } = person;
  const className = cn(
    "inline-flex items-center gap-[5px] rounded-full text-[11.5px] font-extrabold",
    earlier ? "border-[1.5px] px-2" : "px-[9px] py-px",
    membership === "member" && (earlier ? "border-border" : "bg-soft text-foreground"),
    membership === "claim" && (earlier ? "border-warn/35 text-warn" : "bg-warn-soft text-warn"),
    membership === "visitor" && (earlier ? "border-bad/35 text-bad" : "bg-bad-soft text-bad"),
  );
  const content = (
    <>
      {name}
      {share ? <span className="font-bold tabular-nums">{share}</span> : null}
    </>
  );
  const notes = [
    earlier ? "Worked on it earlier" : "",
    membership === "visitor" ? "Not a member" : membership === "claim" ? "No storage access" : "",
  ].filter(Boolean);
  if (!notes.length) return <span className={className}>{content}</span>;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={className} />}>{content}</TooltipTrigger>
      <TooltipContent>{notes.join(" · ")}</TooltipContent>
    </Tooltip>
  );
}

function WorkLine({ taskId, work }: { taskId: string; work: Work }) {
  const past = work.earlier.length > 0 || work.untracked !== null;
  return (
    <div className="area-details flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] font-bold text-muted-foreground">
      {work.people.length ? (
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Users className="size-[14px] shrink-0" strokeWidth={2.4} />
          {work.people.map((p) => (
            <Person key={p.id} person={p} />
          ))}
        </span>
      ) : null}
      {work.people.length && work.secondsLeft !== null ? <span className="hidden text-faint sm:inline">·</span> : null}
      {work.secondsLeft !== null && work.doneAt !== null ? (
        <Tooltip>
          <TooltipTrigger render={<span className="flex items-center gap-1.5 tabular-nums" />}>
            <Timer className="size-[14px] shrink-0" strokeWidth={2.4} />
            {timeLeft(work.secondsLeft)} left
          </TooltipTrigger>
          <TooltipContent>Done around {clockAt(work.doneAt, Date.now())} at this pace</TooltipContent>
        </Tooltip>
      ) : null}
      {past && (work.people.length || work.secondsLeft !== null) ? <span className="hidden text-faint sm:inline">·</span> : null}
      {past ? (
        <span className="flex min-w-0 basis-full flex-wrap items-center gap-1.5 sm:basis-auto">
          <History className="size-[14px] shrink-0" strokeWidth={2.4} />
          {work.earlier.map((p) => (
            <Person key={p.id} person={p} earlier />
          ))}
          {work.untracked ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <a
                    href={bitjitaUrl(taskId)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-[5px] whitespace-nowrap tabular-nums underline-offset-2 hover:underline"
                  />
                }
              >
                {work.untracked} not tracked
                <ExternalLink className="size-[11.5px] shrink-0" strokeWidth={2.4} />
              </TooltipTrigger>
              <TooltipContent>Done while this page wasn't watching. See who on bitjita</TooltipContent>
            </Tooltip>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

function ItemIcon({ task }: { task: Task }) {
  const url = iconUrl(task.icon);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <div
      className="area-icon relative grid size-[54px] place-items-center rounded-2xl"
      style={{ background: `color-mix(in srgb, ${skillColor(task.skill)} 22%, var(--card))` }}
    >
      {url && !failed ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn("h-11 w-auto transition-opacity duration-300", shown ? "opacity-100" : "opacity-0")}
          onLoad={() => setShown(true)}
          onError={() => setFailed(true)}
        />
      ) : null}
      {task.itemTier < 0 ? null : (
        <span className="absolute -right-[5px] -bottom-[5px] rounded-full border-[1.5px] border-border bg-card px-1.5 text-[10px] leading-[17px] font-black">
          T{task.itemTier || task.stationTier}
        </span>
      )}
    </div>
  );
}

function Need({ ok, text, you }: { ok: boolean | null; text: string; you?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[26px] items-center gap-1 rounded-full px-[11px] text-xs font-extrabold",
        ok === null && "bg-soft text-muted-foreground",
        ok === true && "bg-ok-soft text-ok",
        ok === false && "bg-bad-soft text-bad",
      )}
    >
      {ok === true ? <Check className="size-3" strokeWidth={3} /> : null}
      {text}
      {ok === false && you ? <span className="font-bold opacity-80">· you {you}</span> : null}
    </span>
  );
}

export function TaskRow({ task, everyone, ability, isNew, active, work }: Props) {
  const help = ability ? helpOf(task, ability) : null;
  const pct = percent(task.progress, task.total);
  const dim = everyone && task.membership !== "member";
  const color = skillColor(task.skill);
  return (
    <div
      className={cn(
        "task-grid task-row rounded-[20px] border-[1.5px] bg-card px-[14px] py-[14px] shadow-[0_3px_0_var(--shade)] sm:px-5 sm:py-3",
        isNew ? "border-sun shadow-[0_3px_0_var(--sun)]" : "border-border",
        dim && "opacity-50",
      )}
    >
      <ItemIcon task={task} />

      <div className="area-what min-w-0">
        <div className="text-[15px] leading-snug font-black sm:truncate">
          <Tooltip>
            <TooltipTrigger
              render={
                <a href={bitjitaUrl(task.id)} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline" />
              }
            >
              {task.item}
              <span className="ml-1.5 font-extrabold whitespace-nowrap text-muted-foreground tabular-nums">
                ×{count(task.count)}
                {/* Not between a phone's width and the full one, where the name and the count need its room. */}
                <ExternalLink
                  className="ml-[7px] inline-block size-[12.5px] align-[-1px] text-faint sm:hidden xl:inline-block"
                  strokeWidth={2.4}
                />
              </span>
            </TooltipTrigger>
            <TooltipContent>Open on bitjita</TooltipContent>
          </Tooltip>
          {isNew ? (
            <span className="ml-2 inline-block rounded-full bg-sun px-2 py-px align-[2px] text-[10.5px] font-black tracking-wide text-sun-ink">
              NEW
            </span>
          ) : null}
        </div>
        <div className="mt-0.5 flex items-center gap-[7px] truncate text-[12.5px] font-bold text-muted-foreground">
          <i className="size-2 shrink-0 rounded-full" style={{ background: color }} />
          {task.station}
        </div>
      </div>

      <div className="area-who min-w-0">
        <span className="block truncate font-extrabold">{task.owner ?? "…"}</span>
        {help?.verdict === "own" ? (
          <span className="mt-[3px] inline-block rounded-full bg-accent px-[9px] py-px text-[11px] font-extrabold text-accent-foreground">
            Yours
          </span>
        ) : dim ? (
          <span
            className={cn(
              "mt-[3px] inline-block rounded-full px-[9px] py-px text-[11px] font-extrabold",
              task.membership === "visitor" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn",
            )}
          >
            {task.membership === "visitor" ? "Not a member" : "No storage access"}
          </span>
        ) : null}
      </div>

      <div className="area-prog">
        <div className="h-2.5 overflow-hidden rounded-full bg-track">
          <div
            className={cn("relative h-full rounded-full", active && "bar-active")}
            style={{ width: `${Math.max(pct, 1.5)}%`, background: color }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-[12.5px] font-bold text-muted-foreground tabular-nums">
          <span className="font-black text-foreground">{pct}%</span>
          <span>
            {effort(task.progress)} / {effort(task.total)}
          </span>
        </div>
      </div>

      <div className="area-needs flex flex-wrap gap-1.5">
        {task.levels.map((l, i) => (
          <Need
            key={`l${l.skillId}`}
            ok={help ? help.levels[i] : null}
            text={`${l.skill} ${l.level}`}
            you={String(ability?.levels.get(l.skillId) ?? 0)}
          />
        ))}
        {task.tools.map((t, i) => (
          <Need
            key={`t${t.toolType}`}
            ok={help ? help.tools[i] : null}
            text={`${t.tool} T${t.tier}`}
            you={ability?.tools.get(t.toolType) ? `T${ability.tools.get(t.toolType)}` : "none"}
          />
        ))}
      </div>

      <div className="area-xp text-right">
        <b className="block text-[17px] font-black tabular-nums sm:text-[19px]">{short(task.xpLeft)}</b>
        <span className="text-[11.5px] font-bold text-faint">XP left</span>
      </div>

      {work ? <WorkLine taskId={task.id} work={work} /> : null}
    </div>
  );
}

export function TaskRowSkeleton() {
  return (
    <div className="task-grid task-row rounded-[20px] border-[1.5px] border-border bg-card px-[14px] py-[14px] sm:px-5 sm:py-3">
      <div className="area-icon size-[54px] animate-pulse rounded-2xl bg-soft" />
      <div className="area-what space-y-2">
        <div className="h-4 w-3/4 animate-pulse rounded-full bg-soft" />
        <div className="h-3 w-1/2 animate-pulse rounded-full bg-soft" />
      </div>
      <div className="area-who h-4 w-2/3 animate-pulse rounded-full bg-soft" />
      <div className="area-prog h-2.5 animate-pulse rounded-full bg-soft" />
      <div className="area-needs h-6 w-3/4 animate-pulse rounded-full bg-soft" />
      <div className="area-xp ml-auto h-5 w-12 animate-pulse rounded-full bg-soft" />
    </div>
  );
}
