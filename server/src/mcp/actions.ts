import { z } from "zod";
import { packageName } from "../device/schemas.js";

export const directTool = z.enum([
  "block_app", "pause_phone", "lock_phone", "change_screen_time", "change_calls",
  "change_wifi_only", "change_web_filter", "change_phone", "mark_apps_reviewed", "locate_now", "change_caregivers",
]);

export const actionReceipt = z.discriminatedUnion("outcome", [
  z.strictObject({ tool: directTool, outcome: z.literal("unconfirmed") }),
  z.strictObject({
    tool: directTool,
    outcome: z.enum(["recorded", "unchanged"]),
    device: z.string().nullable(),
    version: z.int().optional(),
    app: z.strictObject({ package: packageName, beforeInstall: z.boolean() }).optional(),
  }),
]);

export type ActionReceipt = z.infer<typeof actionReceipt>;
