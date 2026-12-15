import type { FC, PropsWithChildren } from "hono/jsx";
import type { AppPreview } from "../../family/screentime/app-preview.js";
import { duration } from "../../family/screentime/words.js";
import { formatDateTime, isoInZone, offsetLabel } from "../../time.js";
import { Csrf, Time, type View } from "../ui.js";
import { RulesStatus } from "./rules.js";
import type { RulesPageData } from "./screentime.js";

const Prediction: FC<{ preview: AppPreview; zone: string }> = ({ preview: p, zone }) => {
  const held = p.schedules.some((s) => s.effect === "pause");
  return (
    <>
      <h3>{p.app.label} · <Time ms={p.when} tz={zone} /></h3>
      <p class="small">{zone} ({offsetLabel(p.when, zone)}) · Prediction from saved rules</p>
      {p.protectedByPhone && <p>The phone reported this app as protected. Belay leaves it open.</p>}
      {p.possibleProtection && (
        <p>If the phone protects this app for a role like calls or texts, it stays open. The phone hasn’t confirmed that role, so the preview below assumes it’s unprotected.</p>
      )}
      {p.blocked && <p><strong>Blocked in Apps.</strong> A schedule exception won’t remove this block.</p>}
      {p.waiting && <p>This app needs a parent’s approval in Apps.</p>}
      {!p.app.enabled && <p>The phone last reported this app as disabled.</p>}
      {p.exempt && <p>Exempt from screen time. Schedules, pauses and time limits don’t apply.</p>}
      {p.paused && (
        <p>
          A parent’s pause applies until {p.paused.until === null ? "a parent ends it" : (
            <Time ms={p.paused.until} tz={zone}>
              {new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "medium" }).format(p.paused.until)}
            </Time>
          )}.
        </p>
      )}
      {!p.protectedByPhone && !p.exempt && !held && <p>No schedule pauses this app at that time.</p>}
      {p.schedules.length > 0 && (
        <ul>
          {p.schedules.map((s) => (
            <li>
              {s.name} {s.effect === "skip" ? `skips ${s.date}` : s.effect === "allow" ? "allows this app" : `pauses this app until ${formatDateTime(s.until, zone)}`}.
            </li>
          ))}
        </ul>
      )}
      {held && <p>To make an exception for this app, allow it in each <a href="#schedules">schedule</a> that pauses it.</p>}
      {p.limits.length > 0 && (
        <>
          <p>Time limits for the day starting {p.day}</p>
          {p.lastUnmeasured && <p>The phone last reported it couldn’t count screen time.</p>}
          {p.pauseUnmeasured ? (
            <p>If Belay can’t count screen time, this app pauses even with minutes left.</p>
          ) : (
            <p>If Belay can’t count screen time, that alone won’t pause the app. Used-up limits still apply.</p>
          )}
          <ul>
            {p.limits.map((l) => (
              <li>
                {l.name} · {duration(l.minutes)}{l.extra > 0 && ` including ${duration(l.extra)} extra`}
                {l.minutes === 0 && ". This limit pauses the app unless someone adds time."}
              </li>
            ))}
          </ul>
        </>
      )}
      {(held || p.paused || p.limits.some((l) => l.total)) && (
        <p class="muted small">
          Schedules, pauses and daily totals leave the active keyboard open.
          {p.app.system && " The same goes for the system alarm clock. Only the phone knows which app handles alarms."}
        </p>
      )}
      <p class="muted small">Minutes already used, time the child adds and browser restrictions can change what opens.</p>
    </>
  );
};

export const PreviewCard: FC<PropsWithChildren<{ view: View; data: RulesPageData; base: string }>> = ({ view, data, base, children }) => {
  const { preview, previewApps, zone } = data;
  const now = isoInZone(view.now, zone);
  return (
    <section id="preview" class="card">
      <h2>Preview an app</h2>
      {previewApps.length === 0 ? (
        <p>The phone hasn’t reported any apps to preview yet.</p>
      ) : (
        <form class="stack" method="post" action={`${base}/preview#preview`}>
          <Csrf view={view} />
          <label for="preview-app">App</label>
          <select id="preview-app" name="app" required>
            <option value="" selected={!preview}>Choose an app</option>
            {previewApps.map((a) => (
              <option value={a.package} selected={preview?.app.package === a.package}>{a.label} ({a.package})</option>
            ))}
          </select>
          <div class="pair">
            <label>Date <input type="date" name="date" value={preview?.date ?? now.slice(0, 10)} required /></label>
            <label>Time in {zone} <input type="time" name="time" value={preview?.time ?? now.slice(11, 16)} required /></label>
          </div>
          <p><button class="quiet" type="submit">Preview saved rules</button></p>
        </form>
      )}
      {preview && (
        <section id="preview-result">
          <Prediction preview={preview} zone={zone} />
          <RulesStatus view={view} device={data.device} />
        </section>
      )}
      {children}
    </section>
  );
};
