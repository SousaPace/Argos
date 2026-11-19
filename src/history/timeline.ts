/**
 * Timeline of what each machine did, from the collector's `machine_state` intervals (sampled every
 * minute: a new row whenever status, mode, die or part changes). Pure: client-safe.
 *
 * - Consecutive rows are joined across the sampling gap (up to MAX_GAP_MS); a longer gap is a
 *   collection outage and stays empty ("sin datos"), never filled in.
 * - A part change = the part number (or die) differs from the last one KNOWN on that machine;
 *   a sample without part (machine offline) is not a change.
 * - A change found right after a collection outage happened at some point DURING the outage:
 *   `gapSince` keeps the last time the old part was seen, so it is never shown at a false hour.
 * - Die setup next to a change = the "Die setup" time (status 6) touching that change, before and
 *   after it, as the die cast screen reported it.
 */
export type StateRow = {
  since: string; // ISO
  until: string; // ISO
  status: number;
  mode: number;
  dieId: string | null;
  part: string | null;
  partName: string | null;
};

export type Segment = StateRow & { from: number; to: number }; // ms, clipped to the window

export type PartRun = {
  part: string | null;
  partName: string | null;
  dieId: string | null;
  from: number;
  to: number;
};

export type PartChange = {
  at: number;
  fromPart: string | null;
  toPart: string | null;
  fromDie: string | null;
  toDie: string | null;
  /** Die setup time touching the change; 0 = the screen reported no Die setup there. */
  setupMs: number;
  /** Set when the change happened during a collection outage: it is only known to be between
   * `gapSince` (old part last seen) and `at` (new part first seen). */
  gapSince: number | null;
};

export type MachineTimeline = {
  segments: Segment[];
  runs: PartRun[];
  changes: PartChange[];
  /** Time per status code within the window, plus `null` = no data. */
  byStatus: Map<number | null, number>;
};

/** Longest sampling gap still treated as continuous (the collector samples every minute). */
export const MAX_GAP_MS = 3 * 60_000;
const DIE_SETUP = 6;

const known = (part: string | null) => (part && !/^N\/?A$/i.test(part.trim()) ? part.trim() : null);

export function machineTimeline(rows: StateRow[], from: number, to: number): MachineTimeline {
  const sorted = [...rows].sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
  const segments: Segment[] = [];
  sorted.forEach((r, i) => {
    const start = Date.parse(r.since);
    let end = Date.parse(r.until);
    const next = sorted[i + 1];
    if (next) {
      const nextStart = Date.parse(next.since);
      if (nextStart - end <= MAX_GAP_MS) end = nextStart;
    }
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    if (b > a) segments.push({ ...r, from: a, to: b });
  });

  const runs: PartRun[] = [];
  const changes: PartChange[] = [];
  let lastPart: string | null = null;
  let lastDie: string | null = null;
  let lastSeen = 0; // end of the last segment with a known part
  let prevTo: number | null = null; // end of the previous segment, known part or not
  let outage = false; // a collection outage since the old part was last seen
  for (const s of segments) {
    if (prevTo !== null && s.from - prevTo > MAX_GAP_MS) outage = true;
    prevTo = s.to;
    const part = known(s.part);
    const run = runs.at(-1);
    if (part === null) continue;
    if (lastPart !== null && (part !== lastPart || (s.dieId ?? null) !== lastDie)) {
      changes.push({
        at: s.from,
        fromPart: lastPart,
        toPart: part,
        fromDie: lastDie,
        toDie: s.dieId,
        setupMs: setupAround(segments, s.from),
        gapSince: outage ? lastSeen : null,
      });
    }
    if (run && run.part === part && run.dieId === s.dieId) run.to = s.to;
    else runs.push({ part, partName: s.partName, dieId: s.dieId, from: s.from, to: s.to });
    lastPart = part;
    lastDie = s.dieId;
    lastSeen = s.to;
    outage = false;
  }

  const byStatus = new Map<number | null, number>();
  let covered = 0;
  for (const s of segments) {
    byStatus.set(s.status, (byStatus.get(s.status) ?? 0) + (s.to - s.from));
    covered += s.to - s.from;
  }
  byStatus.set(null, Math.max(0, to - from - covered));
  return { segments, runs, changes, byStatus };
}

/** Die setup time in the segments contiguous with instant `at`, going back and forward. */
function setupAround(segments: Segment[], at: number): number {
  const i = segments.findIndex((s) => s.from === at);
  let total = 0;
  for (let j = i - 1; j >= 0 && segments[j].status === DIE_SETUP; j--)
    total += segments[j].to - segments[j].from;
  for (let j = i; j < segments.length && segments[j].status === DIE_SETUP; j++)
    total += segments[j].to - segments[j].from;
  return total;
}

/**
 * Stretches of the window when the collector saved nothing for ANY machine (it was not running),
 * at least `minMs` long. Said once on screen instead of drawn on every machine.
 */
export function collectionGaps(
  timelines: MachineTimeline[],
  from: number,
  to: number,
  minMs = 30 * 60_000,
): { from: number; to: number }[] {
  const spans = timelines
    .flatMap((t) => t.segments.map((s) => [s.from, s.to] as const))
    .sort((a, b) => a[0] - b[0]);
  const gaps: { from: number; to: number }[] = [];
  let covered = from;
  for (const [a, b] of spans) {
    if (a - covered >= minMs) gaps.push({ from: covered, to: a });
    covered = Math.max(covered, b);
  }
  if (to - covered >= minMs) gaps.push({ from: covered, to });
  return gaps;
}
