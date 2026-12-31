"use client";

import { Check, FlaskConical, KeyRound, Plug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useServices } from "@/hooks/useDriving";
import type { LiveService } from "@/lib/driving/api";
import { cn } from "@/lib/utils";

const STATUS = {
  connected: { label: "Connected", icon: Check, className: "text-success" },
  sample: { label: "Sample key", icon: FlaskConical, className: "text-warn" },
  needs_key: { label: "Needs key", icon: KeyRound, className: "text-fg-muted" },
} as const satisfies Record<LiveService["status"], unknown>;

/** The outside data and AI services, and which of them still need a key. */
export function Services() {
  const { data: services, error } = useServices();

  return (
    <>
      <Button variant="ghost" popoverTarget="services">
        <Plug />
        Services
      </Button>
      <div
        id="services"
        popover="auto"
        role="dialog"
        aria-label="Services"
        className="sheet fixed inset-auto top-12 right-2 pointer-coarse:top-14 m-0 max-h-[calc(100dvh-4rem)] w-[min(26rem,calc(100vw-1rem))] overflow-y-auto rounded-lg border border-border-strong bg-panel-raised px-4 text-fg shadow-xl"
      >
        {!services && (
          <p className="py-4 text-xs text-fg-muted">
            {error ? `The list could not be loaded. ${error.message}` : "Loading the services"}
          </p>
        )}
        <ul className="divide-y divide-border">
          {services?.map(({ id, name, purpose, env, signup_url, quota, status }) => {
            const { label, icon: Icon, className } = STATUS[status];
            return (
              <li key={id} className="py-3 text-xs">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-[13px] font-medium">{name}</h3>
                  <span className={cn("flex shrink-0 items-center gap-1", className)}>
                    <Icon className="size-3.5 self-center" />
                    {label}
                  </span>
                </div>
                <p className="mt-0.5 text-fg-muted">
                  {purpose}
                  {quota && `. ${quota}`}
                </p>
                {status !== "connected" && env && (
                  <p className="mt-1.5 text-fg-muted">
                    Set <code className="text-fg">{env}</code> in .env
                    {signup_url && (
                      <>
                        {", "}
                        <a href={signup_url} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2">
                          get a key
                        </a>
                      </>
                    )}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
