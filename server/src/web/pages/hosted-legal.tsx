import type { FC } from "hono/jsx";

/** Operator notices for the hosted service at belaykids.com. */
export const HostedPrivacy: FC = () => (
  <article>
    <h1>Privacy at belaykids.com</h1>
    <p>
      I’m Matt Brooker. I run belaykids.com on Fly.io. When you use this service, your family’s records are stored on my server alongside other
      families’ records. Each family signs in to its own space. As the operator, I can read the database and its backups, including information about
      your child.
    </p>
    <h2>What the service keeps</h2>
    <p>
      Belay stores your account name, your family’s timezone, sign-in sessions, and a record of actions taken by parents, caregivers, phones and
      connected apps. If you use a password, Belay keeps your username and a password hash. If you use Google to sign in, Belay keeps your Google
      account ID, email address and the time you connected it. Google learns that you signed in to belaykids.com.
    </p>
    <p>
      Belay Kids companion stores a phone name, last connection time, family agreement and requests with replies on the family server.
      It keeps up to 50 open requests and the last 50 answered ones until you disconnect the phone. These records aren’t available to AI tools.
      It doesn’t collect installed apps, browsing history or location.
    </p>
    <p>
      Optional companion text alerts require parent setup and consent on the child’s phone. The phone checks new SMS and MMS text locally.
      It shares the check status and time, plus the kind of concern, direction and time of a flagged text. Message contents, phone numbers and
      contacts stay on the phone. The server keeps up to 50 text alerts per companion for seven days. Turning alerts off on the parent page
      or disconnecting the phone deletes those alerts. AI tools have no access to these records.
    </p>
    <p>
      A fully managed phone reports its installed apps, device health, the rules it received, and your child’s requests, including anything they write.
      Location history starts when a new phone enrolls. Every 30 minutes, day and night, the phone tries to get a GPS reading for your family
      and sends it to this server. The default retention for scheduled readings is seven days. Your child can see the schedule on their phone.
      Under <strong>Location and help</strong>, you can limit sharing to certain hours in the phone’s time zone, switch to checks on demand, or turn
      location off. Existing phones keep their location settings.
    </p>
    <p>
      On fully managed phones you can add screen time, calls and contacts, text counts and alerts, the domains apps look up, and mobile data usage. At the most
      detailed text setting, an alert can include up to 280 characters of a flagged message. Your child can open <strong>What your parent can see</strong>{" "}
      on the phone to see which features you’ve enabled. <a href="https://github.com/brooker-fam/belay/blob/main/docs/privacy.md">What Belay collects</a>
    </p>
    <h2>Who receives information</h2>
    <ul>
      <li>
        <strong>Your family.</strong> Parents you invite can manage every phone in the family. A caregiver gets access to the phones, actions and
        time period you choose.
      </li>
      <li>
        <strong>The host.</strong> Fly.io provides the machines and storage that run the service. Belay uses your family’s data to apply rules,
        answer requests and show you what happened. The Belay app and server have no ads or analytics SDKs.
      </li>
      <li>
        <strong>AI services you choose.</strong> A connected AI app can read the categories allowed in <strong>Settings</strong>, and its provider
        handles what it receives under its own policy. If Belay’s built-in chat is available and you accept its notice, your messages and the family
        information it looks up go through Vercel’s AI Gateway to an Anthropic model. Belay requests zero data retention and no training for those
        calls. The gateway and model provider process the contents to answer you. Belay keeps your chat history on this server for up to 90 days.
        You can delete it sooner.
      </li>
      <li>
        <strong>Notifications, maps and web filtering.</strong> If you enable notifications, your browser’s push service carries an encrypted message
        and sees when it was sent. If you open a location in a map, that map provider gets the coordinates. If you use a DNS filter, its provider
        receives the domain names the phone looks up.
      </li>
    </ul>
    <h2>How long records last</h2>
    <p>
      Account details, phone rules and app records generally stay until you remove them or delete your family. Some records expire automatically.
      The defaults include seven days for scheduled location readings, 30 days for a parent’s location checks, 90 days for call records and 400 days
      for the activity log. You can change these periods in <strong>Settings</strong>. A location your child shares in a help request stays with the
      request until you delete that location data or the phone.{" "}
      <a href="https://github.com/brooker-fam/belay/blob/main/docs/privacy.md#how-long-its-kept">Retention by type of record</a>
    </p>
    <p>
      Belay keeps the latest 14 successful daily database backups. Deleted records can remain in them until later backups replace them. Fly.io also
      takes volume snapshots, which can include those backups. Fly.io’s default is to keep snapshots for five more days. Any separately made
      backup or downloaded export has its own lifetime. Copies already received by your family or a service you connected remain with them.{" "}
      <a href="https://docs.fly.io/volumes/snapshots">Fly.io’s snapshot policy</a>
    </p>
    <h2>Your choices and privacy requests</h2>
    <p>
      On a phone’s page, <strong>Stop collecting</strong> lets you choose a type of information, review what will be erased and delete it. In{" "}
      <strong>Settings</strong>, <strong>Download our family’s data</strong> gives you a copy, and <strong>Delete our family’s Belay</strong>{" "}
      removes the family’s live records and accounts for all its parents. Hand over enrolled phones first. A disconnected phone can keep enforcing
      the last rules it received.
    </p>
    <p>
      If you need my help or can’t sign in, ask for a private way to reach me by opening a project issue with just “Please provide a private contact
      for belaykids.com.” Leave out names, account details, phone information and the reason for your request.{" "}
      <a href="https://github.com/brooker-fam/belay/issues/new">Request private contact</a>
    </p>
  </article>
);

export const HostedTerms: FC = () => (
  <article>
    <h1>Terms for using belaykids.com</h1>
    <p>
      I’m Matt Brooker, the operator of belaykids.com. By creating a family account, you agree to these terms for the hosted service. The privacy
      notice explains what enrolling a phone sends to my server, what I can read, and how to delete your family’s records.{" "}
      <a href="/privacy">Privacy at belaykids.com</a>
    </p>
    <h2>Managing a family</h2>
    <p>
      Create a family account only if you are an adult authorized to manage the child’s phone. Enroll only devices you have permission to manage.
      Explain to your child which rules and collection settings you have chosen and show them <strong>What your parent can see</strong> on the
      phone. Respect any limits on your authority to monitor a child or share information about them.
    </p>
    <p>
      Give each adult their own sign-in. An invitation to join as a parent grants management of every phone in that family, including access to
      family settings and deletion. For temporary help with selected phones, use <strong>Caregivers</strong> and choose the permissions and expiry.
      Send invitation links privately. Keep passwords, recovery keys, downloaded family records and other people’s information private.
    </p>
    <h2>Testing and availability</h2>
    <p>
      Belay is still being tested. Before relying on any rule, alert or notification, test it on the physical phone with your child. A phone or
      server can be offline, a notification can be delayed and an alert can miss something. Arrange a way for your child to reach a trusted person
      or emergency services directly.
    </p>
    <p>
      I may pause access for maintenance or to stop misuse that puts other families or the service at risk. You can stop using the service and
      download or delete your family’s records in <strong>Settings</strong>. Before deleting the account, follow the guide to hand over any
      enrolled phones so they can be used independently. <a href="https://github.com/brooker-fam/belay/blob/main/docs/guide.md">Family guide</a>
    </p>
  </article>
);
