# Contabo VPS Deployment Guide

Google Play privacy / Data safety checklist: [`PLAY-CONSOLE.md`](./PLAY-CONSOLE.md)  
(Public URLs: `/privacy`, `/terms`, `/delete-account` on the website.)

**Recommended layout: ek hi server pe sab kuch.**

| Cheez | Kahan (same VPS) |
|-------|------------------|
| Nest API + Socket.IO | Docker `backend` → `:3000` |
| PostgreSQL | Docker `postgres` (internal network) |
| Public website (`web/`) | **Vercel** (`web/` → `dist`) *or* Nginx on this VPS |
| API hostname | Nginx proxies `api.yourdomain.com` → `:3000` |
| Voice (mediasoup) | Same VPS, UDP `40000–40200` |
| Mobile app | APK users’ phones; talks to `https://api.yourdomain.com` |

Marketing site ab **Vercel** pe chal sakti hai (`web/vercel.json` SPA rewrites).  
Optional Cloudflare DNS/proxy for the **API VPS** only: [`DEPLOY-CLOUDFLARE.md`](./DEPLOY-CLOUDFLARE.md).

This guide: fresh Ubuntu VPS pe Docker backend, phir Nginx pe site + API.

---

## 1. First-time VPS setup

```bash
# Log in as root (Contabo sends SSH credentials by email)
ssh root@YOUR_SERVER_IP

# Create a non-root deploy user
adduser deploy
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy/.ssh

# Log out of root, re-login as deploy
exit
ssh deploy@YOUR_SERVER_IP
```

### Install Docker

```bash
# Remove old versions if any
sudo apt-get remove docker docker-engine docker.io containerd runc

# Install
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | \
  sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Allow deploy user to run docker without sudo
sudo usermod -aG docker deploy
newgrp docker

# Verify
docker --version
docker compose version
```

---

## 2. Deploy the project

```bash
# On the VPS, clone the repo (or copy files via rsync/scp)
git clone https://github.com/YOUR_ORG/team-coach.git /srv/team-coach
cd /srv/team-coach

# Create the postgres-backups directory (compose bind-mounts it)
mkdir -p postgres-backups

# Copy the env template and fill in secrets
cp backend/.env.production.example backend/.env.production
nano backend/.env.production   # or vim, whatever you prefer
```

**Required values to fill in `backend/.env.production`:**

| Key | What to put |
|-----|-------------|
| `POSTGRES_PASSWORD` | A long random string (e.g. `openssl rand -hex 32`) |
| `JWT_SECRET` | 64 random chars (e.g. `openssl rand -hex 32`) |
| `GOOGLE_CLIENT_ID/SECRET` | From Google Cloud Console |
| `GOOGLE_CALLBACK_URL` | `https://api.yourdomain.com/auth/google/callback` |
| `CORS_ORIGIN` | Your frontend URL |
| `MEDIASOUP_ANNOUNCED_IP` | Your server's public IP |
| `GEMINI_API_KEY` | From Google AI Studio |
| `RESEND_API_KEY` | From resend.com |

---

## 3. Build and start

```bash
cd /srv/team-coach

# First deploy — builds Docker image, starts postgres + backend
docker compose -f docker-compose.prod.yml up -d --build

# Check logs
docker compose -f docker-compose.prod.yml logs -f
```

Prisma migrations run automatically on startup (`RUN_MIGRATIONS=true` in the env file).  
You can also run them manually at any time:

```bash
docker compose -f docker-compose.prod.yml exec backend npx prisma migrate deploy
```

---

## 4. Updating after a code change (zero-downtime)

**Do not change `JWT_SECRET` on deploy.** Mobile stays logged in for ~30 days; a new secret invalidates every token and force-logs everyone out.

### 4a. One-time Nginx prep (needed once per VPS)

Create the upstream snippet the deploy script rewrites:

```bash
sudo mkdir -p /etc/nginx/snippets
sudo tee /etc/nginx/snippets/team-coach-api-upstream.conf >/dev/null <<'EOF'
# Managed by scripts/deploy-backend.sh during deploys.
upstream team_coach_api {
    server 127.0.0.1:3000;
    keepalive 32;
}
EOF
```

