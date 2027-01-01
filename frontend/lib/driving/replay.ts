export const sections = {
  full: "전체",
  opening: "초반",
  middle: "중반",
  final: "후반",
} as const;

export type Section = keyof typeof sections;

// Keep the simulated traffic clear of the ends of the recording.
export function replayRange(length: number, section: Section, recorded = false) {
  const margin = !recorded && length > 10 ? 5 : 0;
  const end = length - margin;
  const third = (end - margin) / 3;
  switch (section) {
    case "full": return { start: margin, end };
    case "opening": return { start: margin, end: margin + third };
    case "middle": return { start: margin + third, end: margin + 2 * third };
    case "final": return { start: margin + 2 * third, end };
  }
}

export function replayStep(
  range: ReturnType<typeof replayRange>,
  time: number,
  elapsed: number,
  seek: number | null,
) {
  const { start, end } = range;
  if (seek !== null) return { time: Math.max(start, Math.min(end, seek)), moved: true };
  const next = time + elapsed;
  if (next > end || next < start) return { time: start, moved: true };
  return { time: next, moved: false };
}
