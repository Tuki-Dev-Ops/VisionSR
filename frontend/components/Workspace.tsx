"use client";

import { AerialView, Sensors } from "@/components/driving/Sensors";
import { Conditions } from "@/components/driving/Conditions";
import { Console } from "@/components/driving/Console";
import { MainView } from "@/components/driving/MainView";
import { Status } from "@/components/driving/Status";
import { TopBar } from "@/components/TopBar";
import { useTheme } from "@/hooks/useTheme";

export function Workspace() {
  const { theme, toggle } = useTheme();

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <TopBar theme={theme} onToggleTheme={toggle} />
      <main className="flex min-h-0 flex-1 flex-col divide-border max-lg:divide-y lg:grid lg:grid-cols-[3fr_2fr] lg:divide-x">
        <div className="flex min-h-0 min-w-0 flex-col divide-y divide-border">
          <MainView theme={theme} />
          <AerialView />
        </div>
        <div className="flex min-h-0 min-w-0 flex-col divide-y divide-border bg-panel lg:overflow-y-auto">
          <Sensors />
          <Status />
          <Conditions />
          <Console />
        </div>
      </main>
    </div>
  );
}