In `/etc/nginx/sites-available/team-coach`, for the API server block:

1. Add `include /etc/nginx/snippets/team-coach-api-upstream.conf;`
2. Change `proxy_pass http://127.0.0.1:3000;` → `proxy_pass http://team_coach_api;`

Keep your existing `Upgrade` / `Connection` WebSocket headers as they are.

```bash
sudo nginx -t && sudo systemctl reload nginx
```


### 4b. Deploy (keeps API up — no maintenance logout)

```bash
cd /srv/team-coach
git pull origin main
./scripts/deploy-backend.sh
# Optional: follow primary logs
docker compose -f docker-compose.prod.yml logs -f backend
```

What the script does:

1. Builds the new image while the **old** container still serves `:3000`
2. Starts a **standby** API on `127.0.0.1:3001` from the new image
3. Points Nginx at `:3001` → reload
4. Recreates the primary `backend` on `:3000` (mediasoup ports move here)
5. Points Nginx back at `:3000`, removes standby

Mobile users **stay logged in**. Chat/REST keep working through the standby.
Active **voice** calls drop during step 4 only (one UDP port range).

### 4c. Emergency / first boot (brief downtime OK)

```bash
docker compose -f docker-compose.prod.yml up -d --build backend
```

Postgres data is in a named Docker volume and is **not affected** by rebuilds.

---

## 5. Set up Nginx + HTTPS — site + API on the same VPS

> Optional Cloudflare in front of **this same box**:
> [`DEPLOY-CLOUDFLARE.md`](./DEPLOY-CLOUDFLARE.md).  
> Voice UDP still hits the VPS IP (`MEDIASOUP_ANNOUNCED_IP`).

### 5a. Build the website onto the VPS

```bash
cd /srv/team-coach/web
npm ci
# Point the site at your API on the same machine / domain
echo 'VITE_API_BASE_URL=https://api.yourdomain.com' > .env.production
npm run build
# dist/ is what Nginx will serve
sudo mkdir -p /var/www/sacred-esports
sudo rsync -a --delete dist/ /var/www/sacred-esports/
```

After web code changes: `npm run build` + `rsync` again (API rebuild alag — §4).

### 5b. Nginx: apex = static site, api = Nest

```bash
sudo apt-get install -y nginx certbot python3-certbot-nginx
sudo nano /etc/nginx/sites-available/team-coach
```

Paste (replace `yourdomain.com`):

```nginx
# ── Public website (same VPS) ─────────────────────────────────
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;

    root /var/www/sacred-esports;
    index index.html;

    # SPA (React Router) — unknown paths → index.html
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Optional: APK / static downloads under dist already
    location /downloads/ {
        try_files $uri =404;
    }
}

# ── API + WebSocket / SSE (same VPS) ──────────────────────────
server {
    listen 80;
    server_name api.yourdomain.com;

    # REQUIRED for media uploads. nginx default is 1 MB; API allows up to 100 MB.
    client_max_body_size 110m;
    client_body_timeout  300s;
    proxy_send_timeout   300s;

    # Upstream file rewritten by ./scripts/deploy-backend.sh during deploys.
    include /etc/nginx/snippets/team-coach-api-upstream.conf;

    location / {
        proxy_pass         http://team_coach_api;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection "upgrade";
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400;   # WebSocket / SSE
    }
}
```

```bash
sudo ln -sf /etc/nginx/sites-available/team-coach /etc/nginx/sites-enabled/
# default site hata do agar clash ho
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx

# One cert for site + API (auto-renews)
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com -d api.yourdomain.com
```

### 5c. DNS (domain → issi VPS)

Registrar / Cloudflare DNS:

| Type | Name | Value |
|------|------|--------|
| A | `@` | VPS public IP |
| A | `www` | VPS public IP |
| A | `api` | VPS public IP |

### 5d. Backend env (same box)

`backend/.env.production`:

