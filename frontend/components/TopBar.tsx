"use client";

import { Moon, Sun } from "lucide-react";
import { Services } from "@/components/driving/Services";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useHealth } from "@/hooks/useBackend";
import type { Theme } from "@/hooks/useTheme";
import { useDrivingStore } from "@/store/drivingStore";

function BackendStatus() {
  const { data, isPending, refetch, isFetching } = useHealth();

  if (data) {
    return (
      <Tooltip label={`Version ${data.version}, running on ${data.device}`} side="bottom">
        <button type="button" className="flex h-7 items-center gap-1.5 rounded-sm text-xs text-fg-muted pointer-coarse:h-10">
          <span className="size-1.5 rounded-full bg-success" />
          Backend connected
        </button>
      </Tooltip>
    );
  }
  if (isPending) return <span className="text-xs text-fg-muted">Connecting to the backend</span>;
  return (
    <Button variant="ghost" className="text-danger" onClick={() => void refetch()}>
      <span className="size-1.5 rounded-full bg-danger" />
      {isFetching ? "Reconnecting" : "Backend offline, retry"}
    </Button>
  );
}

function FrameRate() {
  const fps = useDrivingStore((s) => Math.round(s.fps));
  if (fps === 0) return null;
  return <span className="tabular hidden text-xs text-fg-muted sm:inline">{fps} fps</span>;
}

export function TopBar({ theme, onToggleTheme }: { theme: Theme; onToggleTheme: () => void }) {
  return (
    <header className="sticky top-0 z-30 flex h-11 shrink-0 items-center gap-4 border-b border-border bg-panel pr-2 pl-4 pointer-coarse:h-13">
      <h1 className="text-[15px] font-semibold tracking-tight">VisionSR</h1>
      <BackendStatus />
      <FrameRate />
      <div className="ml-auto flex items-center gap-1">
        <Services />
        <Tooltip label={theme === "dark" ? "Switch to day" : "Switch to night"} side="bottom">
          <Button variant="ghost" size="icon" onClick={onToggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </Tooltip>
      </div>
    </header>
  );
}
