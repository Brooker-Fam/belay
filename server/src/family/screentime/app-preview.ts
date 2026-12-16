import type { DB } from "../../db.js";
import { isoInZone } from "../../time.js";
import { type App, isSystemApp } from "../apps.js";
import type { DeviceView } from "../devices.js";
import { activePause, currentDecision, getRules, NEVER_BLOCKED } from "../policy.js";
import { addDays, at, clockMinutes, dayAt, dayClock, weekdayOf } from "./days.js";
import { decidesSomething, extraSince, type PhoneRules, type Schedule } from "./rules.js";

interface ScheduleMatch {
  name: string;
  date: string;
  until: number;
  effect: "skip" | "allow" | "pause";
}

function schedulesAt(schedules: Schedule[], pkg: string, date: string, when: number, zone: string): ScheduleMatch[] {
  const matches: ScheduleMatch[] = [];
  for (const schedule of schedules) {
    const start = clockMinutes(schedule.start);
    const end = clockMinutes(schedule.end);
    if (start === null || end === null) continue;
    for (const day of [addDays(date, -1), date]) {
      if (!schedule.days.includes(weekdayOf(day))) continue;
      const until = at(end <= start ? addDays(day, 1) : day, end, zone);
      if (when < at(day, start, zone) || when >= until) continue;
      const effect = schedule.skip.includes(day) ? "skip" : schedule.allow.includes(pkg) ? "allow" : "pause";
      matches.push({ name: schedule.name, date: day, until, effect });
    }
  }
  return matches.sort((a, b) => b.until - a.until);
}

function limitsOn(db: DB, deviceId: string, phone: PhoneRules, pkg: string, day: string) {
  const extras = extraSince(db, deviceId, day).filter((e) => e.day === day && (e.package === null || e.package === pkg));
  return phone.rules.limits
    .filter((l) => l.packages.includes("*") || l.packages.includes(pkg))
    .map((limit) => {
      const extra = extras.filter((e) => e.limit_id === "*" || e.limit_id === limit.id).reduce((sum, e) => sum + e.minutes, 0);
      const base = limit.by_day?.[weekdayOf(day)] ?? limit.minutes;
      return { name: limit.name, minutes: base + extra, extra, total: limit.packages.includes("*") };
    });
}

export type AppPreview = NonNullable<ReturnType<typeof previewApp>>;

interface PreviewRequest {
  device: DeviceView;
  phone: PhoneRules;
  zone: string;
  app: App;
  date: string;
  time: string;
  now: number;
}

export function previewApp(db: DB, { device, phone, zone, app, date, time, now }: PreviewRequest) {
  const minutes = clockMinutes(time);
  if (minutes === null) return null;
  const requested = `${date}T${time}`;
  const when = isoInZone(now, zone).slice(0, 16) === requested ? now : at(date, minutes, zone);
  if (isoInZone(when, zone).slice(0, 16) !== requested) return null;
  const day = dayAt(when, dayClock(zone, phone.settings.day_starts));
  const pkg = app.package;
  const deviceId = device.id;
  const protectedByPhone = device.enforcement?.never_blocked?.includes(pkg) ?? false;
  const exempt = decidesSomething(phone.settings, phone.rules) && phone.rules.exempt.includes(pkg);
  const subjectToTime = !protectedByPhone && !exempt;
  const rules = getRules(db, deviceId);
  const decision = currentDecision(db, deviceId, pkg);
  const pause = subjectToTime && activePause(rules, when);
  return {
    app, date, time, when, day, protectedByPhone, exempt,
    possibleProtection: !protectedByPhone && NEVER_BLOCKED.has(pkg),
    lastUnmeasured: device.enforcement?.screen_time?.measured === false,
    pauseUnmeasured: phone.rules.if_unmeasured === "pause_limited",
    blocked: !protectedByPhone && decision?.state === "blocked",
    waiting: !protectedByPhone && !isSystemApp(app) && rules.newApps === "ask" && !decision,
    paused: pause && (pause.setAt === null || pause.setAt <= when) ? pause : null,
    schedules: subjectToTime ? schedulesAt(phone.rules.schedules, pkg, date, when, zone) : [],
    limits: subjectToTime ? limitsOn(db, deviceId, phone, pkg, day) : [],
  };
}