```env
GOOGLE_CALLBACK_URL=https://api.yourdomain.com/auth/google/callback
CORS_ORIGIN=https://yourdomain.com,https://www.yourdomain.com
WEB_PUBLIC_URL=https://www.yourdomain.com
MEDIASOUP_ANNOUNCED_IP=<VPS_PUBLIC_IP>
```

Mobile production API base URL bhi `https://api.yourdomain.com`.

### Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
# Allow mediasoup UDP range (voice calls)
sudo ufw allow 40000:40200/udp
sudo ufw allow 40000:40200/tcp
sudo ufw enable
```

### Media uploads (chat photos / videos / avatars)

Without `CLOUDINARY_*` the API writes uploads to `MEDIA_UPLOAD_DIR` on local disk.

- **Contabo / this compose file:** fine — `uploads` is a named Docker volume, survives deploys.
- **Render (or any PaaS):** NOT fine — the container disk is wiped on every restart /
  free-tier spin-down, so chat images and avatars 404 within minutes. Set the four
  `CLOUDINARY_*` env vars there (free tier at cloudinary.com) or move to the VPS.
  The backend logs a warning at startup in production when Cloudinary is off.

### Voice (mediasoup) checklist

Voice signaling goes over the normal API port, but the **audio itself** goes
over WebRTC on ports 40000–40200. All three must be true or you get
"connected" with no sound:

1. `backend/.env.production` → `MEDIASOUP_ANNOUNCED_IP=<VPS public IP>` (not 127.0.0.1)
2. `docker-compose.prod.yml` publishes `40000-40200` udp+tcp on the backend service (already done)
3. Firewall (ufw above, **and** the Contabo panel firewall if enabled) allows the same range

Verify after `docker compose up`:

```bash
docker compose -f docker-compose.prod.yml logs backend | grep -i mediasoup
# expect: "mediasoup worker started" — if you see "did not start", the worker
# binary is missing (image must be Debian/glibc, see backend/Dockerfile)
```

Render (and most PaaS free tiers) cannot host this: they don't expose UDP
port ranges. Either run the backend on a VPS like this, or set
`VOICE_SELF_HOSTED=false` and use hosted LiveKit.

### Render web service (API only)

If deploy dies with `Cannot find module '.../backend/dist/main'`, the build
never wrote `dist/` (or Start used a path that expects a local `.env` file).

In the Render dashboard for the API service:

| Setting | Value |
|--------|--------|
| Root Directory | `backend` |
| Build Command | `npm ci && npm run build` |
| Start Command | `npx prisma migrate deploy && npm run start:prod` |

`npm run build` runs `prisma generate && nest build`.  
`start:prod` is `node dist/main` (env vars come from Render — no `.env.production` file).

Also set `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN`, etc. in Render env.
Use LiveKit (`VOICE_SELF_HOSTED=false`) on Render; self-hosted mediasoup needs UDP.

### Keeping the free Render backend awake

Render's free plan spins a web service down after **15 minutes** with no
inbound traffic; the next request then waits ~1 minute for spin-up. Since
Feb 2026 WebSocket traffic counts as activity too, but an idle app sends
none.

**`.github/workflows/keep-alive.yml` does not solve this, and never did.**
GitHub Actions schedules are best-effort — runs are queued on shared runners
and silently dropped under load. Measured on this repo (2026-11-16 → 11-23),
the `*/10` cron that should fire 144×/day actually fired **~7×/day, with gaps
of 4–10 hours**. Every run reported success, so the Actions tab looked healthy
while the service was asleep most of the day. Do not trust a green Actions tab
as evidence of uptime — check `uptime` in the `/health` response instead:

```bash
curl -s https://api.sacredesports.com/health
```

`{"status":"ok","uptime":8234,...}` means the process started 8234s (2h17m)
ago. A number that keeps resetting to near-zero = it is sleeping.

#### The fix: an external uptime monitor

Use a real monitoring service — they exist for exactly this, are free at this
volume, and fire on time. Any of these work:

| Service | Free interval |
|---------|---------------|
| cron-job.org | 1 min |
| UptimeRobot | 5 min |
| Better Stack | 3 min |

Point it at `https://api.sacredesports.com/health`, method GET, expect HTTP
200. Nothing else to configure — the endpoint is deliberately dumb (no DB
touch), so pinging it is cheap.

