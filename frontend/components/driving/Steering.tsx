"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useDrivingStore } from "@/store/drivingStore";

/** How far the drawn wheel turns at full steer. */
const LOCK_DEG = 130;
/** Full steer per second while a key is held. */
const KEY_RATE = 1.8;
/** How fast it returns to centre on release, per second. */
const RETURN_RATE = 9;

type Input = "left" | "right" | "go" | "brake";

/** By physical key, so it also works while a Korean keyboard layout is active. */
const KEYS: Record<string, Input> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  KeyW: "go",
  KeyS: "brake",
};

const clamp = (value: number) => Math.min(Math.max(value, -1), 1);

/** Typing, or on another control that has its own use for the arrow keys. */
function usesKeys(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || target.closest("[data-wheel]")) return false;
  return !!target.closest(
    "input, textarea, select, [contenteditable], [role=slider], [role=radiogroup]",
  );
}

/** Turns held keys, pedals and dragging into `steer` and `pedal` in the store. */
function useSteering() {
  const held = React.useRef(new Set<Input>());
  const dragging = React.useRef(false);
  const request = React.useRef(0);

  /** Runs only while the wheel has somewhere to go. */
  const run = React.useCallback(() => {
    if (request.current) return;
    let previous = performance.now();
    const step = (now: number) => {
      const elapsed = Math.min((now - previous) / 1000, 0.1);
      previous = now;
      const { steer } = useDrivingStore.getState();
      const way = Number(held.current.has("left")) - Number(held.current.has("right"));
      let next = steer;
      if (way) next = clamp(steer + way * KEY_RATE * elapsed);
      else if (Math.abs(steer) > 0.005) next = steer * Math.exp(-RETURN_RATE * elapsed);
      else next = 0;
      const idle = dragging.current || (!way && next === 0);
      if (!dragging.current) useDrivingStore.setState({ steer: next });
      request.current = idle ? 0 : requestAnimationFrame(step);
    };
    request.current = requestAnimationFrame(step);
  }, []);

  const hold = React.useCallback(
    (input: Input, down: boolean) => {
      if (down) held.current.add(input);
      else held.current.delete(input);
      if (input === "left" || input === "right") {
        run();
      } else if (useDrivingStore.getState().control === "manual") {
        useDrivingStore.setState({
          pedal: Number(held.current.has("go")) - Number(held.current.has("brake")),
        });
      }
    },
    [run],
  );

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const input = KEYS[event.code];
      if (!input || event.ctrlKey || event.metaKey || event.altKey || usesKeys(event.target)) return;
      event.preventDefault();
      if (!event.repeat) hold(input, true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const input = KEYS[event.code];
      if (input) hold(input, false);
    };
    // A key released in another window never reports here.
    const letGo = () => {
      for (const input of [...held.current]) hold(input, false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", letGo);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", letGo);
      cancelAnimationFrame(request.current);
      request.current = 0;
    };
  }, [hold]);

  const drag = React.useCallback(
    (down: boolean) => {
      dragging.current = down;
      if (!down) run();
    },
    [run],
  );

  return { hold, drag };
}

/** Pointer angle around the wheel's centre, clockwise in degrees. */
function angleAt(event: React.PointerEvent): number {
  const box = event.currentTarget.getBoundingClientRect();
  return (
    (Math.atan2(
      event.clientY - box.top - box.height / 2,
      event.clientX - box.left - box.width / 2,
    ) * 180) / Math.PI
  );
}

