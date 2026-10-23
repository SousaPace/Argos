/**
 * Symphony's Stoppage Report (reports/overview/stoppageReport.aspx), READ-ONLY: per production
 * day (its 6:00 → 6:00 window) and per its shifts 1–3, each machine's first/last shot, shots,
 * stops, longest stop and stop time. It is an ASP.NET WebForms page: a date is picked through the
 * calendar's postbacks (only days of the month on screen are valid, so months are walked first),
 * then "Generate Report" is posted. Kept as a plain module (no "server-only") for the scripts.
 */

export type ReportShift = {
  shift: 1 | 2 | 3;
  /** Plant-local "YYYY-MM-DD HH:MM:SS", or null when the shift had no shots ("--:--:--"). */
  firstShot: string | null;
  lastShot: string | null;
  shots: number;
  stops: number;
  longestStopS: number;
  stopTimeS: number;
};

export type ReportMachine = { name: string; ser: string; shifts: ReportShift[] };

export type StoppageReport = {
  /** Production day, "YYYY-MM-DD". */
  day: string;
  /** Plant-local start of its window, "YYYY-MM-DD HH:MM:SS" (6:00 today). */
  windowStart: string;
  machines: ReportMachine[];
};

const pad = (n: number) => String(n).padStart(2, "0");
const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** "6:31:04 AM" → seconds after midnight; null for "--:--:--". */
function clockSeconds(text: string): number | null {
  const m = /(\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)/i.exec(text);
  if (!m) return null;
  const h = (Number(m[1]) % 12) + (m[4].toUpperCase() === "PM" ? 12 : 0);
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** "02:15:35" → seconds. */
const hms = (text: string) => {
  const m = /(\d+):(\d{2}):(\d{2})/.exec(text);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
};

/** "2h 21m 50s" → seconds. */
const hmsWords = (text: string) => {
  const m = /(\d+)h\s*(\d+)m\s*(\d+)s/.exec(text);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
};

/** Local datetime of a shot inside the window: times before the window's start are the next day. */
function shotTime(day: string, windowStartS: number, text: string): string | null {
  const s = clockSeconds(text);
  if (s === null) return null;
  const date = new Date(`${day}T00:00:00Z`);
  if (s < windowStartS) date.setUTCDate(date.getUTCDate() + 1);
  const d = date.toISOString().slice(0, 10);
  return `${d} ${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;?/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Parses a generated report page. Throws if it does not look like one (layout changed). */
export function parseStoppageReport(html: string): StoppageReport {
  const head = /STOPPAGE REPORT FOR (\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(html);
  const win = /\((\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}:\d{2}:\d{2} [AP]M) through/.exec(html);
  if (!head || !win) throw new Error("Stoppage report: header not found (page layout changed?)");
  const day = isoDate(Number(head[3]), Number(head[1]), Number(head[2]));
  const windowStartS = clockSeconds(win[4]) ?? 6 * 3600;
  const windowStart = `${isoDate(Number(win[3]), Number(win[1]), Number(win[2]))} ${pad(Math.floor(windowStartS / 3600))}:${pad(Math.floor(windowStartS / 60) % 60)}:00`;

  const machines: ReportMachine[] = [];
  const block =
    /<div\s+style="[^"]*font-size:\s*16px[^"]*">([^<]+)<\/div>\s*<table[^>]*>([\s\S]*?)<\/table>/g;
  for (const [, rawName, table] of html.matchAll(block)) {
    const ser = /downtime\.aspx\?serial=([^&"']+)/.exec(table)?.[1];
    if (!ser) throw new Error(`Stoppage report: no serial for ${rawName}`);
    const rows = [...table.matchAll(/<tr>([\s\S]*?)(?=<tr>|<\/TBODY>|$)/gi)].map(([, row]) =>
      [...row.matchAll(/<td[^>]*>([\s\S]*?)(?=<td|<\/tr>|$)/gi)].map(([, cell]) => text(cell)),
    );
    const row = (label: string) => rows.find((cells) => cells[0]?.startsWith(label)) ?? [];
    const value = (cells: string[], i: number) => (cells[i] ?? "").replace(/^[^:]*:\s*/, "");
    const [first, last, shots, stops, longest, total] = [
      row("First Shot"),
      row("Last Shot"),
      row("Shots Made"),
      row("Stops"),
      row("Longest Stop"),
      row("Total Stop Time"),
    ];
    machines.push({
      name: rawName.trim(),
      ser: decodeURIComponent(ser),
      shifts: ([1, 2, 3] as const).map((shift, i) => ({
        shift,
        firstShot: shotTime(day, windowStartS, value(first, i)),
        lastShot: shotTime(day, windowStartS, value(last, i)),
        shots: Number(value(shots, i)) || 0,
        stops: Number(value(stops, i)) || 0,
        longestStopS: hms(value(longest, i)),
        stopTimeS: hmsWords(value(total, i)),
      })),
    });
  }
  // Two machines are named "DCM 51" and the report repeats the same block (same serial, same
  // numbers) for both: keep one. A repeated serial with different numbers is not guessed at.
  const unique = new Map<string, ReportMachine>();
  for (const m of machines) {
    const prev = unique.get(m.ser);
    if (!prev) unique.set(m.ser, m);
    else if (JSON.stringify(prev.shifts) !== JSON.stringify(m.shifts))
      throw new Error(`Stoppage report ${day}: ${m.ser} appears twice with different numbers`);
  }
  return { day, windowStart, machines: [...unique.values()] };
}

// ───────────── fetching (calendar postbacks) ─────────────

const EPOCH = Date.UTC(2000, 0, 1); // the calendar's day numbers count from here
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Day number the calendar posts for a date ("YYYY-MM-DD"). */
export function calendarDayNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 86_400_000);
}

const hidden = (html: string) =>
  Object.fromEntries(
    [...html.matchAll(/<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"/g)].map(
      ([, n, v]) => [
        n,
        v
          .replace(/&amp;/g, "&")
          .replace(/&#39;/g, "'")
          .replace(/&quot;/g, '"'),
      ],
    ),
  );

/** Month shown by the calendar, as year * 12 + monthIndex. */
function shownMonth(html: string): number {
  const m = /Go to the previous month">&lt;<\/a>[\s\S]*?<b>([A-Za-z]+) (\d{4})<\/b>/.exec(html);
  if (!m) throw new Error("Stoppage report: calendar not found (page layout changed?)");
  return Number(m[2]) * 12 + MONTHS.indexOf(m[1]);
}

/**
 * A browsing session on the report page. Requests go one at a time with a pause between them,
 * to stay light on the plant's server.
 */
export class StoppageReportSession {
  private html = "";
  private cookie = "";
  private readonly url: string;

  constructor(
    base: string,
    private readonly delayMs = 800,
  ) {
    this.url = new URL("reports/overview/stoppageReport.aspx", base).toString();
  }

  private async request(body?: Record<string, string>): Promise<void> {
    if (this.html) await new Promise((r) => setTimeout(r, this.delayMs));
    const res = await fetch(this.url, {
      method: body ? "POST" : "GET",
      headers: {
        ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: body ? new URLSearchParams(body).toString() : undefined,
      signal: AbortSignal.timeout(60_000),
    });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) this.cookie = set.map((c) => c.split(";")[0]).join("; ");
    if (!res.ok) throw new Error(`Stoppage report: HTTP ${res.status}`);
    this.html = await res.text();
  }

  private postBack(target: string, argument: string, extra: Record<string, string> = {}) {
    return this.request({
      ...hidden(this.html),
      __EVENTTARGET: target,
      __EVENTARGUMENT: argument,
      ...extra,
    });
  }

  /** Generates and parses the report of one production day ("YYYY-MM-DD"). */
  async day(day: string): Promise<StoppageReport> {
    if (!this.html) await this.request();
    const [y, m] = day.split("-").map(Number);
    const target = y * 12 + (m - 1);
    for (let guard = 0; shownMonth(this.html) !== target; guard++) {
      if (guard > 240) throw new Error("Stoppage report: could not reach the month");
      const dir = target < shownMonth(this.html) ? "previous" : "next";
      const v = new RegExp(
        `__doPostBack\\('calStart','(V\\d+)'\\)" style="[^"]*" title="Go to the ${dir} month"`,
      ).exec(this.html)?.[1];
      if (!v) throw new Error("Stoppage report: month link not found");
      await this.postBack("calStart", v);
    }
    await this.postBack("calStart", String(calendarDayNumber(day)));
    await this.postBack("", "", { btnReport: "Generate Report" });
    const report = parseStoppageReport(this.html);
    if (report.day !== day) throw new Error(`Stoppage report: asked ${day}, got ${report.day}`);
    return report;
  }
}