#### The 750-hour budget — how long you can actually stay awake

Render grants **750 free instance hours per workspace per calendar month**.
Exhaust them and every free web service in the workspace is **suspended until
the next month**.

Only **free web services** burn these hours, and only while awake — a
spun-down service costs nothing. Free Postgres, static sites and cron jobs do
not count. So the whole budget is "how many hours a month is the API awake",
shared across every free web service on the account (this project should have
exactly one: the API).

**24/7 is technically possible, but it is a trap:**

| Month | 24/7 costs | Margin left |
|-------|-----------|-------------|
| 28 days | 672 h | 78 h (10%) |
| 30 days | 720 h | 30 h (4%) |
| **31 days** | **744 h** | **6 h (0.8%)** |

Six hours of headroom in a 31-day month. One redeploy with overlapping
instances, or a second free web service added later, and the API is suspended
until the 1st — with no warning beyond an email.

**Budget with a safety margin** (worst case, 31-day month):

| Safety margin | Hours/month | Hours/day | Sleep/day |
|---------------|-------------|-----------|-----------|
| 0% | 750 | 24.2 | none |
| 10% | 675 | 21.8 | 2h 15m |
| **20%** | **600** | **19.4** | **4h 40m** |
| 30% | 525 | 16.9 | 7h |

Remember the service stays awake **15 minutes after the last request**, so an
N-hour ping window costs N + 0.25 h/day, and any real user outside the window
wakes it for another 15 minutes.

#### Recommended: an 18-hour window, 08:00–02:00 IST

| Ping window | 31-day month | Margin |
|-------------|--------------|--------|
| 24 h | 744 h | 6 h |
| 20 h | 628 h | 122 h |
| **18 h** | **566 h** | **184 h (25%)** |
| 16 h | 504 h | 246 h |

18 hours covers every hour anyone actually plays, leaves 184 h for off-window
wake-ups (a night visitor costs 15 min; even five a night is only 39 h/month),
and survives a 31-day month with room for redeploys.

Set it up on **cron-job.org** (free, and unlike UptimeRobot's free plan it
lets you restrict the schedule to specific hours):

| Field | Value |
|-------|-------|
| URL | `https://api.sacredesports.com/health` |
| Method | GET |
| Schedule | Every 5 minutes |
| Hours | `8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,0,1` |
| Timezone | Asia/Kolkata |

The 02:00–08:00 IST gap is the only time anyone pays a cold start, and the app
already explains that wait (`ServerWakingNotice` on the auth screens, driven
by `useServerWarmup`).

Check **Render dashboard → Billing → Free instance hours** around the 20th of
the month. On this schedule it should read roughly 370–400 h. If it is tracking
toward 750, something else in the workspace is burning hours.

If you want genuine 24/7 with no quota maths, that is the VPS, not Render.

---

## 6. Database backups

```bash
# Manual backup — saved to postgres-backups/ on the host
docker compose -f docker-compose.prod.yml exec postgres \
  pg_dump -U team_coach team_coach > postgres-backups/backup-$(date +%Y%m%d-%H%M%S).sql

# Restore a backup
cat postgres-backups/backup-YYYYMMDD-HHMMSS.sql | \
  docker compose -f docker-compose.prod.yml exec -T postgres \
  psql -U team_coach team_coach
```

Add a cron job for daily auto-backups:

```bash
crontab -e
# Add:
0 2 * * * cd /srv/team-coach && docker compose -f docker-compose.prod.yml exec -T postgres pg_dump -U team_coach team_coach > postgres-backups/backup-$(date +\%Y\%m\%d-\%H\%M\%S).sql
```

---

## 7. Optional: pgAdmin web UI

```bash
# Start pgAdmin (accessible at http://YOUR_SERVER_IP:5050)
docker compose -f docker-compose.prod.yml --profile pgadmin up -d pgadmin
```

