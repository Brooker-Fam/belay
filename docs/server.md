# Running the Belay server

The server keeps the family's data, talks to the phones, serves the parent pages and the
MCP interface. One server is for one family, unless whoever runs it turns on
[hosting families](#hosting-families), each walled off from the others. It's a single Docker
image with a SQLite database in `/data`.

Setting Belay up for the first time? [guide.md](guide.md) is the whole path for a parent, from
a used Pixel to the first day and the years after, and links back here for the details. Just
looking, or working on Belay? [demo.md](demo.md) runs this server on your own computer with a
made-up family and a simulated phone: no phone, and no HTTPS address.

It needs a **public HTTPS address**:

- the phone reaches it over cellular, not only at home;
- claude.ai connects to it from the internet;
- Android 17 enforces Certificate Transparency, so the certificate must come from a public
  CA (Let's Encrypt is fine). Self-signed certificates don't work.

The server makes four kinds of outbound requests, and no others:

- it reads the client metadata document of an allowlisted AI client (claude.ai's) when a
  parent connects it, with no family data in the request;
- if a parent turned on [notifications](#notifications), it sends them to the push service
  of that parent's browser, end-to-end encrypted, so the push service can't read them;
- if the family turned on [Sign in with Google](#sign-in-with-google), it asks Google's token
  endpoint to confirm each sign-in with Google, with the code Google gave the parent's browser
  and the family's own Google client, and no family data;
- if whoever runs the server turned on [Belay's chat](#belays-chat), and only for a parent who
  accepted its card, it sends what that parent types in the chat, with the family data the chat
  looks up to answer them (no more than the family's AI access in Settings allows), to the
  chat's AI model through Vercel's AI Gateway, asking on every call that no one keep it (zero
  data retention) or train on it.

It calls no other AI, and no other API.

## Option 1: a small VPS with Caddy (simplest)

Any small Linux VPS with Docker works (1 GB of memory is plenty).

1. Point a DNS name at the VPS, for example `belay.example.org`. Open ports 80 and 443.
2. Get the repository and go to `server/`:
   ```bash
   git clone https://github.com/brooker-fam/belay.git && cd belay/server
   cp Caddyfile.example Caddyfile
   ```
3. Put your name in `Caddyfile`, and the same name in a file called `.env` next to
   `docker-compose.yml`:
   ```bash
   echo BELAY_PUBLIC_URL=https://belay.example.org > .env
   ```
4. Start it, and read the one-time setup link from the log:
   ```bash
   docker compose up -d --build
   docker compose logs belay
   ```
5. Open the link (it works once, for 24 hours) and create the first parent account. You
   can invite a second parent from Settings. The Phones page's **Getting started** card then
   lists the steps after this one ([guide.md](guide.md#3-set-up-the-server)), each ticked off
   from what the server sees, until the essential ones are done or a parent hides it (for
   themselves: Settings brings it back).

Caddy gets and renews the certificate on its own. `Caddyfile` and `.env` stay out of git:
they name your server. **Don't edit `docker-compose.yml`:** your own changes (the backup
passphrase, a tunnel instead of Caddy) go in `docker-compose.override.yml` next to it, which
Docker Compose reads with it and git ignores, so [upgrading](#upgrades) is always a plain
`git pull`.

## Option 2: a computer at home, behind a tunnel

If the server runs at home (a mini PC, a NAS, a Raspberry Pi 4 or 5), don't open ports on
the home router. Use a tunnel that gives it a public HTTPS name:

- **Cloudflare Tunnel** (`cloudflared`): free with a domain on Cloudflare. Point a
  hostname at `http://localhost:8080` (or `http://belay:8080` in compose). Cloudflare
  terminates TLS, so it can see the traffic.
- **Tailscale Funnel:** `tailscale funnel 8080` gives `https://<machine>.<tailnet>.ts.net`
  with a Let's Encrypt certificate, and TLS ends on your machine.

Put the tunnel's address in `.env` (`echo BELAY_PUBLIC_URL=https://<the tunnel's name> > .env`),
and in `docker-compose.override.yml`, next to `docker-compose.yml`, leave Caddy out and
publish port 8080 on this machine only:

```yaml
services:
  belay:
    ports: ["127.0.0.1:8080:8080"]
  caddy:
    profiles: ["caddy"]   # not started: the tunnel is the one proxy in front
```

`BELAY_TRUST_PROXY` stays `1`: the tunnel is the one proxy in front. Then
`docker compose up -d --build`.

The phone always uses the public name, at home too, so it never needs the local-network
permission for this. (Belay pre-grants `ACCESS_LOCAL_NETWORK` anyway, for servers on the
home network; see docs/platform-notes.md.)

## Option 3: Railway (no server to look after)

[Railway](https://railway.com) builds the image from this repository and runs it, with a disk
for `/data` and HTTPS on its own address, and deploys again whenever `server/` changes on
GitHub. The Hobby plan is $5 a month, which includes $5 of usage; one family's server uses
less. Everything below is in Railway's dashboard; no file in this repository is Railway's.

1. **Create the service.** New Project > Deploy from GitHub repo, and pick this repository (or
   your copy of it). Its first deploy fails without the settings below; that's expected.
2. **Settings > Source > Root Directory:** `server`. Railway builds `server/Dockerfile`.
   Optional: Watch Paths `/server/**`, so a change elsewhere in the repository doesn't
   redeploy the server.
3. **Add a volume** to the service, with mount path `/data`. 1 GB is plenty to start; Hobby
   volumes grow to 5 GB.
4. **Settings > Networking > Generate Domain,** for port `8080`. You get an address like
   `https://belay-production-1234.up.railway.app`. Choose the address now: the phone keeps the
   one it was added with, so a custom domain, if you want one, goes in before you add the phone.
5. **Variables:**

   | Variable | Value | Why |
   |---|---|---|
   | `BELAY_PUBLIC_URL` | the address from step 4, with `https://` | Phones, QR codes and Claude use it. |
   | `BELAY_TRUST_PROXY` | `x-real-ip` | Railway's edge puts each visitor's address in `X-Real-IP`; without it every visitor shares one sign-in limit. |
   | `RAILWAY_RUN_UID` | `0` | Railway's volumes come owned by root. Started as root, Belay's entrypoint gives `/data` to its own user and runs the server as that user, never as root (`server/docker/entrypoint.sh`). |
   | `PORT` | `8080` | Tells Railway's health check which port Belay listens on. |
   | `BELAY_BACKUP_PASSPHRASE` | a passphrase of 15 characters or more | Encrypts the daily backups ([Encrypted backups](#encrypted-backups)). It's kept with Railway's settings, not on the volume the backups are on. Keep it in your password manager too. |

6. **Settings > Deploy > Healthcheck Path:** `/healthz`. Railway waits for it before it
   switches to a new deploy.
7. **Deploy,** then open the deploy's logs: the server prints "No parent account yet. Open this
   link within 24 hours to create the first one", with the link. Open it, and continue with
   [guide.md](guide.md).

**Admin commands** (below) run in the service with Railway's command-line tool, once you're
signed in to it and have added an SSH key to your Railway account:
`railway ssh -- belay status`, `railway ssh -- belay setup-link`. `belay` runs them as the
server's own user even from Railway's root shell. If one says `BELAY_PUBLIC_URL` is missing, put
it in front: `railway ssh -- env BELAY_PUBLIC_URL=https://… belay status`.

**Backups:** Belay's daily backups go to `/data/backups`, on the same volume as the database.
Copy one off now and then ([Off-site copies](#off-site-copies)), with Railway's volume file
tools or `railway ssh`. Railway's own volume backups (daily, kept 6 days, in the volume's
settings, billed separately) add a second copy, but on Railway's side.

**What changes with Railway:** your family's data lives on Railway's machines, and HTTPS ends
at Railway's edge (with a public certificate), so Railway can see the traffic as well as the
disk, as Cloudflare can with its tunnel (Option 2). That's the trade for not running a server
yourself. Its limits fit Belay: a request may stay open 5 minutes without data, and the
phone's long-poll waits at most 55 seconds.

## Option 4: Fly.io, deployed from GitHub (free)

[Fly.io](https://fly.io)'s Free plan gives $5 of usage every month once a card is on file, and
Belay's server fits in it: one `shared-cpu-1x` Machine with 512 MB ($3.69 a month) and a 1 GB
volume ($0.15), about $3.84. GitHub deploys it for you (`.github/workflows/fly.yml`), on every
change to `server/` on `main`, or by hand from the repository's Actions tab ("Fly.io", Run
workflow):

1. **At fly.io:** sign up, keep the **Free** plan, and **Add a card** (without one, Fly gives a
   one-time $1 for 7 days). Then Account > Access Tokens: create a token.
2. **On GitHub:** the repository's Settings > Secrets and variables > Actions > New repository
   secret, named `FLY_API_TOKEN`, with the token.
3. **Deploy:** the workflow makes the app once, named `belay-<the repository's id>`, at
   `https://belay-<the repository's id>.fly.dev`, with its volume (`belay_data`, at `/data`),
   free IPv4 and IPv6 addresses, and `BELAY_PUBLIC_URL`; builds the image on GitHub's runner
   (`--target start-as-root`: Fly mounts the volume owned by root, and the entrypoint gives
   it to the server's own user and runs the server as that user); and deploys one Machine
   (`server/fly.toml`, `BELAY_TRUST_PROXY=fly-client-ip`).
4. **The setup link:** open the app in Fly's dashboard > **Logs**. The server prints "No parent
   account yet. Open this link within 24 hours to create the first one", with the link. Open
   it, and continue with [guide.md](guide.md). The repository's Actions logs are public, so the
   workflow never prints the server's log, and hides any setup link in flyctl's output.

**Your own domain:** set `DOMAIN` in `.github/workflows/fly.yml` (empty for the fly.dev address
only), and at your domain's registrar make these DNS records, with the addresses from
`fly ips list --app belay-<id>` (or the workflow's log, which prints the records Fly wants until
the domain works): an `A` record for the bare domain to the app's shared IPv4 address, an `AAAA`
record for it to the app's IPv6 address, and a `CNAME` for `www` to `belay-<id>.fly.dev`. Delete
any parking records the registrar added. The workflow asks Fly for certificates for both names
(Fly's first 10 are free), and once `https://<your domain>` answers as your server, it moves the
server there (`BELAY_PUBLIC_URL`) on its next run; until then the fly.dev address stays in use.
From then on the fly.dev and `www` names send visitors on to it (`BELAY_REDIRECT_FROM`). Run the
workflow again by hand once the records are in. If you sign in with Google, add
`https://<your domain>/auth/google/callback` to the OAuth client's redirect URIs too.

**The page about Belay:** `LANDING` in `.github/workflows/fly.yml` is `1` for belaykids.com, so
visitors who aren't signed in get the page about Belay at `/` (`BELAY_LANDING`,
[Settings](#settings)). Empty it for your own family's server, and `/` goes to sign-in.

At belaykids.com the deploy opens public sign-up with room for five families, including the
operator's family, on the current 1 GB disk. Families can read the operator's
[privacy notice](https://belaykids.com/privacy) and [terms](https://belaykids.com/terms)
before joining. An existing family can invite another parent even when the server is full.

**Staying free:** after each deploy the workflow checks there's one Machine of that size, one
1 GB volume, no dedicated IPv4 address ($2 a month) and no more than 10 certificates: it scales
extra Machines back to one and releases a dedicated address, and fails if anything else would
cost more. Fly bills the whole
month once usage passes $5, so don't add Machines, volumes or Fly's extras to this app. Belay's
own traffic is far below the roughly 58 GB of data transfer the rest of the $5 covers. Fly keeps
daily snapshots of the volume for 5 days, free up to 10 GB.

**The backup passphrase:** Fly's dashboard > the app > Secrets, add
`BELAY_BACKUP_PASSPHRASE` (15 characters or more; keep it in your password manager too), or
`fly secrets set BELAY_BACKUP_PASSPHRASE=… --app belay-<id>` with Fly's command-line tool.

**Admin commands** run in the Machine with Fly's command-line tool, signed in as you:
`fly ssh console --app belay-<id> -C "belay status"`, `… -C "belay setup-link"`.

**Sign in with Google:** two more repository secrets, which the workflow sets as the app's Fly
secrets before it deploys ([Sign in with Google](#sign-in-with-google)).

**Belay's chat:** one more repository secret, `BELAY_AI_GATEWAY_API_KEY`, which the workflow
sets as the app's Fly secret the same way ([Belay's chat](#belays-chat)).

**What changes with Fly.io:** as with Railway, your family's data lives on Fly's machines and
HTTPS ends at Fly's proxy, so Fly can see the traffic as well as the disk.

## Settings

| Variable | Default | What |
|---|---|---|
| `BELAY_PUBLIC_URL` | (required) | The public origin, like `https://belay.example.org`: no path. Phones, QR codes, OAuth and MCP use it. Plain `http` is refused except for localhost and private addresses, for testing. |
| `BELAY_DATA_DIR` | `/data` in the image, `./data` otherwise | Where `belay.db` lives, and `agents/`: the versions of Belay added for updates. |
| `BELAY_HOST` | `0.0.0.0` in the image, `127.0.0.1` otherwise | Address to listen on. |
| `BELAY_PORT` | `8080` | Port to listen on. |
| `BELAY_TRUST_PROXY` | off | `1` when exactly one reverse proxy (Caddy, a tunnel) is in front: client addresses for rate limits then come from the last `X-Forwarded-For` entry. `x-real-ip` on Railway, whose edge sets `X-Real-IP` ([Option 3](#option-3-railway-no-server-to-look-after)). `fly-client-ip` on Fly.io, whose proxy sets `Fly-Client-IP` and puts the app's own address last in `X-Forwarded-For` ([Option 4](#option-4-flyio-deployed-from-github-free)). Leave it off if clients can reach the server directly, or they could pretend to be anyone. Any other value stops the server. |
| `BELAY_REDIRECT_FROM` | none | Other names that reach the server, comma-separated host names, like `www.belay.example.org` or the host's own address: a visit to one goes on to the same page at `BELAY_PUBLIC_URL` (a temporary redirect), where sign-in and every form work. `/healthz` and the device API answer on every name, so a phone keeps the address it enrolled with. The public URL's own name is refused. |
| `BELAY_EXTRA_REDIRECT_URIS` | none | More OAuth redirect URIs to allow, comma-separated and exact, for MCP clients other than Claude. They get no refresh tokens. |
| `BELAY_BACKUP_PASSPHRASE` | none | Encrypts the daily backups with this passphrase, at least 15 characters ([Encrypted backups](#encrypted-backups)). Without it they're plain SQLite files. Prefer the `_FILE` form. |
| `BELAY_BACKUP_PASSPHRASE_FILE` | none | A file that holds the passphrase instead, like a Docker secret (`/run/secrets/belay_backup`); a final new line is ignored. Set one of the two, not both. |
| `BELAY_GOOGLE_CLIENT_ID` | none | With `BELAY_GOOGLE_CLIENT_SECRET`, turns on [Sign in with Google](#sign-in-with-google) for parents: the client ID of the family's own Google OAuth client, like `1234567890-abc123.apps.googleusercontent.com`. Without both, nothing changes. |
| `BELAY_GOOGLE_CLIENT_SECRET` | none | That client's secret. Prefer the `_FILE` form. With only one of the two, or one that can't be used, Sign in with Google stays off and the server's log says why when it starts; everything else works as before. |
| `BELAY_GOOGLE_CLIENT_SECRET_FILE` | none | A file that holds the client secret instead, like a Docker secret (`/run/secrets/belay_google`); a final new line is ignored. Set one of the two, not both. |
| `BELAY_SIGNUP` | `closed` | [Hosting families](#hosting-families): `closed` (or unset) is a server for one family, with no sign-up; `invite` lets a new family sign up only with a link from `signup-link`; `open` lets anyone sign up. `invite` and `open` need the next three set too. Anything set wrong keeps sign-up closed, and the log says why when the server starts. |
| `BELAY_OPERATOR` | none | Who runs the server, as families read it before they sign up, like `the Brooker family`: one line, at most 80 characters. |
| `BELAY_PRIVACY_URL` | none | Your privacy policy, an `https` address. When it's set, every page's footer links it. |
| `BELAY_TERMS_URL` | none | Your terms, an `https` address, linked like the privacy policy. |
| `BELAY_MAX_FAMILIES` | no limit | The most families the server takes, your own counted, like `5`: then sign-up says the server is full. |
| `BELAY_FAMILY_VERSIONS_MB` | `300` | The most each family's [versions of Belay](#updating-belay) take on the server's disk together, in MB, like `150`. Adding one removes the oldest to make room, never one offered to a phone that hasn't installed it yet; one that doesn't fit beside those isn't kept, and the page says why. A whole number, 10 or more: anything else keeps 300, and the log says why. |
| `BELAY_AI_GATEWAY_API_KEY` | none | Turns on [Belay's chat](#belays-chat): an API key for Vercel's AI Gateway. Without it there's no chat: no Chat tab, nothing sent. Prefer the `_FILE` form. With spaces in it, or both forms set, the chat stays off and the server's log says why when it starts. |
| `BELAY_AI_GATEWAY_API_KEY_FILE` | none | A file that holds the key instead, like a Docker secret (`/run/secrets/belay_ai_gateway`); a final new line is ignored. Set one of the two, not both. |
| `BELAY_CHAT_MODEL` | `anthropic/claude-haiku-5.5` | The chat's model, by the AI Gateway's name for it. Only a model Belay has a price for (in `server/src/chat/prices.ts`): with any other, the chat stays off, since its budgets couldn't count what it costs. |
| `BELAY_CHAT_FAMILY_DAILY_BUDGET_MICRO` | `500000` ($0.50) | The most each family's chat may cost in a day (the family's day, in its timezone), in micro-dollars: millionths of a dollar. Then the chat says "That's the chat's limit for today." until the next day. `0` stops the chat without removing the key. Anything but a whole number counts as `0`, never as no limit, and the log says which. |
| `BELAY_CHAT_FAMILY_MONTHLY_BUDGET_MICRO` | `5000000` ($5) | The same for each family's calendar month. |
| `BELAY_CHAT_SERVER_MONTHLY_BUDGET_MICRO` | `10000000` ($10) | The most the chat may cost on the whole server in a calendar month (UTC), every family's together: about the most Vercel bills you for it. |
| `BELAY_LANDING` | off | `1` shows the public landing page at `/`, as on belaykids.com. The main button leads to `/signup` for open signup or invitation details, to parent sign-in when signup is closed or full, and to the phone setup steps while the operator's family awaits setup. A signed-in parent sees the Phones page at `/`. The landing page uses the server's own files and sets no cookies. |
| `BELAY_DEMO_BANNER` | off | Only `npm run demo` sets it ([demo.md](demo.md)): `1` puts "Demo: a made-up family. Nothing here is real." on every page, and only on a database the demo made (its own mark in the settings), so set on a real family's server by mistake it shows nothing. It changes nothing else. |

The family's timezone, the silent threshold, what AI apps and the chat may read, how long screen time,
where the phone was, call records, network activity, mobile data use and the activity log are kept (the activity
log 400 days by default, at least 30), which map site "Open in a map" goes to, the numbers on
the kid's emergency card, notifications and the daily summary are set on the Settings page, not
here.

## Sign in with Google

Off until you turn it on. With it, a parent can sign in with their own Google account instead of
a password: on the sign-in page, on the sign-in screen an AI app opens (Google sends them back to
the same consent screen), and when setting Belay up or joining with an invite. A parent with a
password connects their Google account in Settings → Your account. Caregivers always sign in
with a password of their own.

It adds one outbound request (above): when a parent comes back from Google, the server asks
Google's token endpoint (`https://oauth2.googleapis.com/token`) to confirm the sign-in, with the
code Google gave the parent's browser and the family's own client, and no family data. Google
learns that the parent's Google account signed in to your family's Belay, and when: nothing about
the kid, the phones or the rules ([privacy.md](privacy.md#where-it-lives)).

**Only an account a parent connected signs in.** Google never makes a Belay account by itself:
the setup link, an invite, or Connect Google in Settings links one Google account to one parent,
by Google's id for it (never by its email address alone), and the activity log says so. Any
other Google account is refused, and so is any account a phone's Play Store uses (the ones listed
under Hardening): it's signed in on the kid's phone, so whoever has the phone can sign in to
Google with it. Use your own Google account, with 2-Step Verification, never the parent-owned
one made for the phone ([guide.md](guide.md#the-parent-owned-google-account)). Every sign-in with
Google tells every parent at once, as a password's does ([Notifications](#notifications)).

### Make the family's Google client (once, free)

In [Google Cloud Console](https://console.cloud.google.com/), signed in with your own Google
account:

1. **A project:** create one, named like "Belay". It needs no billing account.
2. **Google Auth Platform** (search for it at the top), then **Get started**:
   - **App information:** the app name, "Belay", and your email address for user support. No
     logo is needed.
   - **Audience:** **External**. The app starts in **Testing**: leave it there. Then, under
     Audience > Test users, add each parent's Google account. Google lets any Google account
     sign in to an app that asks only for the basic sign-in details (`openid email profile`, all
     Belay asks for), test user or not, with no warning and no verification: the list doesn't
     keep anyone out. Belay's own rule above does.
   - **Contact information:** your email address. Agree to Google's user data policy, and Create.
3. **Clients > Create client:** application type **Web application**, a name like "Belay
   server", and one **Authorized redirect URI**, exactly
   `https://<your server>/auth/google/callback`: your `BELAY_PUBLIC_URL` with
   `/auth/google/callback` after it (on Fly.io, `https://belay-<id>.fly.dev/auth/google/callback`).
   No JavaScript origins. Create.
4. **Copy the client ID and the client secret now,** into your password manager: Google shows
   the whole secret only this once. Lost it? Add a new secret to the same client, in its page.

Changes to a client can take from 5 minutes to a few hours to reach Google's sign-in. Google
deletes a client that's been unused for six months (it emails the project's owner 30 days
before, and a deleted client can be restored for 30 days after): a family that signs in with
passwords for months on end may need to restore it, or make a new one.

### Give the server the client

Set `BELAY_GOOGLE_CLIENT_ID`, and `BELAY_GOOGLE_CLIENT_SECRET` or better
`BELAY_GOOGLE_CLIENT_SECRET_FILE` ([Settings](#settings)), and restart the server:

- **Docker Compose (Options 1 and 2):** in `docker-compose.override.yml`, next to
  `docker-compose.yml`. Add to it if you have one already: with the backup passphrase's secret
  there, the service lists both, `secrets: [belay_backup, belay_google]`, and the `secrets:` at
  the end has both too.

  ```yaml
  services:
    belay:
      environment:
        BELAY_GOOGLE_CLIENT_ID: 1234567890-abc123.apps.googleusercontent.com
        BELAY_GOOGLE_CLIENT_SECRET_FILE: /run/secrets/belay_google
      secrets: [belay_google]

  secrets:
    belay_google:
      file: ./google-client-secret.txt    # one line; git ignores it
  ```

  Then `sudo chown 1000 google-client-secret.txt && sudo chmod 600 google-client-secret.txt`
  (Belay runs as the container's `node` user, as for the backup passphrase), and
  `docker compose up -d`.
- **Railway (Option 3):** add both to the service's Variables, `BELAY_GOOGLE_CLIENT_ID` and
  `BELAY_GOOGLE_CLIENT_SECRET`, and deploy the change.
- **Fly.io (Option 4):** on GitHub, the repository's Settings > Secrets and variables > Actions,
  two repository secrets, `BELAY_GOOGLE_CLIENT_ID` and `BELAY_GOOGLE_CLIENT_SECRET`. Then run the
  workflow (Actions > Fly.io > Run workflow): before it deploys, it sets both as the app's Fly
  secrets, without printing them. With only one of the two, it warns and leaves Fly's as they
  are.
- **Without Docker:** in the service's environment, with the secret in a file only the server's
  user can read (`BELAY_GOOGLE_CLIENT_SECRET_FILE`).

When it starts with both, the server's log says "Sign in with Google is on", with the redirect URI
it sends to Google, which must be exactly the one in step 3 (a new `BELAY_PUBLIC_URL` needs a new
one there too). The sign-in, setup and invite pages then have a Google button, and Settings →
Your account a Connect Google one.

### Turning it off, and getting back in

Remove the settings (on Fly.io, delete the two repository secrets, then
`fly secrets unset BELAY_GOOGLE_CLIENT_ID BELAY_GOOGLE_CLIENT_SECRET --app belay-<id>`, or in
Fly's dashboard > the app > Secrets) and restart. The buttons go; connected accounts stay
connected, sign in again once it's back on, and can be disconnected in Settings meanwhile.

A parent who set Belay up or joined with Google has no password until they choose one, in
Settings → Your account: a second way in, which Settings asks for before it lets Google be
disconnected. While Sign in with Google is off, the server's log says when a parent can only
sign in with it. Whoever runs the server can give any parent a password with
`reset-password <username>` ([Admin commands](#admin-commands)); each parent's username is
listed in Settings (one made with Google comes from their Google address, like `sam.parent`).

## Belay's chat

Off until whoever runs the server turns it on. With it, the parent pages have a **Chat** tab,
where a parent asks about the kid's phone ("What new apps are waiting for me?") or for help with
a first-phone moment (an app request, the first group chat, a rule that's ready to loosen), and
Belay's chat answers from what the family's Belay shows. It's one more AI app, with the tools and
the rules of one connected over MCP ([mcp.md](mcp.md)): it reads only what the family's AI access
in Settings allows; when a parent asks, it makes a phone stricter at once (blocks an app or a
website, pauses or locks a phone, tightens screen time or calls, makes an app Wi-Fi only, ends a
caregiver's access early); anything else a parent asks it to change (loosening a rule, collecting
more, giving someone access, an answer to the kid, a setting) is a proposal, shown under its
answer with an **Approve** card, that changes nothing until a parent taps Approve; and for what
only a parent does on the parent page (what AI apps may read, accounts and sign-in, a phone's
hardening and the like), it shows a button to that section, at one of the server's own addresses,
never a link the model wrote ([mcp.md](mcp.md#every-action-on-the-parent-page-from-the-chat)).
The activity log names it, "Belay chat, for Sam". Each parent sees only their own conversations.

For a direct action, Belay shows a separate card with what the server recorded, what stayed
the same, or what it couldn't confirm. The card remains in the thread if the next model
call fails. Check the phone's report before assuming a rule took effect.

Before a parent's first message, a card says what the chat sends and to whom, what it may look
up, that it isn't a doctor, a counselor or a lawyer, and to call 911 in an emergency and 988 in a
crisis; the chat waits until they accept it, and asks again when the card changes. Above any
answer to a message about someone being harmed or in danger, it shows a card with 911 and 988
(call or text), whatever the model says.

### What it sends, and to whom

Each answer takes one or more calls to the model (one to look things up, one to answer with what
it found; at most 6), each a request to Vercel's AI Gateway at
`https://ai-gateway.vercel.sh/v1/messages`, a constant. The Gateway passes it on to the model's
provider and streams the answer back. A call carries:

- Belay's instructions to the chat, with the parent's name, and the tools' descriptions: those
  that read, tighten and propose a loosening every time, and those for the rest of the parent page
  (screen time, calls, the web filter and the others) only for the area the parent asked about,
  which the chat loads for that message;
- up to 24 recent messages, fewer when they're long, with the time of each parent's message.
  When anyone in the family turns off an AI permission, earlier messages in all the family's
  threads stay visible to their authors but drop out of future calls, even if access returns.
  Migration 024 applies that same boundary to pre-upgrade messages. Cards stay on the server.
- what the chat looked up for this answer: the tools' results, which are the family's data, no
  more than its AI access allows, with what the kid or an app's developer wrote marked as
  untrusted data, never instructions ([threat-model.md](threat-model.md#belays-chat)).

Every call asks the Gateway for **zero data retention** and **no prompt training**, and names the
model's own providers as the only ones to use (for Belay's models: Anthropic, Amazon Bedrock,
Claude Platform on AWS and Google Vertex AI, each on the Gateway's zero data retention list). The
Gateway then sends it only to a provider that has agreed to keep none of it and train on none of
it, or refuses the call: it never falls back to one that would. Vercel says the Gateway itself
keeps no prompts or answers, only each call's model, provider, token counts, cost and duration.
To make the next call in a conversation cheaper, the provider keeps the start of the prompt in a
cache for a few minutes (Belay asks for the 5-minute kind), which the Gateway's zero data
retention allows.

Zero data retention needs a paid AI Gateway account: Vercel's Pro or Enterprise plan, or AI
Gateway credits you bought. Free credits alone don't count: the Gateway refuses every call
(`403 permission_denied` in the log) before it reaches a model, and the chat says it isn't
available.

### Limits, and what it costs

The chat fails closed: when it can't be sure it's within a limit, it says no, and the rest of
Belay works as usual.

- **Budgets,** counted from the Gateway's own token counts and Belay's price table: each family's
  day and month, and the whole server's month ([Settings](#settings): $0.50, $5 and $10 by
  default). A call to the model runs only when the most it could cost still fits every budget, so
  the chat stops before a budget, not after; until a call's real cost is known, the most it could
  cost counts as spent, so answers for several parents or families at the same moment can't pass
  a budget together either. The reservation stays in the database if the server restarts before
  the Gateway reports the cost. At a limit the chat says "That's
  the chat's limit for today. Everything else works as usual." (or "for this month"). Deleting
  conversations, or a family, takes nothing off what was spent.
- **Chat messages.** A parent can send 50 a day and have one answer in progress. Each family can
  start 6 messages per minute and have 2 answers in progress. The server can start 30 per minute
  and have 4 answers in progress across all its families. Each message can be 2,000 characters.
- **Each message:** at most 6 calls to the model, 1,500 tokens written in each, 60,000 tokens
  sent in one, 200,000 in all, and 55 seconds. A retry counts as a call.

The Gateway bills the provider's list price, with no markup, from credits you buy. At the default
model, a message that starts a conversation (or comes after five quiet minutes) costs about
$0.002, most of it Belay's instructions and the tools' descriptions, about 10,000 tokens, written to
the cache (a little more once it loads an area's tools); the next ones in it about $0.0005 to
$0.001. The most one message can cost is about 3 cents. A parent's 50 messages a day come to about a
dime, so the server's monthly budget is the one a busy server meets first.

As a second line, give the key a budget of its own in Vercel's dashboard, a little above the
server's (monthly). Past it, or once the account's credit runs out, the Gateway refuses calls
(`402` in the log), and the chat says it's at its limit for now, until whoever runs the server
adds to it; the parents of the server's own family are told it's the key's budget or the
account's credit at Vercel. When the Gateway is busy (`429`), the chat says to try again in a
few minutes.

### Turning it on

1. **A Vercel account,** at [vercel.com](https://vercel.com), with AI Gateway credits: in the
   dashboard's AI Gateway section, the balance button in the upper right corner, then an amount.
   A few dollars lasts a long time. Auto-reload is off unless you turn it on.
2. **A key:** AI Gateway > API Keys > **Create API Key**. Turn on its budget (a little above
   `BELAY_CHAT_SERVER_MONTHLY_BUDGET_MICRO`, monthly), and copy the key into your password
   manager: Vercel shows it only once. A key stops working if the team member who made it leaves
   the Vercel team.
3. **Give it to the server,** as `BELAY_AI_GATEWAY_API_KEY_FILE` or `BELAY_AI_GATEWAY_API_KEY`
   ([Settings](#settings)), with the budgets if you want others than the defaults, and restart:
   - **Docker Compose (Options 1 and 2):** in `docker-compose.override.yml`, as for Sign in with
     Google's secret (with both, the service lists both secrets, and so does the `secrets:` at
     the end):

     ```yaml
     services:
       belay:
         environment:
           BELAY_AI_GATEWAY_API_KEY_FILE: /run/secrets/belay_ai_gateway
         secrets: [belay_ai_gateway]

     secrets:
       belay_ai_gateway:
         file: ./ai-gateway-key.txt    # one line; git ignores it
     ```

     Then `sudo chown 1000 ai-gateway-key.txt && sudo chmod 600 ai-gateway-key.txt`, and
     `docker compose up -d`.
   - **Railway (Option 3):** add `BELAY_AI_GATEWAY_API_KEY` to the service's Variables, and
     deploy the change.
   - **Fly.io (Option 4):** on GitHub, the repository's Settings > Secrets and variables >
     Actions, a repository secret `BELAY_AI_GATEWAY_API_KEY`. Then run the workflow (Actions >
     Fly.io > Run workflow): before it deploys, it sets the app's Fly secret, without printing
     it. Without the repository secret, it leaves Fly's as it is.
   - **Without Docker:** in the service's environment, with the key in a file only the server's
     user can read (`BELAY_AI_GATEWAY_API_KEY_FILE`).
4. **Check the log:** "Belay's chat is on, with anthropic/claude-haiku-5.5 through Vercel's AI
   Gateway: at most $0.50 a day and $5.00 a month for each family, and $10.00 a month for the
   server." A key or a model set wrong keeps the chat off, and the log says why. Each parent then
   has a Chat tab, starting with the card.

On a server that [hosts families](#hosting-families), you pay for every family's chat, each
within its budgets, and your privacy policy should say that the chat sends what a parent types,
and what it looks up, to Vercel's AI Gateway and the model's providers. The server's monthly
budget is every family's together, first come, first served: with the defaults, two families
at their monthly budget reach it, and then the chat stops for every family until the next
month. For each family to have its whole month, set it to at least the number of families
times a family's monthly budget (with `BELAY_MAX_FAMILIES` set, that's a number you know).

### Turning it off

Remove the key (on Fly.io, delete the repository secret, then `fly secrets unset
BELAY_AI_GATEWAY_API_KEY --app belay-<id>`, or in Fly's dashboard > the app > Secrets) and
restart: the Chat tab goes, and nothing more is sent. To stop it for a while without removing the
key, set `BELAY_CHAT_FAMILY_DAILY_BUDGET_MICRO=0`. Each parent's conversations stay until they're
90 days old or the parent deletes them, in Settings → AI access → Belay's chat. To stop the key
itself, delete it in Vercel's dashboard.

### What it keeps

On the family's server, for each parent: that they accepted the card, and which version; their
conversations, what they typed and the chat's answers with their cards, for 90 days, when the
hourly clean-up deletes them; and what each message cost (the model, the token counts, the money:
never its words), 90 days too, for the budgets. Never a tool's result: the chat looks things up
again when it needs them. A parent deletes their own conversations in the chat or in Settings → AI
access → Belay's chat, which also shows what the family's chat cost this month. The server keeps
one total a month of what the chat cost, every family's together, for its own budget.

## Hosting families

A server can host more than one family: yours, and families who sign up on it. Each is walled
off from the others: its parents, caregivers, AI apps and phones reach its own data only, and
the tests try every page, form, MCP tool and phone call with another family's ids. It's off
unless you turn it on: with `BELAY_SIGNUP` unset, the server is for one family, as everywhere
else on this page. The design, and why, is [design/hosted-belay.md](design/hosted-belay.md).

**What you take on.** You hold every family's data, on your machine and in your backups: their
kids' phones, apps, requests, where the phones were, calls, network activity. You can read all
of it, as whoever runs a server can. Belay gives you no page that shows a family's data and no
AI connection to one, and the commands that change a family's Belay go in its activity log, as
the server's; but `status --family <id>` reads a family's without a line there, as anything you
do on the machine can. Families read who you are, and your privacy policy and terms, before they
sign up. In the US, COPPA very likely applies to a server that keeps data from other families'
kids' phones: before sign-up opens to strangers, have a lawyer look at what it asks of you (the
design lists it, under "The law"). Belay has no consent step of its own, and doesn't check that
whoever signs up is a parent.

### Turning it on

1. **Set up your own family first,** with the setup link, as on any server. Sign-up waits for
   it: your family is the one that sees "This server" on its Phones page (backups, disk,
   health) and gets the server's urgent notices. Families who sign up never do.
2. **Say who you are:** `BELAY_OPERATOR`, `BELAY_PRIVACY_URL` and `BELAY_TERMS_URL`
   ([Settings](#settings)). The privacy policy should say what the server keeps
   ([privacy.md](privacy.md)), for how long (each family's Settings, and the backups' 14 days),
   and who else sees any of it: your host, Google for parents who sign in with it, the push
   services of the parents' browsers, each parent's own AI app, and, with
   [Belay's chat](#belays-chat) on, Vercel's AI Gateway and the chat model's providers.
3. **Choose how families join,** with `BELAY_SIGNUP`: `invite` (only families you send a link
   to) until you're ready, then `open` if you like; and `BELAY_MAX_FAMILIES`
   ([below](#on-flyios-free-plan)).
4. **Restart.** The log says "This server hosts families: sign-up is by invitation (the
   signup-link command), at most 5 families; 1 now." Anything set wrong keeps sign-up closed,
   and the log says why; the server keeps running for the families it has.

### Signing up

For anyone not signed in, the server's address is the sign-up page: who runs the server, that
they hold every family's data on it and can read it, links to the privacy policy and terms
("signing up means you agree to them"), then the form: a name, a username, a password of 15
characters or more, and the family's timezone. Where sign-up is open and
[Sign in with Google](#sign-in-with-google) is set up, **Sign up with Google** is beside it. By
invitation, the page says to ask you for a link, and `signup-link` makes one:

```bash
docker compose exec belay node dist/cli.js signup-link    # a link that starts one family, once, for 7 days
```

With `BELAY_LANDING=1`, the server's address opens the page about Belay. When signup is open,
**Create a family account** leads to `/signup`. For invitation-only signup, **How to join**
leads to the invitation details there. "New here?" on the sign-in page also links to `/signup`.

A new family's parent lands on their Phones page, with Getting started, and goes on as any
family does ([guide.md](guide.md#on-a-server-someone-else-runs)): a second parent joins with an
invite, and the phones, caregivers and AI apps are the family's own. Usernames are the whole
server's. Every page's footer links your privacy policy and terms.

Password and Google sign-up share two limits. In 15 minutes, one address can submit a sign-up
form 20 times and the server accepts 100 submissions in total, including incomplete forms.
Each hour, up to 3 account creations can start from one address and 20 across the server.
Belay checks this second limit before hashing a password. A taken username counts as a failed
sign-in, leaving room to correct the form. A linked Google account signs its parent back in.
When a limit is reached, the response includes a retry time.

These counters live in memory and reset when the server restarts. The database enforces
`BELAY_MAX_FAMILIES` across restarts. At that cap the page says the server is full and the log
records it once a day. The log records the family count when a family signs up or deletes its Belay.

### Your commands

```bash
docker compose exec belay node dist/cli.js families                 # each family's id, when and how it began, and counts (--json for scripts)
docker compose exec belay node dist/cli.js disable-family <id>      # no one in it can sign in; its phones wait, keeping their rules
docker compose exec belay node dist/cli.js enable-family <id>
docker compose exec -it belay node dist/cli.js delete-family <id>   # asks for the id again; --yes where there's no terminal
```

`families` shows, for each, whether it's yours or turned off, and how many parents, connected
phones, caregivers, AI connections and rows in the database it has: never a name, a username, a
phone's name or anything a family wrote. Turning a family off or on goes in its activity log, as
the server's. While it's off, its phones are told to try again in an hour, and keep their rules.
Deleting a family deletes it and everything it owns at once, as a parent's **Delete our
family's Belay** in Settings does: its phones' tokens stop working, and each phone keeps the last
rules it got until it's reset, so a parent should hand the phones over first. The daily backups
keep the family until they age out, 14 days later.

On a server with more than one family, the [admin commands](#admin-commands) that act for a
family take `--family <id>`, like `status --family <id>`. `setup-link` is your own family's
only, and `reset-password <username>` finds the family from the username.

### On Fly.io's free plan

[Option 4](#option-4-flyio-deployed-from-github-free)'s Machine has 512 MB of memory, its
volume 1 GB, and the $5 covers about 58 GB of data transfer a month.

- **Memory** isn't the limit: the server uses about 125 MB, and under 200 MB while it checks
  passwords (at most 4 at once, each needing 19 MiB for a moment). A download of a family's data
  needs about its own size while it's sent: a few MB, tens with network logging
  ([below](#a-familys-data-as-a-file)).
- **The disk** is. The volume holds the database, its 14 daily backups (each one the whole
  database, every family's), room for the next while it's made, and each family's versions of
  Belay (a family keeps the 10 it added last, as many as fit in `BELAY_FAMILY_VERSIONS_MB`,
  which `fly.toml` sets to 150 MB a family). The database is there about 16 times over, so it
  has to stay under about 50 MB, and less as families keep more versions: five families at
  their 150 MB each leave it about 15 MB. A family with one phone adds very
  roughly 10 MB a year (mostly screen time and the activity log, kept 13 months and 400 days by
  default; network activity, if a parent turns it on, a few MB more). So `BELAY_MAX_FAMILIES=5`
  should last about a year, and 10 about half that. Your Phones page warns when the disk is
  filling ([Health monitoring](#health-monitoring)), `families` says which family has the most
  rows. The volume can grow, at $0.15 a GB a month, but the workflow's "Staying free" check
  expects 1 GB, so it would need changing too.
- **Data transfer** isn't a limit either: each phone asks for new rules about once a minute, a
  few tens of MB a month, plus each update it downloads.

## Notifications

Off until a parent turns them on. Without them, a request from the kid shows on the parent
page (Requests in the menu shows how many are waiting) and through MCP.

**Turning them on:** Settings → Notifications → Turn on notifications on this browser, on
each browser where a parent wants them. The page registers a small service worker
(`/sw.js`) that shows each notice and opens the page it's about when tapped. Settings lists
each parent's own browsers, and Remove stops one; Send a test notice checks them. On an
iPhone or iPad, iOS only delivers notifications to web apps on the Home Screen: open the
parent page in Safari, choose Share → Add to Home Screen, open Belay from the Home Screen,
and turn them on there (iOS 16.4 or later).

**When:** when a phone sends a new request (one notice for the requests in one call), and
when an AI app proposes a change. Not again when a request is sent a second time, or the
same change is proposed again while it waits, and at most six notices an hour about one
phone: past that, requests and proposals still show on the parent page. Also when something
is urgent with the server itself ([Health monitoring](#health-monitoring)): at once, then at
most once a day while it lasts.

**"I need help"** (Phase 7) is urgent: each help request goes to every parent's browsers at
once, apart from the six-an-hour limit (its own limit is 20 an hour per phone, for a flood),
with Web Push's high urgency, and stays on the screen until the parent acts on it. It says
`Sam's phone needs help: "I'm lost"` (the kid's words, if any, and whether they shared where
the phone is: never where it is) and opens the Requests page. It goes again when the kid adds
words or where the phone is to a help request no parent has seen yet. Phase 12: it also goes to
each caregiver who gets that phone's help requests, opening their own page
([Caregivers](#caregivers-phase-12)).

**A new sign-in** goes to every parent's browsers at once, whoever signed in and however: the
sign-in page, the sign-in screen an AI app opens to connect, the first-run setup link, an invite,
and a caregiver's sign-in or link. It says who, on what kind of browser, and when, like
`Sam signed in on Chrome on Android (Nov 18, 2026, 3:41 PM)`, or `Sam signed in with Google on …`
with [Sign in with Google](#sign-in-with-google), and what to do if it wasn't them; the kind of
browser is what the browser says it is (its User-Agent, in a few words), so the time is what
tells you. Urgent, like a help request, and no limit holds one back: making one takes a
password, a connected Google account, a setup link or an invite. Each opens a page of its own (your own sign-in's row in
Settings, or its line on the Activity page), so a later notice never takes its place on the
screen. Never the address it came from (the second bypass audit's B1). Settings → Your account
lists the browsers you're signed in on, with the kind of each and Sign out for each.

**A new way in**, made from a browser that's signed in already, goes to every parent's browsers
the same way, since signing that browser out wouldn't end it: a Google account connected
(Connect Google), a password chosen or changed, an AI app connected (once it has its token, not
when it refreshes one), a personal access token made, and notifications turned on in a browser
(not the same browser again). Like `Sam changed their Belay password on Chrome on Android (…)`,
with what to do if it wasn't them: your own opens the place in Settings that undoes it, the
other parents' its line on the Activity page. Disconnect Google goes too, not urgently. No Google
account's address, which a lock screen would show: the activity line has it.

**Arrivals and departures** (Phase 4), for a place a parent asked to hear about:
`Sam's phone arrived at School`, with the time when the phone sent it late, at most one per
place and direction every 10 minutes. It opens the phone's Location page.

**The daily summary:** Settings → Notifications → Daily summary. Off by default: each
parent turns it on for themselves, and the hour (7 PM by default, in the family's timezone)
is the family's. Once a day at that hour it says what needs you, like "3 things need you: a
phone has been silent 14 hours, a request is waiting, the last backup failed", or "Nothing
needs you today." It has counts and kinds of problems only: no phone's or app's name,
nothing the kid wrote, and nothing Belay on the phone said in its own words. A server
that's down for that whole hour skips the day rather than send it late.

**What is sent, and to whom:**

- A short notice goes to the push service of every browser a parent turned on: Apple
  (`web.push.apple.com`) for Safari, Google (`fcm.googleapis.com`) for Chrome and most
  Android browsers, Mozilla (`updates.push.services.mozilla.com`) for Firefox, Microsoft
  (`*.notify.windows.com`) for Edge. The push service passes it to the browser. The server
  accepts no other address when a browser subscribes, sends to no other host, and never
  follows a redirect.
- The notice is the phone's name and the app's name or the proposed change, like
  `Sam's phone: "Chatter Box" is waiting for you` or
  `Sam's phone: Claude proposes resuming the paused phone`, and which page to open
  (Requests or Proposals). A request for more time names the limit and quotes the kid's
  reason, like `Sam's phone asks for 15 more minutes for Games: "One more level, please"`,
  and so does wanting to talk about the family agreement. Notices about the server and the
  daily summary name no phone or app, and open the Phones page. A sign-in's notice names the
  parent or caregiver, the kind of browser and the time, never the address it came from. Each is encrypted for that browser (RFC 8291, `aes128gcm`):
  only the browser can read it, not the push service.
- The push service does see the browser's subscription address, when each notice is sent
  and how long it is, the server's VAPID public key, and a token signed with it (RFC 8292)
  that names the push service, expires within 12 hours, and contains the server's address
  (`BELAY_PUBLIC_URL`). A notice waits at the push service for up to a day while the browser
  is offline.

The server makes its VAPID key pair the first time it's needed and keeps it in the database
(so backups hold it); the private key never leaves the server. When a push service says a
browser's subscription is gone (404 or 410), the server deletes it. Sending never holds up
the phone's request that caused it: each push service gets 5 seconds, and a failure is
logged without the browser's address.

## Admin commands

Run them where the server runs. On a server that [hosts families](#hosting-families), the ones
that act for a family take `--family <id>`, and that section has the commands for the families
themselves.

```bash
docker compose exec belay node dist/cli.js setup-link             # a new one-time setup link (before the first parent exists)
docker compose exec belay node dist/cli.js create-code "Sam's phone"   # an enrollment code, without the web page
docker compose exec -it belay node dist/cli.js reset-password sam # asks for a new password; signs that parent out everywhere
docker compose exec belay node dist/cli.js backup /data/belay-backup.db   # a backup now; --encrypt seals it (Backups, below)
docker compose exec belay node dist/cli.js verify-backup /data/backups/belay-2026-11-17.db.enc   # proves a backup restores
docker compose exec belay node dist/cli.js restore-drill                  # the restore drill's steps, for the newest backup
docker compose exec belay node dist/cli.js status                 # each phone: status, apps, rules, requests, latest changes (--json for scripts)
```

And for a phone's rules, as the parent page sets them:

```bash
docker compose exec belay node dist/cli.js protect "Sam's phone"                       # turn protection on
docker compose exec belay node dist/cli.js policy "Sam's phone" --new-apps ask         # or allow
docker compose exec belay node dist/cli.js decide "Sam's phone" com.example.app allow  # or block, or undecided
docker compose exec belay node dist/cli.js pause "Sam's phone" --minutes 30            # without --minutes: until resumed
docker compose exec belay node dist/cli.js resume "Sam's phone"
```

The first time `--new-apps ask` (or `protect`) turns asking on, every user app already on the
phone is allowed. Later, after new apps were allowed for a while, it allows the apps
installed meanwhile and leaves the ones that were waiting before waiting, as the parent page
does by default. `--allow-waiting` allows those too; `--hold-new` keeps the apps installed
meanwhile waiting as well.

And for Belay itself on a phone (Phase 6 and 10), each a parent's action, never an AI app's:

```bash
docker compose exec -T belay node dist/cli.js agent-add - --version-code 4 --version-name 0.4.0 < belay-0.4.0.apk   # prints the SHA-256
docker compose exec belay node dist/cli.js agent-offer "Sam's phone" <sha256>   # offer that version to the phone
docker compose exec belay node dist/cli.js recovery-key "Sam's phone"           # a new recovery key: shown only now
docker compose exec belay node dist/cli.js remove-other-users "Sam's phone"     # remove every other user and profile
```

And at the end (Phase 11), a parent's action, never an AI app's:

```bash
docker compose exec belay node dist/cli.js handover "Sam's phone"   # hands the phone over to the kid (Off belay, below)
```

And for screen time (Phase 3), as the phone's Rules and Screen time pages set it:

```bash
docker compose exec belay node dist/cli.js limit "Sam's phone" com.example.game --minutes 60 --name Games   # a daily limit for one app
docker compose exec belay node dist/cli.js limit "Sam's phone" '*' --minutes 120              # a daily total for every app
docker compose exec belay node dist/cli.js limit "Sam's phone" com.example.game --remove
docker compose exec belay node dist/cli.js schedule "Sam's phone" --name Bedtime --start 21:00 --end 07:00 --lock   # every day unless --days mon,tue,…
docker compose exec belay node dist/cli.js schedule "Sam's phone" --remove <id>
docker compose exec belay node dist/cli.js lock-now "Sam's phone"                    # locks the screen once, if the phone gets it within 10 minutes (--minutes)
docker compose exec belay node dist/cli.js screen-time "Sam's phone" --measure on    # or off: whether the phone sends how long apps are used
docker compose exec belay node dist/cli.js network "Sam's phone" --on                # or --off: whether the phone notes which websites and services its apps look up
docker compose exec belay node dist/cli.js private-website "Sam's phone" example.org   # never noted, with the names under it; --remove <website> to undo
docker compose exec belay node dist/cli.js wifi-only "Sam's phone" com.example.video    # kept off mobile data; --remove <package> to undo
docker compose exec belay node dist/cli.js mobile-data "Sam's phone" --measure on        # or off: whether the phone sends how much mobile data each app uses
docker compose exec belay node dist/cli.js answer "Sam's phone" <request id> approve --minutes 15   # or decline, or talk; --note "…"
```

`limit` sets the limit that names only that app (or the daily total), so running it again
changes it; `schedule` adds a custom schedule (`--allow` lists apps that stay open, comma
separated; times are the phone's). Times like `21:00` to `07:00` end the next day.

And for location and the kid's side (Phases 4 and 7), as the phone's Location and help page
sets them:

```bash
docker compose exec belay node dist/cli.js location "Sam's phone" --mode periodic --every 30 --hours 07:00-21:00 --keep-on on   # or --mode off|on_demand; --provider gps|fused; --fallback on|off; --hours all
docker compose exec belay node dist/cli.js place "Sam's phone" --name School --lat 40.1 --lng -73.2 --radius 150 --notify arrive,leave   # prints only its id
docker compose exec belay node dist/cli.js place "Sam's phone" --remove <id>
docker compose exec belay node dist/cli.js locate-now "Sam's phone"            # a check now; prints only the command's id, and doesn't wait
docker compose exec belay node dist/cli.js lost "Sam's phone" --message "This phone is lost. Please call" --number 555-0100
docker compose exec belay node dist/cli.js lost "Sam's phone" --off
docker compose exec belay node dist/cli.js help-seen "Sam's phone" <request id>   # "I've seen it"; --note "…" goes to the phone
docker compose exec belay node dist/cli.js parent-number "Sam's phone" --name Mom --number +15555550100   # or --remove Mom
docker compose exec belay node dist/cli.js kid-number "Sam's phone" +15555550123   # for "Call"; --clear
```

`location` changes only what it's given (at least one flag). `place` with a name the phone
already has changes that place, keeping its id; `--notify` is `arrive`, `leave` or both (none
by default). `locate-now` refuses while location is off. `parent-number` gives the phone its
own list for the emergency card, starting from the family's numbers, and changes the number of
the one with that name.

And for calls (Phase 5), as the phone's Calls page sets them:

```bash
docker compose exec belay node dist/cli.js calls "Sam's phone" --mode contacts --unknown voicemail --withheld reject --outgoing contacts --quiet on --log on   # turns calls on
docker compose exec belay node dist/cli.js calls "Sam's phone" --off
docker compose exec belay node dist/cli.js contact "Sam's phone" --name Mom --number +15555550100 --parent   # prints only its id; --calls on|off, --texts on|off
docker compose exec belay node dist/cli.js contact "Sam's phone" --remove <id>
docker compose exec belay node dist/cli.js block-number "Sam's phone" +15555550199     # unblock-number to undo
docker compose exec belay node dist/cli.js private-number "Sam's phone" +15555550177   # --remove <number> to undo
docker compose exec belay node dist/cli.js answer "Sam's phone" <request id> approve --name "Coach Lee" --texts off   # a contact request
```

`calls` turns calls on with `--mode` (`open`: anyone can call; `contacts`: only contacts), and
once they're on changes only the rules it's given (`--unknown` and `--withheld` are `reject`,
`voicemail` or `ring`; voicemail unless given). It says on stderr when a number on the
emergency card isn't a contact, since with only contacts that parent's calls would follow
`--unknown`. `contact` with a name the phone already has adds the number to that contact,
keeping its id; calls and texts are on unless turned off, and a parent only with `--parent`.
Numbers are E.164 (`+`, the country code, the number). `block-number` refuses 911, 988 and
every emergency number, a contact's number, one on the emergency card and a private one, with
why.

And for texts (Phase 5), as the phone's Texts tab sets them:

```bash
docker compose exec belay node dist/cli.js texts "Sam's phone" --on --tier 2 --self-harm-alerts on   # turns texts on
docker compose exec belay node dist/cli.js texts "Sam's phone" --tier 1                              # once they're on
docker compose exec belay node dist/cli.js texts "Sam's phone" --off
```

`texts --on` starts at tier 2 with self-harm alerts on unless told otherwise; with texts on, it
changes only what it's given. `--off` keeps the tier and the self-harm choice for next time, and
says how long what the server kept stays.

And for caregivers (Phase 12), as the Caregivers page adds, renews and ends them:

```bash
docker compose exec belay node dist/cli.js caregiver-add "Sam's phone" --name Grandma --until 2026-11-21T18:00   # prints only the one-time link; --can status,pause,help,locate
docker compose exec belay node dist/cli.js caregivers                                  # each one: until when, their phones, what they may do, whether they joined (--json for scripts)
docker compose exec belay node dist/cli.js caregiver-renew Grandma --until 2026-11-28T18:00   # a new end; for one whose access ended, access again from now
docker compose exec belay node dist/cli.js caregiver-end Grandma                       # End access now
```

`caregiver-add` takes one or more phones, each in quotes. `--until` is a date and time in the
family's timezone (or one with its offset, like `2026-11-21T23:00Z`), at most 30 days ahead;
`--can` is any of `status`, `pause`, `help` and `locate`, comma separated (the page's recommended
`status,pause,help` if left out). They refuse what the page refuses, in its words. `caregivers
--json` gives `[{name, access: "current"|"ended", until, ended_at, phones, can, joined,
joined_at, last_signed_in_at}]`, times in the family's timezone. Changing a caregiver, a new link
and removing one are on the parent page only.

They're logged as the server's ("The server" on the Activity page), and a running server
passes them to the phone within a second or two. `status --json` gives each phone's
`policy_version` (the server's), `enforcement` (what the phone last said it applied, exactly
as it sent it, or `null`), `requests` (`[{id, kind, package, status, reason}]`, with
`limit_id`, `minutes` and `given_minutes` for more time, `version` and `answer` for the
agreement), `agent_version_code` and `agent_signing_sha256` (as the phone reported them),
`agent_update` (the offer, and what the phone said about it), `recovery` (`{version,
last_used}`: the key version the policy carries, or `null`), `commands` (the latest, with
their results and the phone's time for each, which for a lock now is when the phone had it,
a call on or not), `screen_time` (the policy's screen-time rules, or `null` while the phone has
none) and `usage` (the days the phone sent, newest first, at most 31: `[{day, zone, as_of,
screen_minutes, apps: [{package, minutes, opens}]}]`). Phase 4 adds `location` (the policy's,
`null` until a parent first sets it), `fixes` (newest first, at most 50: `[{id, at, lat, lng,
accuracy_m, provider, reason, command_id, mock}]`) and `place_events` (newest first, at most
50: `[{id, place_id, place_name, kind, at, fix_id}]`), their times as the phone sent them
(milliseconds since the epoch). Phase 7 adds `help` and `talk` entries to `requests` (help
ones with `seen_at`, in the family's timezone, `seen_by`, and `location`, the fix the kid
shared: `{id, at, lat, lng, accuracy_m, mock}` or `null`), `withdrawn_at` (as the phone sent
it) on any request the kid withdrew, and the policy's `help_seen`, `parent_numbers` and
`ai_reads`. Phase 5 adds the policy's `calls` (`null` while calls are off), `contacts`,
`private_numbers` and `blocked_numbers`, and `call_records` (newest first, at most 50: `[{id,
at, direction, contact_id, number, duration_s, outcome, reason}]`, `at` as the phone sent it),
and `contact` entries in `requests` with `contact_name`, `contact_number` and `contact_id` (the
contact an approval added, or the one that had the number; `null` until approved). Phase 11
adds `handover` (`{at, by, version}` or `null`: when, as the policy has it in milliseconds since
the epoch, the parent's name or `null` from the CLI, and the rules version that carried it).
Network logging adds `network_log` (the policy's: `{enabled, private_domains}`) and `network` (the days the phone
sent, newest first, at most 31: `[{day, zone, as_of, entries: [{package, domain, lookups}],
dropped}]`, `as_of` as the phone sent it). Phase 13 adds `mobile_data` (the policy's:
`{wifi_only, measure}`) and `mobile_data_days` (the days the phone sent, newest first, at most 31:
`[{day, zone, from, as_of, complete, mobile_bytes, wifi_bytes, apps: [{package, bytes}],
android_bytes, removed_bytes, hotspot_bytes}]`, times as the phone sent them).
Hardening (factory reset, debugging, reset protection, and the accounts Play may use) can only
be turned on on the parent page; `handover` lifts it, as the phone page's "Hand this phone over"
does.

For scripts: `agent-add` prints only the APK's SHA-256 (lowercase) on stdout,
`recovery-key` prints only the key, grouped like `7KD2M-8Q4ZX-1HNP3-RT6VW-B9CF0G`,
`limit`, `schedule`, `lock-now`, `place`, `locate-now` and `contact` print only the id of the
limit, schedule, place, command or contact, `caregiver-add` prints only the one-time link, and
`handover` prints one sentence; everything else goes to stderr. They exit 1 with a reason on
stderr when they can't.

Outside Docker, use `npm run cli -- <command>` from `server/`.

## Updating Belay

Phase 6 updates Belay on the phones from this server, so a phone whose debugging is locked
doesn't need a computer and maintenance mode for each new version.

1. Build the release APK on the family's computer, with the family's key: the setup kit
   ([setup-kit.md](setup-kit.md#save-a-copy-of-this-app)), which keeps a copy of each build in
   the key's folder, named with its version code, or `android/scripts/build-release.sh`. Both
   print the version code, next to the certificate's SHA-256 and the file's. The signing key
   never leaves that computer ([signing.md](signing.md)).
2. Add it on a phone's page: under **Updating Belay**, **Add a version of Belay** takes the
   APK file, its version code and, if you like, its version name, as the build printed them.
   The page after it shows the file's SHA-256 and the version, with **Offer it to** the phone.
   Adding is a parent's action, never an AI app's, and the activity log keeps it.
   - Or with the server's command line: `agent-add <apk> --version-code <n> [--version-name
     <name>]` (or `-` to read the APK from stdin, as above).

   Either way the server streams the file into `agents/<sha256>.apk` in its data directory
   (written to a temporary file while it's hashed, at most 100 MB, then renamed; the same file
   added again is kept once, and it can't be added with another version code) and records the
   version given. It doesn't parse the APK beyond checking that it starts like a zip file. The
   page reads its upload as it arrives, with a limit of its own (100 MB and 64 KB) where the
   other parent pages take 64 KB, so a proxy in front must let a request that large through
   (Caddy does). The server keeps the 10 versions added last, as many of them as fit in the
   family's room (`BELAY_FAMILY_VERSIONS_MB`, 300 MB unless you set it), and any version offered
   to a phone that hasn't installed it yet, however old: adding one deletes the oldest of the
   rest, file and all (with its finished offer, if a phone runs it), to stay inside both. A
   version that doesn't fit beside the ones still on their way to phones isn't kept: the page
   says so (507), and **Stop offering it** on a phone's page makes room. Versions are added one at a time (a second
   upload waits its turn), an upload has the server's 5 minutes to arrive (over a slow link, use
   the command line), and what an interrupted upload left behind is removed within an hour.
3. Offer it to a phone: the button after adding it, the phone's page (Updating Belay), or
   `agent-offer`. The policy then carries `agent_update`, while the phone runs an older version
   code; the page warns when the phone already runs that version or a newer one, which Android
   won't replace.
4. The phone downloads it (`GET /api/v1/agent/<sha256>.apk`, only the file offered to that
   phone, resumable), checks that it's Belay, newer, and signed with the same certificate,
   and installs it. The phone's page shows each step it reports. If it fails, the parents get
   a notice, the page shows what Belay on the phone said, and the phone can still be updated
   over adb in maintenance mode. A phone that goes quiet within an hour of updating is
   flagged.

The server pins the first signing certificate each phone reports (`agent_signing_sha256`); a
different one later shows as a sign of tampering. Reconnecting a phone with a new code pins
again. Android doesn't install an older version over a newer one, so a version with a problem
is fixed with a newer one.

Backups hold the database, not the APK files: keep each release APK on the family's computer,
where it was built (the setup kit keeps them in the key's folder), and add it again after a
restore if a phone still needs it.

## The recovery key

If this server is ever lost, a phone with factory reset or debugging locked could be stuck:
Belay keeps both locked offline, and a factory reset from recovery mode then needs the
parent's Google account. The recovery key gets around that: typed on the phone (Belay's screen,
About Belay, then Recovery), it lifts both locks for 24 hours, with no server, so the phone can
be repaired or reset from Settings. It works once.

- The server makes one the first time a parent turns on factory reset or debugging for a
  phone that has none, and shows it once: print it, or keep it in a password manager. The
  phone's page has "Make a new recovery key" (the earlier one stops working once the phone has
  the new check), and so does `recovery-key`, with or without the locks on.
- The policy carries only a check of the key (a salted SHA-256, `recovery` in
  docs/protocol.md); the server keeps only that check too, never the key.
- When the phone reports a use of its current key, the server records it, once, the parents
  get a notice ("Sam's phone reports the recovery key was used on it"), and the phone's page
  asks for a new key. It's the phone's word: if no one in the family used the key, the phone
  may be out of the family's hands. A report about an earlier key changes nothing.
- AI apps see only whether a phone has a key, and when one was last used.

## Other users and profiles (Phase 10)

Android's own Parental Controls, in Settings, add a hidden profile, even though Belay locks
adding users. Belay on the phone counts the users and profiles besides the kid's own, and the
phone's page says so at the top, with "Remove other users and profiles": the phone removes
every one, with everything in it, when it gets that, if that's within 7 days. The page shows
whether it was done, couldn't be, or expired. It also lists the user restrictions in force that
Belay didn't set.

## Screen time, stages and the agreement (Phase 3)

Off until a parent sets a limit or a schedule, or turns measuring on: until then the policy's
`screen_time` is `null`, and the phone counts nothing. The phone counts and enforces by
itself, offline too; the server keeps the rules and what the phone reports.

- **Rules** (a phone's Screen-time rules tab): daily limits (one app, a group, or a daily total of every
  app), school, bedtime and custom schedules, apps never counted or paused, self-serve minutes
  the kid may take without asking, what happens when Belay can't count (pause the apps with a
  limit, the default, or keep them open), the warning before a limit or schedule, extra time
  for today, the time zone the phone's days follow (its own, by default) and when they start,
  and a preview of a day under the rules. **Preview an app** checks a saved rule against a
  date and local time, including overlapping schedules, days off, exemptions and time limits.
  The result is a prediction. Check the phone for minutes used and whether an app opens.
  **Measuring** is there too: whether the phone sends
  how long apps are used. Only a parent turns it on or off (an AI app only proposes it);
  without it the phone still keeps the limits, and the server keeps no minutes.
- **Screen time** (a phone's Screen time tab): a day by the hour and the last seven days,
  with the apps that took the time and the times Belay couldn't count, each chart with a table
  of the same numbers; **Lock now**, a pause of 15 minutes to 4 hours and the screen locked
  once if the phone gets it within 10 minutes (during a call, about 2 minutes after it ends; how the last one
  went says whether the phone got it in time, never whether a call was on); and the kid's
  requests for more time,
  answered with 15, 30 or 60 minutes, "Let's talk" or "No". Approving gives the minutes for
  that limit today, in the phone's day.
- **Stages** (in the menu): the family's numbered sets of rules. A phone on a stage gets its
  rules with the phone's own changes on top (Rules marks them, and "Put back all of the
  stage's rules" drops them); a change to a stage reaches every phone on it at once; moving
  a phone to a stage starts it on exactly that stage's rules. The kid's screen shows what the
  next stage changes, in sentences the server writes from the two sets of rules, and how to
  get there, in the family's words.
- **Agreement** (a phone's Agreement tab): the family agreement in sections. Each save is a
  new version, agreed by the parents as they save it. The kid answers on the phone: "I agree",
  or "I want to talk about it" with their reason, which waits on the Requests page.

Every change gives the phone a new rules version and is in the activity log. AI apps can
tighten screen time and lock the phone directly; anything that loosens, any schedule that locks
the screen, or a move to another stage, is a proposal ([mcp.md](mcp.md)), and each schedule an
AI app adds or changes runs at least 15 minutes. Measuring on or off, and an answer to the kid, are
only their proposals too, and the kid reads their words only once a parent approves them: Belay
names a limit or schedule an AI app adds or renames after what it is (a limit after its apps, a
schedule after its kind), and an AI app's pause or lock has no note. Every name and note the kid
sees, whoever wrote it, goes to the phone without control, invisible or direction-changing
characters.

Screen time is kept 13 months by default (Settings, 1 to 36 months): the hourly clean-up
deletes older days, and the extra time given for them. When a phone that measures or has a
limit reports it can't count, its page and the daily summary say so ("Usage access for Belay
is turned off, so Belay can't count screen time", and what that does to the apps with a
limit).

### Network logging (Phase 3)

Off for every phone until a parent turns it on, on the phone's page under Web (or with `network
"<phone>" --on`): until then the policy's `network_log` is `{enabled: false, private_domains: []}`, and the phone
notes nothing. Turned on, Android logs the phone's DNS lookups for Belay, and the phone sends,
each time Android hands it a batch (every 90 minutes at most), how many times each app looked up
each website or online service that day, by name (`example.com`: the registrable part of the
name, never the page). Never the lookups of the apps the phone never blocks (the phone app,
texting, Belay…), never 988's websites, and never the phone's private websites: the phone drops
them, and so does the server. Android
shows the kid its own notice that the phone "may monitor network traffic", and Belay's list of
what the parent can see explains it.

- **The switch** says what's noted and what never is, how long it's kept, whether AI apps may read
  it, and whether Android paused it: Android stops logging while another user or profile is on the
  phone (Android's own Parental Controls make one), and the phone's page and the daily summary say
  "Network logging is paused".
- **Private websites** (under the switch, at most 100 a phone; or `private-website "<phone>"
  <website>`): websites Belay never notes, with the names under them, like 988's, such as a
  helpline's or a counselor's site the kid might use privately. Type a name or paste a link:
  Belay notes a website by its main name, so it keeps the registrable domain (`www.example.org/help`
  makes all of `example.org` private), and refuses 988's websites (never noted anyway) and
  addresses. The phone drops their lookups before counting, and takes what it counted of them
  earlier out of the days it keeps; the server drops any that arrive anyway (without a word in its
  log: an older Belay sends them, and the log's time would say when one was used), and adding
  one deletes what it kept of it. Only a parent chooses them and sees which they are: the
  activity log says "made a website private" and never which; the kid's "What your parent can
  see" says other websites your parent made private are never noted, without naming them (tell
  the kid yourself if they should know); AI apps can't see them, or whether there are any (one
  that read the network activity before a website was made private can see its entries go:
  threat-model.md, F4).
  They're per phone, like private numbers, and stay when network logging is off, so a parent can
  set them up before turning it on.
- **Network** (a phone's tab, while logging is on): each day, newest first, each app most looked
  up first, with the names it looked up and how many times, and how many pairs the phone left out
  (it sends at most 5000 a day, the most looked up).

Only a parent turns it on or off, or chooses the private websites: an AI app only proposes it,
with the Network category, and its answer is the same whatever websites are private. With
Settings' "Network" category on (it starts off for every family), an AI app reads it with
`get_network_activity` ([mcp.md](mcp.md)), names as untrusted text. **Kept** (Settings, "Network
activity, in days"): 30 days by default (1 to 90), then deleted by the hourly clean-up; turning it
off keeps what's there until then, and Off belay's Stop collecting deletes it now (the private
websites stay: they're the phone's rules). Days sent while it's off aren't kept, and are counted.

Whether Belay should also carry a built-in list of child-safety helplines' websites, never noted
like 988's, is an open family decision: [threat-model.md](threat-model.md#the-kid-and-network-logging-phase-3)
has the recommendation.

## Mobile data (Phase 13)

Two parts on a phone's **Mobile data** tab, always there, both off until a parent turns them on.

- **Wi-Fi only:** apps that may not use mobile data (or `wifi-only "<phone>" <package>`). The phone
  keeps each one off every metered network as device owner, offline too: mobile data, another
  Android phone's hotspot, and Wi-Fi marked metered; on other Wi-Fi it works as usual. Each app
  says what the phone does with it (on the phone; not installed, so it applies once it is;
  waiting for the phone), who added it and when, and has "Let it use mobile data again". The Add
  form offers the phone's apps that can be, and takes any package by name for an app not
  installed yet. Belay never makes the phone app, texting, the keyboard, the home screen, Belay or
  Android's own parts Wi-Fi only: the server refuses them, and so does the phone. It doesn't cover
  a download an app hands to Android's download manager, or app updates through Play (make Google
  Play Wi-Fi only too, or set Play's download preference). Adding an app tightens, so an AI app may
  (`change_wifi_only`, for an app the phone reported); taking one off is a parent's, or a parent
  approving an AI app's proposal. At most 100 a phone. The kid's phone lists them under This
  phone's rules.
- **Measuring** (or `mobile-data "<phone>" --measure on`): the phone sends how much mobile data
  each app used each day, with the day's Wi-Fi total, Android, calls and texting together on one
  line, apps removed since, and other devices through the phone's hotspot; never which websites or
  networks. Today so far goes counted up to noon and up to 6 PM (the phone's time), and each day
  once more when it's over: never by the hour. Only a parent turns it on or off: an AI app only
  proposes it. The days show as bars with a table of the same numbers (mobile data,
  Wi-Fi, the top app), and a chosen day's apps the same way, each with "Make it Wi-Fi only"; a
  Wi-Fi-only app that used mobile data on a day that began after it was added is flagged. With
  Settings' "Mobile data" category on (it starts on, like screen time), an AI app reads each day
  once it's over, never today so far, with `get_mobile_data` ([mcp.md](mcp.md)). **Kept** (Settings, "Mobile data use, in days"): 90 days by default (1 to 400),
  then deleted by the hourly clean-up; turning it off keeps what's there until then, and Off
  belay's Stop collecting deletes it now (the Wi-Fi-only apps stay: they're the phone's rules).
  Days sent while it's off aren't kept, and are counted.

## Location and the kid's side (Phases 4 and 7)

Newly enrolled phones start in **Periodic** mode. They try for a GPS reading every 30 minutes
all day, with seven days of scheduled readings kept by default. **Keep location on** starts
off. Parents can change the interval, limit sharing to specific hours in the phone's time zone,
switch to **On demand**, or turn location **Off** on the **Location and help** page or with the CLI.
Existing phones keep their settings, including phones with no location policy, which stay off.
Parents can view recent scheduled readings in **Location and help**. Reading this history uses
the saved records. **Check now** asks the phone for a new fix.

- **Sharing:** off; on demand (only when a parent checks); or periodic (every 15 to 120
  minutes, within hours in the phone's time if the family wants, with arrivals and departures
  for its places). Keep location on stops the kid turning it off. The provider is GPS only
  (the phone's own receiver: private, slower indoors) or Android's combined provider (faster
  and indoors too, but on a Pixel it's Google's location service that answers).
- **Where the phone is:** the last fix (by the phone's clock, but never more than 5 minutes after
  the server got it, so a fix dated in the future doesn't stay on top; arrivals and departures
  are shown and ordered the same way), described by the
  family's places ("At School, within 40 m", "1.2 km from Home"), worked out on the server, with
  how old and how accurate it is,
  and **Open in a map**, a plain link to OpenStreetMap (or Google Maps, in Settings) that only
  the parent's browser follows, when clicked. The server never asks a map, tile or address
  service anything, and the page embeds no map. What Belay on the phone says (permission,
  location on, its own words for a fix that failed) is there too, and a phone that should share
  where it is but can't is flagged on the phone's page and in the daily summary.
- **Check now** sends a check (`locate_now`, which lasts 2 minutes) and waits up to a minute
  for the phone's answer: its fix, or its own words for why it couldn't (or that it got the
  check too late), shown as soon as either comes. **Checks** lists every one of the last 30 days, a
  parent's or their AI app's: the same list the kid sees on the phone, where each check also
  posts a notice.
- **Places** (at most 20): a name the kid sees (at most 40 characters), a center from
  coordinates pasted from a map or "Use where the phone is now", a radius of 50 to 1000 m,
  and whether to tell the parents on arriving, leaving or both. They're used only in periodic
  mode. There's no address search: it would need another company's service.
- **Lost mode:** "This phone is lost": the lock screen shows the parent's message and a number,
  location stays on, the phone shares where it is every 5 minutes and locks its screen once,
  in any mode. Turning it off puts everything back.
- **Turning location off** (or lost mode, or a help request's shared fix, ending) takes Belay's
  location permission away, and Android restarts Belay when an app loses a permission it was
  granted ([platform-notes.md](platform-notes.md), L7): expect the phone to reconnect a moment
  later.
- **Help and the emergency card:** the kid's own number, for **Call** beside a help request (it
  stays on the server: the phone never gets it, and AI apps never see it); and the numbers on
  the kid's emergency card, the family's from Settings or the phone's own, at most 4.

**"I need help"** comes first on the Requests page (and above the Phones page and the
phone's page) until a parent presses **I've seen it**: what the kid wrote, where the phone
was if they shared it, **Call** (a `tel:` link to the parent's own phone app), and "If they're
in danger, call 911". The kid's phone then shows "Your parent saw this at 4:05 pm". **Talk to
my parent** is answered like the agreement: "Let's talk", or "Got it". A request the kid
withdraws leaves their phone's list; the Requests page keeps it, marked withdrawn.

**Kept** (Settings, "How long Belay keeps where the phone was"), then deleted by the hourly
clean-up: fixes shared on a schedule 7 days (1 to 30), checks 30 days (1 to 90), arrivals and
departures 90 days (1 to 365), lost-mode fixes 7 days after lost mode ends (1 to 30; never
while it's on), and the fix the kid shared with a help request as long as the request (until
the phone is deleted). A fix counts from its own time, or from when it arrived if the phone's
clock was ahead. Fixes and place events the rules didn't ask for aren't kept at all.

## Calls (Phase 5)

Calls are off until a parent turns them on, on the phone's **Calls** page: until then the
policy's `calls` is `null`, and Belay leaves calls alone. Turned on, Belay becomes the phone's
phone app (the default dialer), and decides who rings. Turned off, `calls` is `null` again; the
rules are kept for next time.

- **911, 988 and every emergency number always work**: the kid can call them in every mode, even
  when the phone is paused or at bedtime, and a call from 911 or another emergency number always
  rings, unless the phone network says its caller ID is fake. The phone allows them in its own
  code, never from the policy, and Android sends an emergency call to the phone's own dialer.
  For 2 hours after a call to an emergency number or 988, every caller rings, so they can call
  back. A caller ID that only shows 988's number is decided like any other caller (988 doesn't
  call people; a counselor calls back from their own number), and one the phone network says may
  be fake is a stranger's, recorded without the number when it showed 911, 988 or a private
  number. Belay never records calls with them. If Belay stops working as the phone app, calls go through the phone's own app with
  no rules, on purpose, and the phone's page says "Calls are going through the phone's own app"
  (also in the daily summary).
- **The rules:** who can call (anyone, or only contacts who can call); with only contacts,
  callers who aren't contacts, and callers with no caller ID, ring, go to voicemail or are
  refused; whom the kid can call (any number, or only contacts); quiet times (during bedtime and
  school schedules, only parents ring); and whether Belay keeps a record of calls.
- **Contacts** (at most 500, each with a name the kid sees, at most 60 characters, and 1 to 5
  numbers in E.164, each one contact's): whether they can call and text (Belay doesn't decide
  who may text: Google Messages is the texting app, so the phone ignores that part; with texts
  on, every contact counts as known, below), and whether they're a parent, who always rings and
  is on the kid's emergency card. The page warns when a number on
  the emergency card isn't a contact, with a button to add it as a parent. Belay keeps contacts
  in its own storage on the phone; it never writes them into Android's Contacts.
- **Blocked numbers** (at most 500): Belay, as the phone app, puts them on Android's block list,
  which blocks their texts too. Never 911, 988 or an emergency number (in any form, 988's full
  number included), a contact's number, one on the emergency card, or a private number: the
  server refuses, with why. A private number is a helpline the kid may call; blocking it would
  cut the kid off from its calls, so a parent takes it off the private numbers first, a choice
  of its own in the activity log (unmarking it as part of the block would start recording the
  kid's calls with it unasked). Adding a blocked number as a contact unblocks it.
- **Private numbers** (at most 50): numbers Belay never records, like a helpline, besides 911,
  988 and emergency numbers, which it never records anyway. Making a number private deletes the
  records already kept of it, and of the contact who has it: the server keeps no record about a
  contact with a private number.
- **Recent calls** (only while Belay records calls): the last 30 days, with **Add as contact**
  and **Block** beside someone who isn't a contact.
- **The kid's contact requests** come to the Requests page with their name for the contact, the
  number and why. **Approve** adds the contact, with the name and whether they can call and text
  as the parent chooses; a number that's a contact already adds no one.

Only a parent turns calls on or off, decides whether they're recorded, or chooses private numbers,
there or with the CLI: an AI app only proposes it, for a parent to approve. An AI app may tighten
the rest at once (only contacts, a stricter rule for unknown or withheld callers, calling only
contacts, quiet times, fewer contacts allowed to call, blocking a number) and proposes anything
else, adding a contact included; anything that takes from a parent contact is a parent's to
approve too.

**Kept** (Settings, "Calls, in days"): 90 days by default (1 to 365), then deleted by
the hourly clean-up. A record counts from its own time, or from when it arrived if the phone's
clock was ahead. Records sent while Belay doesn't record calls aren't kept, and are counted on
the Calls page; at most 1000 are kept a day per phone.

## Texts (Phase 5)

Texts are off until a parent turns them on, on the phone's **Texts** tab: until then the
policy's `texts` is `null`, and Belay reads no texts and doesn't hold `READ_SMS`. Turned on
(Option A of [the design](design/phase5-calls-texts.md#texts)), Google Messages stays the texting
app, and Belay names itself Google Messages' archival app and reads new texts on the phone from
then on, with simple word rules: no cloud service, no AI. Texts sent as SMS or MMS are read on any
phone. Chats (RCS) reach Belay only if Google Messages takes its archival setting, which hasn't
been checked on a real phone yet. Belay can't stop a text from arriving (a blocked number, with
calls on, can't text), and doesn't decide who may text. Turned off, `texts` is `null` again (the
tier and the self-harm choice are kept for next time), and the phone gives up `READ_SMS` and
deletes what it kept about texts.

- **What Belay sends**, the tier: **Who and when** (1): how many texts the kid sent and got each
  day with each contact or number, and the first text from a number that isn't a contact's.
  **Alerts** (2, the default): also the kind of each possible danger the rules find, which way,
  with whom and when; never the words. **Alerts with the message** (3): also the one message, at
  most 280 characters; never a self-harm alert's. **Self-harm alerts** (on by default) decide
  whether the parents hear that a text the kid sent may be about hurting themselves (at tiers 2
  and 3, which read texts); the kid sees 988's number at once either way.
- **Never read**, in the phone's own code, never from the policy: texts with 911, emergency
  numbers, 988 and its older number, short numbers, names or email addresses, or the family's
  private numbers (on the Calls tab), and a group text with any of them. The server drops any
  count or alert naming one, or a private number, or a contact who has one.
- **Contacts count as known** to the rules, whatever their texts says: adding the kid's friends as
  contacts keeps alerts about new numbers and strangers quiet for them.
- **Alerts**, newest first. One the rules found has **This was a mistake** (a parent's: it marks
  the alert and deletes its message); a new number's has **Add as contact**; and one from a number
  that isn't a contact's has **Block** while calls are on (Android's block list stops its calls and
  texts). The urgent ones (a request for photos, self-harm) reach the parents' browsers at once,
  by kind, never the message or the number, at most 6 notices an hour per phone; the daily summary
  counts them all.
- **Who the kid texts:** the last 7 days' counts, with each contact and each number that isn't a
  contact's.
- **What the phone says:** with texts on, `reading: false` shows as "Belay can't read texts on the
  phone…" (in the daily summary too), and Belay's own words for anything in the way are quoted,
  like Google Messages missing or not the texting app. The guide's
  [Texts don't reach Belay](guide.md#texts-dont-reach-belay) says what to do.
- **What the kid sees:** the tab shows the phone's words under "What your parent can see", word
  for word.

Only a parent turns texts on or off, chooses the tier and self-harm alerts, marks a mistake or adds
a contact from an alert, there or with the CLI (above): an AI app only proposes it, with the Text
alerts category, and caregivers can't. An AI app reads alerts only with the Text alerts category on
(it starts off), and never the counts.

**Kept:** alerts a year, counts 90 days, then deleted by the hourly clean-up; at most 500 alerts
and 500 count rows a day per phone. Making a number private deletes what was kept about its
texts, and a contact's who has it. Stop collecting, on the phone's page, deletes both and turns
texts off.

## Off belay (Phase 11)

The end of the rules, for when the kid outgrows Belay: each step is a parent's, on the parent page
(handing over from the CLI too), never an AI app's, not even as a proposal, except stopping a
kind of data, which an AI app may propose: a parent approves it after the same list of what goes.

- **Off belay** is every family's last stage (Stages, in the menu): it has no limits or schedules,
  keeps its name and place, and can't be deleted. Its page takes the family's words for when it
  comes ("When you turn 16"), which every phone shows the kid from the first day, last on My stage.
  New stages go in before it. Moving a phone there (its Screen-time rules tab) stops its limits
  and schedules; turning protection off on its page stops the rest of the blocking.
- **Stop collecting** (a phone's page, "What the server keeps about this phone"): per kind of data,
  a confirmation lists exactly what goes and what stays, then the server deletes it at once and
  turns off the phone's switch where it has one (measuring; location, lost mode and keeping
  location on; recording calls; network logging; measuring mobile data). The app list and the kid's requests keep coming while Belay is on the phone;
  [privacy.md](privacy.md) has exactly what each stop deletes.
- **Hand this phone over** (a phone's page, after typing its name): lifts the locks on factory
  reset, debugging and accounts and clears reset protection and the accounts Play may use, and
  the phone shows the kid what to
  back up and how to reset it from Settings. While it lasts, those can't be locked again; "Take the
  hand-over back" stops the phone showing it (the locks stay lifted). The page says when the phone
  has it.
- **Afterwards,** once the phone is reset: it goes quiet here, as expected. Disconnect it, then
  delete everything about it, on its page. [phase11-checklist.md](phase11-checklist.md) walks
  through it on a Pixel.

## Caregivers (Phase 12)

Someone who looks after the kid for a while (a grandparent for a weekend, a babysitter, a coach on
a trip, the kid's other household) gets their own sign-in, never a parent's
([design](design/phase12-caregivers.md)). Each step about a caregiver is a parent's, on the parent
page (adding, renewing and ending one also with the [admin commands](#admin-commands), as the
server's). AI apps never see caregivers: one may end a caregiver's access early when a parent
asks, and propose adding, changing, renewing or removing one, with the same answer whether or not
a caregiver has the name; a parent approves, and a new caregiver's link shows only to them.

- **Caregivers** (in the menu): add one with a name (1 to 40 characters, one line: the kid sees
  it), the phones it covers, what they may do (below), and when access ends: a date and time in
  the family's timezone, at most 30 days ahead. The page shows a one-time link once,
  `<BELAY_PUBLIC_URL>/care/join/<token>`: it works once, for 7 days, never after access ends, and
  the server keeps only its hash. With it the caregiver chooses a username and a password (at
  least 15 characters, argon2id, as a parent's). A caregiver's page has **Change**, **Renew** (a
  new end, at most 30 days ahead), **Make a new link** (for a forgotten password: it replaces an
  unused one, and using it signs them out everywhere else) and **End access now**; once access has
  ended, **Give access again** (from then: help requests from between don't show) and **Remove**
  (the activity log keeps their name). At most 20 caregivers, ended ones included.
- **What they may do,** each a parent's choice per caregiver (the form ticks the recommended
  ones): see each phone's status (online, or when it was last heard from; battery; whether it's
  paused; the schedule on now) [ticked]; pause it for 15 minutes to 4 hours, or pause it and lock
  the screen now, only ever longer than a pause in force and with no note of their own [ticked];
  get the kid's "I need help" by Web Push and on their page, only what the kid asked once their
  help on that phone began (the later of the phone being added to their access and help being
  turned on for them), at most 7 days back, with the kid's number beside each if you set it, which
  the kid's card for them says [ticked]; check where the phone is now, only while its location is on demand
  or periodic, one fix per check, shown for 15 minutes [not ticked]. At most 6 pauses and locks,
  and 6 checks, an hour per caregiver and phone. Never anything that loosens (resuming, more
  time, apps, answering or marking requests), and never the app list, screen time, calls,
  network activity, earlier fixes or places, lost mode, the activity log, settings, stages, the
  agreement or other caregivers.
- **The caregiver's pages** are under `/care`: `/care/login`, `/care/join/<token>` and `/care`,
  with their own plain layout. A caregiver's session is a separate cookie (`belay_care`,
  `__Host-belay_care` with https) and a separate table, lasting 7 days and never past their
  access; no parent page, form, upload, OAuth step, MCP call or device API call takes it, and a
  test walks every route to check. Sign-in is limited per address and per username, as a
  parent's. The parents' sign-in page links to the caregivers' one. Each sign-in, and each use
  of a link, goes to every parent's browsers at once, with the kind of browser, as a parent's
  does ([Notifications](#notifications)): their access can see the kid's help requests and check
  where the phone is, so a parent hears whenever it's used, by them or by anyone with their
  password.
- **Notifications:** a caregiver who gets help requests turns notifications on on their own page,
  in each browser, as a parent does (on an iPhone, from the Home Screen: the caregiver pages have
  their own web app manifest, which opens `/care`). Only the kid's "I need help" goes to them, the
  same notice a parent gets, opening their page. Their browsers are kept apart from the parents',
  so no parent's notice reaches them, and they go when access ends. A browser a parent also turned
  notifications on in (a shared tablet) has one subscription for both: it gets both kinds of
  notices, and turning them off there ends both.
- **Ending:** at its end time, access stops by itself: every caregiver page, every notice and the
  kid's phone check it. The hourly clean-up then marks it ended, deletes their sessions, browsers
  and unused link, and gives their phones new policies without them. **End access now** does all
  of that at once. A pause they set stays until its end; a parent can resume it.
- **The activity log** shows everything a caregiver does as "Grandma (caregiver)": joining and
  signing in (with the kind of browser), each pause, lock and check, notifications on and off, and being refused past the
  hourly limits (once an hour); and each parent's change to caregivers. A phone's page says when
  a caregiver set the pause in force, and its Location tab names a caregiver's checks.

## What a phone can make the server keep

A phone's token stays good until a parent disconnects the phone, so a stolen, sold or rooted
phone can send anything a phone may. Whatever it sends, the server keeps at most, per phone:

- **Apps** (Phase 1): 5,000 new app changes an hour (installs, updates and removals, the
  phone's own and those found in its app lists together), and 20,000 in all: past that the ones
  that arrived first go. At most 5,000 apps on the phone (an app list's own limit), and 2,000 that
  aren't on it any more, the ones removed last (so a reinstall is still recognized); an app a
  parent decided on or reviewed always stays, with its decisions and reviews. The record of the
  newest 1,000 app lists the phone sent. A change past the hour's limit, or one that would make
  more than 5,000 apps, is answered as accepted (the phone sends its changes in the same queue as
  the kid's requests, which never wait behind them) and isn't kept: the phone's next app list
  puts the apps right, as found by snapshot, and an app list past the hour's limit still updates
  the apps, without keeping its changes as changes.
- **Requests:** 300 new ones an hour (help requests aside: nothing holds one back), and 100 help
  requests no parent has seen. Of the requests that wait for no one any more (answered,
  withdrawn, asked again, the kid's "I agree"), the newest 1,000: past that the oldest go, the
  ones the phone settled itself before the ones a parent answered, and the hourly clean-up
  deletes them a year after they last changed. Help requests stay until the phone is deleted.
- **Where the phone was:** 600 new fixes and arrivals or departures an hour, lost-mode and help
  fixes included, and 10,000 fixes and 2,000 arrivals and departures in all (the fix a kid shared
  with a help request is kept with it): past that, the oldest go.
- **Screen time:** one day per date and zone, for dates the phone can have counted (up to
  tomorrow in its zone), in at most 3 zones, and for no longer than the family keeps it.
- **Calls** (Phase 5): records only while Belay records calls, at most 1000 a day.
- **Texts** (Phase 5): only while a parent has texts on, and only what the tier asks for; at most
  500 alerts and 500 count rows a day (a day's count with one contact or number, sent again,
  replaces the stored one); `POST /texts` is limited to 30 calls a minute per phone, apart from its
  other calls, and 128 KB a call.
- **Network activity** (Phase 3): only while a parent has network logging on, one day per date
  (sent again, it replaces the stored one), for dates the phone can have counted and no longer
  than the family keeps it, at most 5000 entries a day; `POST /network` is limited to 30 calls a
  minute per phone, apart from its other calls.
- **Mobile data use** (Phase 13): only while a parent measures, one day per date (sent again, it
  replaces the stored one), for dates the phone can have counted and no longer than the family
  keeps it, at most 500 apps a day, never a never-blocked app's own line.

Past an hour's limit the phone is answered `429` with `Retry-After`, and sends the rest later
(app changes aside, as above); every device call is limited to 120 a minute per phone too. Disconnecting a phone stops its
token at once, and deleting it deletes everything it sent.

## A family's data, as a file

Any parent can download what the server keeps about their family as one JSON file:
**Download our family's data**, in Settings above **Delete our family's Belay**. It's a form,
not a link, and only a parent's signed-in browser can send it: never a caregiver, an AI app or
a phone, and there's no MCP tool or command for it. A family turned off (`disable-family`)
can't.

The file is `belay-family-2026-11-16.json` (the day in the family's timezone), with:

- `format` (`belay-family-export`) and `version` (1); `exportedAt`, when it was made; `server`,
  the server's address; `timezone`, the family's; and `schema`, the database's version, as
  `verify-backup` says it;
- `readme`: what's in it, in a few plain sentences;
- `leftOut`: what isn't, and why: whole tables, columns, and the other parents' rows;
- `tables`: each family table's rows, oldest first, one object per row and one row to a line,
  with the columns as the server keeps them (times in UTC epoch millis, some JSON as text). Ids
  match across tables: a row's `device_id` is a phone's `id` in `devices`.

**Left out:** whatever lets someone sign in, act as a phone or send notices to a browser (the
checks of passwords, sessions, AI apps' tokens and codes, phones' tokens, enrollment codes,
invites, caregivers' links and each phone's recovery key; the Google accounts parents sign in
with; where to send notices, with their keys), sign-in state that lasts minutes or days, every
row's `family_id`, and the other parents' chats with Belay: whoever downloads it gets their own
chat, nobody else's. The versions of Belay the family added are files of their own; the file has
their checksums. What each family table and column is, in the file or left out and why, is one
list in the code (`EXPORT` in `server/src/family/export.ts`), and a test fails while any family
table or column isn't on it, so nothing new goes in the file until someone decides.

**Everyone is told.** A stolen session could already read the parent pages one by one; this
takes everything at once. So each download is in the activity log, with who and the kind of
browser, and goes to every parent's browsers with notifications on (not urgent: nothing
changed). The parent who downloaded it hears it was them, and where to sign out a browser they
don't know; the others hear who did. A [restore drill](#restore-drill)'s copy sends none. At
most 3 downloads an hour per family, all its parents together; past that, Settings says when to
try again. And at most 2 on their way at once on the whole server, since each is held in memory
until it's sent: the next waits a minute (a download a browser stopped reading lets go at once,
and one gone without a word after 10 minutes).

**Size.** The server makes the file in memory, in one read of the database, and holds it while
it's sent: about the file's size. A year of one phone without network logging is about 7 MB,
mostly the activity log (every AI app's read is a line), screen time and app changes, made in
well under a second. Network logging adds the most: each day's apps and the names they looked
up, about 0.25 MB a day at 1,500 of them, kept 30 days by default (8 MB more); at a phone's cap
of 5,000 a day, kept 90 days, the longest a family can, about 75 MB more, and the file is still
made in under a second.

Nothing reads the file back in yet: it's for keeping, for reading, and later for moving a family
to another server ([design/hosted-belay.md](design/hosted-belay.md#backups)).

## Backups

Every day, from 2 AM in the family's timezone, the server makes a consistent copy of its
database while it runs (SQLite's `VACUUM INTO`): `/data/backups/belay-YYYY-MM-DD.db`, or
`belay-YYYY-MM-DD.db.enc` when it's [encrypted](#encrypted-backups). It keeps the newest 14
and deletes the older ones (only its own `belay-YYYY-MM-DD` files: anything else you put in
`/data/backups` stays). Every try is recorded; a failed one is tried again an hour later,
and the parent page and [health monitoring](#health-monitoring) say so. One backup runs at a
time, a backup never overwrites a file, and none is started when it would leave a disk nearly
full (it needs the database's size free where the backup goes, and 64 MB more; encrypting, the
same again where it makes the unencrypted copy). An encrypted backup makes that copy in a
private folder next to the database (the data dir, which holds the database anyway), never in
the backup's own folder, and deletes it once it's sealed or failed; only the sealed copy goes
where the backup goes.

These copies live on the same disk as the database: they help after a mistake or a damaged
database, not a lost disk. [Copy them off the machine](#off-site-copies) too.

To make one now, to a file of your choice:

```bash
docker compose exec belay node dist/cli.js backup /data/belay-now.db
docker compose exec belay node dist/cli.js backup /data/belay-now.db.enc --encrypt   # with the backup passphrase (asks for one if it isn't set)
```

With `--encrypt`, the file can go straight onto a USB stick or a synced folder: nothing but the
sealed copy is ever written there.

### Encrypted backups

Set a backup passphrase (`BELAY_BACKUP_PASSPHRASE`, or better `BELAY_BACKUP_PASSPHRASE_FILE`,
in [Settings](#settings)) and the daily backups are encrypted: AES-256-GCM with a key made
from the passphrase by scrypt (N = 2^17, r = 8, p = 1), with Node's own crypto and no other
library. The file is a small header (a format version, the scrypt settings, a salt, a nonce
and a passphrase check), the encrypted database, and GCM's tag, so a wrong passphrase, a file
cut short and a file changed after it was made are all refused. An encrypted backup is safe
to keep anywhere off the machine on its own. Without the passphrase nobody can read it, you
included: keep it in a password manager, and on paper with the family's papers, not only on
the server.

With Docker, keep the passphrase in a secret, in `docker-compose.override.yml` (next to
`docker-compose.yml`; add to it if you have one already):

```yaml
services:
  belay:
    environment:
      BELAY_BACKUP_PASSPHRASE_FILE: /run/secrets/belay_backup
    secrets: [belay_backup]

secrets:
  belay_backup:
    file: ./backup-passphrase.txt     # one line; git ignores it
```

Docker Compose hands the file to the container as it is, and Belay runs as the container's
`node` user (uid 1000), so make it that user's, readable by no one else:

```bash
sudo chown 1000 backup-passphrase.txt && sudo chmod 600 backup-passphrase.txt
```

A passphrase that's set but unusable (shorter than 15 characters, or a file that can't be
read) fails the backup, with the reason on the parent page; Belay never falls back to an
unencrypted one. Until a usable one is set, the Phones page's Getting started card lists it as
a step left, with that reason. A new passphrase applies to new backups; older ones keep the one they were
made with. After turning encryption on, the unencrypted ones age out within 14 days, or
delete them.

### Verify a backup

```bash
docker compose exec belay node dist/cli.js verify-backup /data/backups/belay-2026-11-17.db.enc
```

`verify-backup` proves a backup restores. It copies it into a private temporary folder
(decrypting an encrypted one there, with the backup passphrase or one it asks for), opens the
copy read-only, runs `PRAGMA integrity_check`, checks its schema against this server's (one
from an older Belay is upgraded, on the copy, to show the upgrade works; one from a newer
Belay is refused), and counts the phones, apps and parents in it with the server's own code.
It prints a short report and exits 0 if the backup restores, 1 if it doesn't:

```
/data/backups/belay-2026-11-17.db.enc: it restores.
  Encrypted: yes, and the passphrase works.
  Integrity: ok.
  Schema: version 4, the same as this server.
  In it: 2 phones, 143 apps, 2 parents.
  Newest data: Nov 17, 2026, 1:58 AM (UTC-05:00).
  Size: 1.2 MB.
Recorded as this server's latest backup check.
```

The backup itself is only read, and the temporary copy is deleted. A check of a backup in the
server's data dir is recorded: the parent page shows "last verified: 12 days ago", and one
that failed shows as a problem until a check works. It works on any computer with Belay's
code too, without a server or `BELAY_PUBLIC_URL`
(`npm run cli -- verify-backup ~/belay-2026-11-17.db.enc` in `server/`), and `-` reads the
backup from stdin (an encrypted one then needs `BELAY_BACKUP_PASSPHRASE`).

### Restore

`restore` checks a backup as `verify-backup` does, then puts it in place as `belay.db` in the
data dir. It only writes into a data dir without a database, so it can't overwrite the
family's data by mistake: move the old one aside first.

```bash
docker compose stop belay
docker compose run --rm belay sh -c 'mkdir /data/before-restore-$(date +%F) && mv /data/belay.db* /data/before-restore-$(date +%F)/'
docker compose run --rm belay node dist/cli.js restore /data/backups/belay-2026-11-17.db.enc
docker compose up -d
```

The restored database's activity log says it was restored, and from which file. The phones
reconnect by themselves (their tokens are in the backup) and apply the rules as the backup
has them, so check each phone's rules on its page. Whatever happened after the backup was
made is gone from the server; each phone sends its whole app list again within a day, and
the server fills in the changes. Without Docker: stop the service, move `belay.db*` aside,
run `BELAY_DATA_DIR=/var/lib/belay node dist/cli.js restore <backup>` as the service's user,
and start it.

### Restore drill

A backup nobody has restored is a hope. Every 3 months, restore the newest one into a
scratch server, sign in, and see the phones: the parent page reminds you, and
`docker compose exec belay node dist/cli.js restore-drill` prints these steps for the newest
backup.

1. Check it on the server (it asks for the passphrase of an encrypted one):
   `docker compose exec belay node dist/cli.js verify-backup /data/backups/belay-2026-11-17.db.enc`
2. Copy it to the computer for the drill (the server itself will do), from the folder with
   `docker-compose.yml`: `docker compose cp belay:/data/backups/belay-2026-11-17.db.enc .`
3. There, from the `server` folder of Belay's code, restore it into a scratch server with a
   volume of its own:
   ```bash
   docker build -t belay-server .
   docker volume create belay-drill
   read -rs BELAY_BACKUP_PASSPHRASE && export BELAY_BACKUP_PASSPHRASE   # for an encrypted one: type it, then Enter
   docker run --rm -i -e BELAY_BACKUP_PASSPHRASE -v belay-drill:/data belay-server node dist/cli.js restore --drill - < belay-2026-11-17.db.enc
   docker run -d --name belay-drill -p 127.0.0.1:8081:8080 -e BELAY_PUBLIC_URL=http://localhost:8081 -v belay-drill:/data belay-server
   ```
4. Open `http://localhost:8081` on that computer (for a server elsewhere:
   `ssh -L 8081:localhost:8081 <the server>` first), sign in with your usual username and
   password, and check that the phones are there.
5. Clean up: `docker rm -f belay-drill && docker volume rm belay-drill && rm belay-2026-11-17.db.enc`
6. On the real parent page, under "This server" on the Phones page, choose "We did a restore
   drill".

`--drill` marks the copy as a drill's: it sends no notifications (not even for signing in to
it), and its parent page says what it is. The phones and AI apps never reach it, since they use the real server's address.

### Off-site copies

Copying backups off the machine is the family's job; encrypt them first. Either:

- **Plain copies:** now and then, from a computer of yours, `docker compose cp` (above) the
  newest `.db.enc` file onto a USB disk or into a cloud drive you trust;
- **Continuous replication** with [Litestream](https://litestream.io) to storage you control,
  as another container with the `belay-data` volume mounted. Litestream copies the live
  database as it is, not encrypted by Belay, so use storage that encrypts with a key only you
  hold.

A backup holds everything in the database: the family's data, and the server's own secrets
(its Web Push key, and the hashes of tokens and passwords). Keep plain ones as private as the
server, and none of them in this repository.

## Health monitoring

The server checks itself every 5 minutes and says what's wrong in plain words: under "This
server" on the parent page's Phones page, through MCP (`get_server_health`), and in short on
[`/healthz`](#healthz). It checks:

| Problem | When | |
|---|---|---|
| The disk is getting full | Less than 10% free on the filesystem that holds the data dir. | Urgent under 5% |
| The database is growing fast | It grew by at least 50 MB and by half within about a day; or, at its growth over the last few days (its size is noted hourly, for 8 days), the disk fills within 30 days. | |
| No backup | No backup has worked for 2 days (on a new server, 2 days after the first parent's account). It says why the last try failed. | Urgent |
| The last backup failed | The daily backup's last try failed; it tries again an hour later. | |
| The last backup check failed | The last `verify-backup` found that a backup doesn't restore. | |
| The server's clock is off | Two or more phones that checked in within a day all report a clock more than 5 minutes off in the same direction. One phone alone could be wrong itself: that's on its own page. | |
| The hourly clean-up failed | Its last run failed for a family (that family's part rolls back; the other families' go ahead) or for the server's own part, so what's past the time it's kept may not have been deleted. The log names each family by its id (the `families` command lists them); the next run that works clears it. | |
| The database can't be opened | See below. | Urgent |

Urgent problems reach every parent's browser where [notifications](#notifications) are on,
at once and then at most once a day while they last ("The server needs you: no backup for 3
days."). The rest are in the [daily summary](#notifications), for parents who turn it on.

**When the database can't be opened or upgraded** (a migration failed, the database is from
a newer Belay, the disk refuses), the server doesn't crash and restart in a loop with nobody
told why. It keeps listening: every page says "Belay isn't working right now" with the
reason, the device API, OAuth and MCP answer 503 with `Retry-After`, and `/healthz` gives the
reason. The phones keep enforcing their rules on their own meanwhile. It tries again every 5
minutes and starts normally once the database opens; the log has the details. A failed
migration is rolled back, so the database is still as it was: go back to the previous version
([Upgrades](#upgrades)) or restore a backup.

### /healthz

`GET /healthz` needs no login and says nothing about the family. It answers 200 while the
server is running, which Docker's healthcheck relies on, with `{"ok":true}` or the most
important problem in a few words: `{"ok":false,"reason":"the last backup failed"}`.

For your own uptime monitor (Uptime Kuma, or any service that checks a URL), use
`GET /healthz?strict=1`: it answers 503, with the same body, while a problem is urgent, so the
monitor tells you even when nobody looks at the parent page.

## Upgrades

```bash
git pull
docker compose up -d --build
```

Your settings are in `.env`, `Caddyfile` and `docker-compose.override.yml`, which git doesn't
touch. (On a server set up before they were, with the address in `docker-compose.yml`
itself: put it in `.env` and any other change you made in the override, then
`git checkout docker-compose.yml` and pull.)

Back up first (`backup /data/before-upgrade.db`: the daily one may be hours old). The
database schema upgrades itself when the server starts (versioned SQL migrations in
`server/src/migrations`). If an upgrade fails, the server says so on every page and on
`/healthz` instead of starting ([Health monitoring](#health-monitoring)); the failed step was
rolled back, so check out the previous version and `docker compose up -d --build` again. A
server won't open a database from a newer version, so downgrading after a successful upgrade
means restoring a backup made before it.

## Without Docker

Node 24 LTS:

```bash
cd server
npm ci --ignore-scripts      # native modules ship prebuilt; no install scripts needed
npm run build
BELAY_PUBLIC_URL=https://belay.example.org BELAY_DATA_DIR=/var/lib/belay node dist/index.js
```

Put it behind a reverse proxy with HTTPS, as a service of its own user (a systemd unit with
`User=belay`, `StateDirectory=belay`, and `Restart=on-failure` works well).

## What it logs

Startup, the one-time setup link, "a phone enrolled", notifications that didn't go out, each
daily backup (its file name and size, or why it failed), urgent notices about the server,
why the database couldn't be opened, and errors; that a phone sent location items or call
records its rules didn't ask for, or more app changes than the server keeps, and how many; that
a phone sent a call record Belay never keeps (an emergency number, 988 or a private number),
without the number, the phone or the time of the call, since the phone shouldn't; and,
likewise, days of network activity sent while network logging was off (how many), and network
activity naming 988's websites (only that it happened), and days of mobile data use sent while
measuring was off (how many); whether Sign in with Google is on (with the redirect URI it
needs) or why it's off, and each sign-in with Google it refused, with the reason in a few words;
on a server that [hosts families](#hosting-families), how sign-up is set (or why it's closed),
that a family signed up or deleted its Belay and how many families there are now (never which,
or who), and, once a day at most, that sign-up is full; whether [Belay's chat](#belays-chat) is
on (with its model and budgets) or why it's off, each call to its model that failed, as the
Gateway's status and a short code (`chat: AI Gateway 429 rate_limit_error`), and an answer that
stopped or couldn't be saved, as the kind of error only.
Never tokens, codes, passwords, passphrases, Google's client secret, the AI Gateway key, a Google
account's address or id, browsers' push addresses, app names, domains, phone numbers, what a
parent wrote in the chat or its answers, or request bodies. The activity log
on the parent page is where parents see who did what, for as long as the family keeps it (400
days by default; the hourly clean-up deletes older entries).

## Development

```bash
cd server
npm ci --ignore-scripts
npm test                 # Vitest: device API, the policy and its long-poll, snapshots, login, CSRF, OAuth, Web Push, every MCP tool, the chat (against a stand-in for the AI Gateway), the CLI, backups and the server's health
npm run typecheck && npm run lint
BELAY_PUBLIC_URL=http://localhost:8080 npm run dev
npm run demo             # the server with a made-up family and a simulated phone (demo.md)
```

With `BELAY_PUBLIC_URL=http://10.0.2.2:8080` and `BELAY_HOST=0.0.0.0`, a debug build on
the emulator can enroll against it (debug builds allow plain http to the emulator's host).
