/**
 * Phase 5's texts changes, through family/policy.ts's changePolicy: one transaction, the activity
 * log, and a new policy version when what the phone would see changed. Each is a parent's decision
 * (the parent page, the server's CLI acting as one, or a parent approving an AI app's proposal,
 * family/parts/texts.ts), never an AI app's itself, and never a caregiver's:
 * - turning texts on or off, the tier and the self-harm alerts decide what Belay reads and sends:
 *   collection, not a safety tightening;
 * - "This was a mistake" is a parent's note on an alert (it deletes the alert's line, the one
 *   message kept, which the rules found by mistake).
 * Whether the server reads a contact's texts at all follows the private numbers, which are calls'
 * (family/calls/changes.ts's setPrivateNumber, a parent's too): making one private deletes what was
 * kept of its texts.
 */
import { type Changed, type Person, type PolicyContext, RuleRefused, changePolicy } from "../policy.js";
import { DEFAULT_TEXTS, getTextAlert, textSettings, type TextSettings } from "./store.js";
import type { Tier } from "./words.js";

/** The types already say so; this keeps it true at run time too. */
function onlyPeople(who: Person, what: string): void {
  const kind = (who as { kind: string }).kind;
  if (kind === "ai" || kind === "caregiver" || kind === "phone") throw new Error(`Only a parent ${what}: an AI app only proposes it`);
}

export interface TextsChange {
  /** On: the phone reads texts as the tier says. Off: the policy's `texts` is null again; the choices are kept for next time. */
  enabled?: boolean;
  tier?: number;
  selfHarmAlerts?: boolean;
}

/**
 * Turns the phone's texts on or off, and sets the tier and the self-harm alerts: a parent's alone.
 * `already`: nothing changed.
 */
export function setTexts(ctx: PolicyContext, deviceId: string, change: TextsChange, who: Person): Changed<{ already: boolean; settings: TextSettings }> {
  onlyPeople(who, "turns texts on or off, or chooses what Belay sends about them");
  if (change.tier !== undefined && change.tier !== 1 && change.tier !== 2 && change.tier !== 3) throw new RuleRefused("Choose what Belay sends: who and when, alerts, or alerts with the message.");
  return changePolicy(ctx, deviceId, who, (log) => {
    const { db, now } = ctx;
    const was = textSettings(db, deviceId);
    const enabled = change.enabled ?? was?.enabled ?? false;
    const tier = (change.tier ?? was?.tier ?? DEFAULT_TEXTS.tier) as Tier;
    const selfHarmAlerts = change.selfHarmAlerts ?? was?.selfHarmAlerts ?? DEFAULT_TEXTS.selfHarmAlerts;
    if (was && was.enabled === enabled && was.tier === tier && was.selfHarmAlerts === selfHarmAlerts) return { already: true, settings: was };
    if (!was && !enabled) return { already: true, settings: { ...DEFAULT_TEXTS, enabled: false, tier, selfHarmAlerts, enabledAt: null, changedAt: now, dropped: 0, droppedAt: null } };
    db.prepare(
      `INSERT INTO text_settings (family_id, device_id, enabled, via, tier, self_harm_alerts, enabled_at, changed_at, changed_by) VALUES (@family, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (device_id) DO UPDATE SET enabled = excluded.enabled, tier = excluded.tier, self_harm_alerts = excluded.self_harm_alerts,
         enabled_at = COALESCE(excluded.enabled_at, text_settings.enabled_at), changed_at = excluded.changed_at, changed_by = excluded.changed_by`,
    ).run(deviceId, enabled ? 1 : 0, DEFAULT_TEXTS.via, tier, selfHarmAlerts ? 1 : 0, enabled && !was?.enabled ? now : null, now, who.kind === "parent" ? who.parentId : null);
    if (enabled !== (was?.enabled ?? false)) log(enabled ? "texts.on" : "texts.off", { tier, self_harm_alerts: selfHarmAlerts });
    else log("texts.changed", { tier, self_harm_alerts: selfHarmAlerts });
    const settings = textSettings(db, deviceId);
    if (!settings) throw new Error("text settings vanished");
    return { already: false, settings };
  });
}

/**
 * "This was a mistake": marks the alert, and deletes its line (the one message the server kept,
 * which the rules found by mistake). The phone sees nothing of it; the rules change only with an
 * update of Belay. `already`: it was marked.
 */
export function markTextMistake(ctx: PolicyContext, deviceId: string, alertId: string, who: Person): Changed<{ already: boolean }> {
  onlyPeople(who, "marks a text alert as a mistake");
  return changePolicy(ctx, deviceId, who, (log) => {
    const { db, now } = ctx;
    const alert = getTextAlert(db, deviceId, alertId);
    if (!alert) throw new RuleRefused("That alert isn't there any more: alerts are kept a year. Reload the page.");
    if (alert.mistakeAt !== null) return { already: true };
    db.prepare("UPDATE text_alerts SET mistake_at = ?, mistake_by = ?, line = NULL WHERE text_alerts.family_id = @family AND device_id = ? AND id = ?").run(
      now,
      who.kind === "parent" ? who.parentId : null,
      deviceId,
      alertId,
    );
    log("texts.mistake", { category: alert.category, rules_version: alert.rulesVersion });
    return { already: false };
  });
}
