import type { FeedInfo } from "@/relay/feed";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { NotificationsButton } from "./Notifications";
import type { Skill } from "@/data/descs";

export function Moon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="#ffd34d" d="M15.5 2.5a9.5 9.5 0 1 0 6 16.9A8 8 0 0 1 15.5 2.5z" />
      <circle cx="19" cy="5" r="1.7" fill="#fff" />
    </svg>
  );
}

const LIVE_TEXT: Record<FeedInfo["status"], string> = {
  live: "Live",
  connecting: "Connecting",
  reconnecting: "Reconnecting",
  offline: "Offline",
};

function LiveBadge({ info }: { info: FeedInfo }) {
  const tone = {
    live: "bg-ok-soft text-ok",
    connecting: "bg-soft text-muted-foreground",
    reconnecting: "bg-warn-soft text-warn",
    offline: "bg-bad-soft text-bad",
  }[info.status];
  const dot = {
    live: "bg-ok",
    connecting: "bg-faint",
    reconnecting: "bg-warn",
    offline: "bg-bad",
  }[info.status];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            className={cn("flex h-8 items-center gap-[7px] rounded-full px-3 text-[12.5px] font-extrabold sm:px-[13px]", tone)}
            aria-label={LIVE_TEXT[info.status]}
          />
        }
      >
        <i className={cn("size-2 rounded-full", dot)} />
        <span className={cn(info.status === "live" && "hidden sm:inline")}>{LIVE_TEXT[info.status]}</span>
      </TooltipTrigger>
      <TooltipContent>{info.relay}</TooltipContent>
    </Tooltip>
  );
}

export function Header({ claimName, info, skills }: { claimName: string; info: FeedInfo; skills: Skill[] }) {
  return (
    <header className="sticky top-0 z-10 border-b-[1.5px] border-border bg-background">
      <div className="mx-auto flex h-[60px] max-w-[1180px] items-center justify-between px-4 sm:h-[66px] sm:px-7">
        <div className="flex items-center gap-3">
          <div className="grid size-[38px] place-items-center rounded-[13px] bg-primary">
            <Moon className="size-[21px]" />
          </div>
          <div>
            <div className="text-[17px] leading-tight font-black">Open tasks</div>
            <div className="text-[12.5px] font-bold text-muted-foreground">{claimName}</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <LiveBadge info={info} />
          <NotificationsButton skills={skills} />
        </div>
      </div>
    </header>
  );
}
