/** Settings: downloading the family's data as one file (web/export.ts, family/export.ts), beside deleting it. */
import type { FC } from "hono/jsx";
import { PostButton, type View } from "../ui.js";

export const DownloadCard: FC<{ view: View }> = ({ view }) => (
  <div class="card" id="download">
    <p>
      Want a copy? This downloads what this server keeps about your family as one file (JSON): every phone's records, rules and settings,
      caregivers, and the activity log. It leaves out passwords, sign-in links and other ways in, and the other parents' chats with Belay. Each
      download goes in the activity log, and every parent with notifications on is told.
    </p>
    <PostButton view={view} action="/settings/export" kind="quiet">
      Download our family's data
    </PostButton>
  </div>
);
