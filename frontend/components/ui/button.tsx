"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "press inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium select-none disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-fg hover:brightness-110",
        secondary:
          "bg-panel-raised text-fg ring-1 ring-border-strong ring-inset hover:bg-panel-inset",
        ghost: "text-fg-muted hover:bg-panel-raised hover:text-fg",
      },
      size: {
        sm: "h-7 px-2.5 text-xs pointer-coarse:h-10 pointer-coarse:px-3.5",
        icon: "size-7 pointer-coarse:size-10",
      },
    },
    defaultVariants: { variant: "secondary", size: "sm" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

/** Passes the rest on, `ref` included, so a tooltip can use it as its trigger. */
export function Button({
  className,
  variant,
  size,
  ...props
}: ButtonProps & { ref?: React.Ref<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