> **Security**: pgAdmin is not behind SSL here. Either put it behind Nginx with auth or only open port 5050 temporarily via `ufw` when you need it.

---

## 8. Useful commands

```bash
# See all container statuses
docker compose -f docker-compose.prod.yml ps

# Backend logs (live)
docker compose -f docker-compose.prod.yml logs -f backend

# Postgres logs
docker compose -f docker-compose.prod.yml logs -f postgres

# Open a psql shell
docker compose -f docker-compose.prod.yml exec postgres psql -U team_coach team_coach

# Restart a single service
docker compose -f docker-compose.prod.yml restart backend

# Stop everything (data volumes are preserved)
docker compose -f docker-compose.prod.yml down

# Stop everything AND delete volumes (DESTRUCTIVE — loses all DB data)
docker compose -f docker-compose.prod.yml down -v
```

## Releasing a new APK (in-app update popup)

The website download is automatic. A push to `development` or `main` that
changes `mobile/` runs `.github/workflows/android-apk.yml`, which replaces
`SacredTeamCoach.apk` on the `mobile-latest` GitHub release. The home page
and `https://sacredesports.com/app-release.apk` both serve that file.

The in-app "Update available" popup is separate. It only appears after the
API env below is newer than the installed app:

1. Bump `version` in `mobile/app.config.ts` (e.g. `1.0.2` → `1.0.3`) and push
   `mobile/` so the workflow publishes the APK. **Keep the debug signing
   config** — CI signs with the same debug keystore as local release builds.
   Android refuses to update an app over a build signed with a different key.
2. The public download URL is already
   `https://sacredesports.com/app-release.apk` (redirects to the release asset).
3. In `backend/.env.production` set:
   ```
   APP_LATEST_VERSION=1.0.3
   APP_APK_URL=https://sacredesports.com/app-release.apk
   APP_UPDATE_NOTES=Guild voice, game invite links
   # optional: builds older than this cannot dismiss the popup
   APP_MIN_VERSION=1.0.2
   ```
4. Apply it: `docker compose -f docker-compose.prod.yml up -d` (a plain `restart`
   does not re-read the env file).
5. Check: `curl "https://<api>/app/update?version=1.0.0"` → `"updateAvailable": true`.

Only builds that already contain this feature can show the popup, so the first
build with it must still be shared manually.

---

## 7. Platform admin

A platform admin sees every org's data through `/admin` (web sidebar →
**Admin**, mobile drawer → **Platform › Admin**). It is separate from org
roles — owning a team does not grant it, and an admin is not automatically a
member of anything.

### Granting it

There is no API for this, by design. Run it on the server, against the
database:

```bash
cd backend
npm run admin:list
npm run admin:grant  -- someone@example.com
npm run admin:revoke -- someone@example.com
```

The user has to have signed up first — the script flips a flag on an
existing account, it does not create one.

For stage/production, swap the env file the script loads:

```bash
dotenv -e .env.production -- ts-node scripts/platform-admin.ts grant someone@example.com
```

### Why it can't be bypassed

- **The flag lives only in the database.** `User.isPlatformAdmin` has no DTO,
  no endpoint and no profile field that writes it. The global
  `ValidationPipe` runs with `forbidNonWhitelisted`, so sending
  `isPlatformAdmin` in any request body is a 400, not a silent no-op.
- **It is never read from the token.** `JwtStrategy.validate` loads it from
  the database on every single request. A JWT with `isPlatformAdmin: true`
  forged into its claims — even one signed with the real secret — gets a 403,
  because nothing reads that claim. There is a test for exactly this.
- **`PlatformAdminGuard` fails closed.** It requires the literal boolean
  `true`; a missing or oddly-typed value is refused.
- **Revoking is immediate.** Since the flag is re-read per request, revoking
  takes effect on the admin's next call — no waiting for a token to expire.
- **The client flag is cosmetic.** `isPlatformAdmin` in `/auth/me` only
  decides whether the Admin link renders. Faking it in devtools shows the
  link and then 403s on every call behind it.

`/admin` is read-only today. Keep it that way unless there's a real need —
a cross-org write path is a much bigger blast radius than a read one.
