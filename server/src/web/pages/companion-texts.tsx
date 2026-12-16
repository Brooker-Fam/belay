import type { FC } from "hono/jsx";
import type { Companion } from "../../companion/store.js";
import { CATEGORY_NAMES, DIRECTION_WORDS } from "../../family/texts/words.js";
import { Csrf, PostButton, Time, type View } from "../ui.js";

type Props = { phone: Companion; view: View };

const overdueMs = 60 * 60_000;
const states = {
  off: ["Off", "Your child chooses whether to start and can stop alerts on the phone."],
  waiting: ["Finish setup on the phone", "Open Belay Kids together and tap “Review text alerts”. Your child must agree and allow SMS access and notifications."],
  active: ["Active at last check", "Checks run periodically. Alerts can be delayed or missed."],
  overdue: ["Check overdue", "Belay hasn’t heard about text checks in over an hour. Open Belay Kids and check its connection."],
  paused: ["Paused on the phone", "Open Belay Kids together to review and resume checks."],
  permission_needed: ["Permission needed", "Open Belay Kids together to check SMS and notification permissions."],
  unavailable: ["Unavailable", "Belay couldn’t check texts. Open Belay Kids on this phone to check its permissions."],
} as const;

function status({ phone, view }: Props) {
  if (!phone.text_session) return states.off;
  if (phone.text_status === "active" && (phone.text_checked_at === null || view.now - phone.text_checked_at > overdueMs)) {
    return states.overdue;
  }
  return states[phone.text_status ?? "waiting"];
}

export const TextSummary: FC<Props> = (props) => {
  const count = props.phone.text_alerts.length;
  const label = count ? `${count} text ${count === 1 ? "alert" : "alerts"}` : "Text alerts";
  return <p><a href={`/companions/${props.phone.id}#texts`}>{label} · {status(props)[0]}</a></p>;
};

const Alert: FC<{ alert: Companion["text_alerts"][number]; view: View }> = ({ alert, view }) => (
  <p>
    <strong>{CATEGORY_NAMES[alert.category]}</strong><br />
    <span class="small muted">{DIRECTION_WORDS[alert.direction]} · <Time ms={alert.at} tz={view.tz} /></span>
  </p>
);

export const CompanionTexts: FC<Props> = ({ phone, view }) => {
  const [label, next] = status({ phone, view });
  const action = `/companions/${phone.id}/texts`;
  const [latest, ...older] = phone.text_alerts;
  return (
    <section class="card" id="texts">
      <div class="row spread">
        <h2 class="in-card">Text alerts</h2>
        <span class="chip">{label}</span>
      </div>
      {phone.text_checked_at !== null && <p class="small muted">Last report <Time ms={phone.text_checked_at} tz={view.tz} /></p>}
      <p class="small">{next}</p>
      {latest && (
        <>
          <p class="small">These are possible concerns. Check in with your child.</p>
          <Alert alert={latest} view={view} />
          {older.length > 0 && (
            <details>
              <summary>Earlier alerts ({older.length})</summary>
              {older.map(alert => <Alert alert={alert} view={view} />)}
            </details>
          )}
        </>
      )}
      <p class="small">Belay checks new SMS and MMS text available on the phone. It can miss RCS chats and skips photos and TextNow.</p>
      <p class="small">You see the risk, time and whether the text was sent or received. No message text, numbers or contact names are shared.</p>
      {phone.text_session ? (
        <details>
          <summary>Turn off text alerts</summary>
          <form method="post" action={action} class="stack">
            <p class="small">The server stops accepting alerts immediately. Checks stop on the phone at its next sync.</p>
            <Csrf view={view} />
            <input type="hidden" name="enabled" value="0" />
            <label><input type="checkbox" name="confirm" value="delete" required /> Delete this phone’s saved text alerts</label>
            <div><button type="submit" class="danger">Turn off and delete alerts</button></div>
          </form>
        </details>
      ) : (
        <div><PostButton view={view} action={action} fields={{ enabled: "1" }}>Set up text alerts</PostButton></div>
      )}
      <p class="small muted">Belay keeps up to 50 alerts for seven days. AI tools can’t read them.</p>
    </section>
  );
};
