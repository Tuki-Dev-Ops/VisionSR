"use client";

import { cn } from "@/lib/utils";

/** A labelled on/off row. The whole row is the control, so the label is part of the target. */
export function Switch({
  label,
  title,
  checked,
  onToggle,
}: {
  label: string;
  title?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={onToggle}
      className="flex h-6 w-full items-center justify-between gap-2 rounded-sm text-left text-xs text-fg-muted transition-colors hover:text-fg aria-checked:text-fg pointer-coarse:h-10 pointer-coarse:text-sm"
    >
      <span className="truncate">{label}</span>
      <span
        aria-hidden
        className={cn(
          "relative h-3.5 w-6 shrink-0 rounded-full transition-colors duration-150",
          checked ? "bg-accent" : "bg-panel-inset ring-1 ring-fg-subtle ring-inset",
        )}
      >
        <span
          className={cn(
            "absolute top-[3px] left-[3px] size-2 rounded-full transition-[translate] duration-150 motion-reduce:transition-none",
            checked ? "translate-x-2.5 bg-accent-fg" : "bg-fg-subtle",
          )}
        />
      </span>
    </button>
  );
}
