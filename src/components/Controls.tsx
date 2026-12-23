import { Check, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getStore, type PlayerView } from "@/data/store";
import type { Sort, View } from "@/data/tasks";
import { updateSettings, useSettings } from "@/settings";
import { cn } from "@/lib/utils";

const SORTS: { value: Sort; label: string }[] = [
  { value: "xp", label: "Most XP left" },
  { value: "done", label: "Nearly done" },
  { value: "new", label: "Newest" },
];

type Counts = { members: number; everyone: number } | null;

function Segment({ value, counts }: { value: View; counts: Counts }) {
  const button = (view: View, label: string, n: number | undefined) => (
    <button
      type="button"
      aria-pressed={value === view}
      onClick={() => updateSettings({ view })}
      className={cn(
        "flex h-[30px] flex-1 items-center justify-center gap-[7px] rounded-full px-[15px] text-[13px] font-extrabold transition-colors sm:flex-none",
        value === view ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
      {n === undefined ? (
        <span className="h-3 w-5 animate-pulse rounded-full bg-current opacity-20" />
      ) : (
        <span className={cn("text-xs tabular-nums", value === view ? "opacity-80" : "text-faint")}>{n}</span>
      )}
    </button>
  );
  return (
    <div className="flex w-full rounded-full border-[1.5px] border-border bg-soft p-1 sm:inline-flex sm:w-auto">
      <Tooltip>
        <TooltipTrigger render={<span className="flex flex-1 sm:flex-none" />}>
          {button("members", "Members", counts?.members)}
        </TooltipTrigger>
        <TooltipContent>Claim members with storage access</TooltipContent>
      </Tooltip>
      {button("everyone", "Everyone", counts?.everyone)}
    </div>
  );
}

function NameField({ player }: { player: PlayerView }) {
  const saved = useSettings().name;
  const [text, setText] = useState(saved);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    getStore().setPlayerName(saved);
    // Only the saved name at start; later changes go through onChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = (value: string) => {
    setText(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      updateSettings({ name: value.trim() });
      getStore().setPlayerName(value);
    }, 600);
  };

  const status =
    !text.trim() || player.lookup === "none" ? null : player.lookup === "looking" ? (
      <span className="shrink-0 text-[12.5px] font-bold text-faint">Looking up…</span>
    ) : player.lookup === "found" ? (
      <span className="flex shrink-0 items-center gap-1 text-[12.5px] font-extrabold text-ok">
        <Check className="size-[13px]" strokeWidth={3} />
        Found
      </span>
    ) : player.lookup === "missing" ? (
      <span className="min-w-0 truncate text-[12.5px] font-extrabold text-bad">No player named {text.trim()}</span>
    ) : (
      <span className="shrink-0 text-[12.5px] font-extrabold text-bad">Lookup failed</span>
    );

  return (
    <label
      className={cn(
        "flex h-10 w-full items-center gap-[9px] rounded-full border-[1.5px] bg-card px-[15px] sm:w-[300px]",
        player.lookup === "found" ? "border-primary" : "border-border",
      )}
    >
      <User className="size-[15px] shrink-0 text-faint" strokeWidth={2.2} />
      <input
        value={text}
        onChange={(e) => change(e.target.value)}
        placeholder="Your character's name"
        spellCheck={false}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent font-extrabold text-foreground outline-none placeholder:font-bold placeholder:text-faint"
      />
      {status}
    </label>
  );
}

export function Controls({ player, counts }: { player: PlayerView; counts: Counts }) {
  const s = useSettings();
  const found = player.lookup === "found";
  return (
    <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
      <Segment value={s.view} counts={counts} />
      <NameField player={player} />
      <label className={cn("flex items-center gap-[9px] text-[13px] font-extrabold", found ? "text-foreground" : "text-muted-foreground opacity-50")}>
        <Switch
          checked={s.canHelpOnly && found}
          disabled={!found}
          onCheckedChange={(v) => updateSettings({ canHelpOnly: v })}
        />
        Only what I can help
      </label>
      <Tooltip>
        <TooltipTrigger render={<span className="flex" />}>
          <label className="flex items-center gap-[9px] text-[13px] font-extrabold text-foreground">
            <Switch
              checked={s.details}
              onCheckedChange={(v) => {
                updateSettings({ details: v });
                getStore().setDetails(v);
              }}
            />
            Details
          </label>
        </TooltipTrigger>
        <TooltipContent>
          Who is working on each task, how much each person did while this page was open, and when it should be done at
          their pace
        </TooltipContent>
      </Tooltip>
      <div className="ml-auto flex items-center gap-2 text-[13px] font-bold text-muted-foreground">
        <span className="hidden sm:inline">Sort</span>
        <Select
          value={s.sort}
          items={SORTS}
          onValueChange={(v) => updateSettings({ sort: v as Sort })}
        >
          <SelectTrigger className="h-10 rounded-full border-[1.5px] border-border bg-card px-[15px] font-extrabold text-foreground data-[size=default]:h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-2xl border-[1.5px] border-border bg-card shadow-[0_4px_0_var(--shade)] ring-0">
            {SORTS.map((o) => (
              <SelectItem key={o.value} value={o.value} className="rounded-xl font-bold">
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