function Wheel({ drag }: { drag: (down: boolean) => void }) {
  const steer = useDrivingStore((s) => s.steer);
  const pointer = React.useRef<{ id: number; angle: number; turned: number } | null>(null);
  const percent = Math.round(Math.abs(steer) * 100);
  const text = percent === 0 ? "Centred" : `${steer > 0 ? "Left" : "Right"} ${percent}%`;

  const onPointerDown = (event: React.PointerEvent) => {
    if (pointer.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = {
      id: event.pointerId,
      angle: angleAt(event),
      turned: -useDrivingStore.getState().steer * LOCK_DEG,
    };
    drag(true);
  };
  const onPointerMove = (event: React.PointerEvent) => {
    const grip = pointer.current;
    if (!grip || grip.id !== event.pointerId) return;
    const angle = angleAt(event);
    // The short way round, across the jump from 180 to -180.
    const moved = ((angle - grip.angle + 540) % 360) - 180;
    grip.angle = angle;
    grip.turned = clamp((grip.turned + moved) / LOCK_DEG) * LOCK_DEG;
    useDrivingStore.setState({ steer: -grip.turned / LOCK_DEG });
  };
  const onPointerEnd = (event: React.PointerEvent) => {
    if (pointer.current?.id !== event.pointerId) return;
    pointer.current = null;
    drag(false);
  };

  return (
    <div className="grid justify-items-center gap-1">
      <div
        data-wheel
        role="slider"
        tabIndex={0}
        aria-label="Steering wheel"
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={Math.round(-steer * 100)}
        aria-valuetext={text}
        title="Drag, or hold the left and right arrow keys"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        className="size-24 cursor-grab touch-none rounded-full active:cursor-grabbing max-sm:size-22"
      >
        <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" aria-hidden style={{ transform: `rotate(${-steer * LOCK_DEG}deg)` }}>
          <circle cx="50" cy="50" r="43" strokeWidth="8" />
          <path d="M11 47 H36 M89 47 H64 M50 62 V89" strokeWidth="7" />
          <rect x="34" y="38" width="32" height="25" rx="9" fill="currentColor" stroke="none" />
          <path d="M44 7 H56" stroke="var(--accent)" strokeWidth="8" />
        </svg>
      </div>
      <p className="tabular text-[11px] text-fg-muted">{text}</p>
    </div>
  );
}

function Pedal({ input, label, hold }: { input: "go" | "brake"; label: string; hold: (input: Input, down: boolean) => void }) {
  const pressed = useDrivingStore((s) => (input === "go" ? s.pedal > 0 : s.pedal < 0));
  const isPress = (event: React.KeyboardEvent) => event.key === " " || event.key === "Enter";
  return (
    <Button
      aria-pressed={pressed}
      title={input === "go" ? "Hold, or hold W" : "Hold, or hold S. Reverses once stopped"}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        hold(input, true);
      }}
      onLostPointerCapture={() => hold(input, false)}
      onKeyDown={(event) => isPress(event) && !event.repeat && hold(input, true)}
      onKeyUp={(event) => isPress(event) && hold(input, false)}
      onBlur={() => hold(input, false)}
      onContextMenu={(event) => event.preventDefault()}
      className={cn("h-10 flex-1 touch-none", pressed && "bg-accent text-accent-fg hover:bg-accent")}
    >
      {label}
    </Button>
  );
}

/** The wheel. In a replay it asks "what if"; after taking over it drives the car. */
export function Steering() {
  const manual = useDrivingStore((s) => s.control === "manual");
  const contact = useDrivingStore((s) => s.contact);
  const { hold, drag } = useSteering();

  const switchControl = () =>
    useDrivingStore.setState(
      manual
        ? { control: "replay", steer: 0, pedal: 0 }
        : { control: "manual", steer: 0, pedal: 0, playing: true },
    );

  return (
    <>
      {/* On the other side from the wheel, so two thumbs can drive. */}
      {manual && (
        <div className="hud absolute bottom-0 left-0 flex w-44 gap-1.5 rounded-tr-xl p-2 max-sm:bottom-11 pointer-coarse:max-sm:bottom-15">
          <Pedal input="brake" label="Brake" hold={hold} />
          <Pedal input="go" label="Go" hold={hold} />
        </div>
      )}
      <div className="hud absolute right-0 bottom-0 grid w-40 justify-items-center gap-2 rounded-tl-xl p-3 max-sm:w-36 max-sm:p-2">
        <Wheel drag={drag} />
        {manual && contact && <strong role="status" className="text-danger">Collision</strong>}
        <Button className="w-full" variant={manual ? "secondary" : "primary"} onClick={switchControl}>
          {manual ? "Back to replay" : "Take over"}
        </Button>
      </div>
    </>
  );
}
