# Cine Ledger — AWS Deployment Guide

A complete, copy-paste, step-by-step procedure to host Cine Ledger on AWS for a
small number of users.

**Architecture (single EC2 box + managed database + object storage):**

```
                  Internet (HTTPS via Let's Encrypt)
                              │
                        ┌─────┴─────┐
                        │   Nginx   │   ← TLS + reverse proxy (on EC2)
                        └──┬─────┬──┘
                   :3000   │     │   :8000
                ┌──────────┘     └──────────┐
            Next.js frontend          FastAPI backend (uvicorn)
            (npm start)               │
                                      ▼
                       ┌──────────────────────────────┐
                       │  AWS RDS PostgreSQL (managed) │
                       └──────────────────────────────┘
                                      │
                       ┌──────────────────────────────┐
                       │  AWS S3  (file uploads +      │
                       │          nightly DB backups)  │
                       └──────────────────────────────┘
```

**What you'll create:** 1 S3 bucket for files, 1 S3 bucket for backups, 1 IAM
app user, 1 RDS PostgreSQL database, 1 EC2 instance with an Elastic IP, a free
DuckDNS hostname, and HTTPS.

**Rough cost:** ~$16/mo during the RDS free-tier year, ~$28/mo after.

> All resources must live in the **same AWS region**. This guide uses
> **`ap-south-1` (Mumbai)** to match the app defaults. Pick the region closest
> to your users and use it everywhere.

---

## Phase 0 — Prepare the code (do this on your laptop first)

The code changes are already done in this repo:

- ✅ CORS is now driven by `FRONTEND_URL` (+ optional `CORS_EXTRA_ORIGINS`) in
  `backend/main.py` — no more hardcoded localhost-only origins.
- ✅ A production-safe `backend/create_admin.py` was added (creates the admin
  **without** dropping tables — unlike `seed.py`, which wipes everything).

You still need to:

1. **Push the repo to a private GitHub repo** (easiest way to get code onto the
   server). Confirm `backend/.env` is git-ignored — never commit real secrets.
2. Have these files handy (already in `deploy/`):
   - `deploy/.env.production.example`
   - `deploy/cineledger-api.service`
   - `deploy/cineledger-web.service`
   - `deploy/nginx-cineledger.conf`
   - `deploy/backup-db.sh`

---

## Phase 1 — AWS account & region

1. Log in to the [AWS Console](https://console.aws.amazon.com/).
2. Top-right region selector → choose **Asia Pacific (Mumbai) ap-south-1**
   (or your preferred region). **Stay in this region for every step below.**
3. (Recommended) Create an **IAM admin user** for daily use instead of the root
   account: **IAM → Users → Create user** → attach `AdministratorAccess` →
   enable console access. Log out of root and use this user from now on.

---

## Phase 2 — S3 buckets (file storage + backups)

### 2a. Files bucket
1. **S3 → Create bucket.**
2. Name: `cine-ledger-files` (globally unique — add a suffix if taken, e.g.
   `cine-ledger-files-prod`). Remember the exact name.
3. Region: **ap-south-1**.
4. **Block all public access: ON** (leave checked). The app serves files through
   presigned URLs, so the bucket stays private.
5. Create.

### 2b. Backups bucket
1. **S3 → Create bucket** again.
2. Name: `cine-ledger-backups`.
3. Same region, **Block all public access: ON**.
4. Create.
5. (Recommended) Open the bucket → **Management → Lifecycle rules → Create
   rule** → name `expire-old-backups` → apply to all objects → **Expire current
   versions after 30 days**. This auto-deletes old backups so they don't pile up.

---

## Phase 3 — IAM user for the app (S3 access keys)

The app needs credentials to read/write S3. Create a dedicated, least-privilege
user.

1. **IAM → Users → Create user.**
2. User name: `cine-ledger-app`. **Do not** enable console access (programmatic
   only). Create.
3. Open the user → **Permissions → Add permissions → Create inline policy** →
   **JSON** tab → paste (replace bucket names if you changed them):
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "FilesBucket",
         "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
         "Resource": "arn:aws:s3:::cine-ledger-files/*"
       },
       {
         "Sid": "BackupsBucket",
         "Effect": "Allow",
         "Action": ["s3:PutObject"],
         "Resource": "arn:aws:s3:::cine-ledger-backups/*"
       }
     ]
   }
   ```
   Name it `cine-ledger-s3-access` → Create.
4. Open the user → **Security credentials → Access keys → Create access key** →
   choose **Application running outside AWS** → Create.
5. **Copy the Access key ID and Secret access key now** (the secret is shown
   once). You'll paste these into `.env` later.

---

## Phase 4 — RDS PostgreSQL (managed database)

1. **RDS → Create database.**
2. Choose **Standard create**, Engine: **PostgreSQL**, version **16.x**.
3. Templates: **Free tier** (or **Dev/Test** if your free tier is used up).
4. Settings:
   - DB instance identifier: `cine-ledger-db`
   - Master username: `cine_admin`
   - Master password: choose a strong password → **save it**.
5. Instance configuration: **db.t4g.micro** (Burstable, smallest).
6. Storage: 20 GB gp3, **enable storage autoscaling**.
7. Connectivity:
   - **Compute resource: Don't connect to an EC2 compute resource** (we'll wire
     the security group manually).
   - VPC: **default VPC** (the same one your EC2 will use).
   - **Public access: No.**
   - VPC security group: **Create new** → name it `cine-ledger-rds-sg`.
8. **Additional configuration** (expand this section):
   - **Initial database name: `cine_ledger`** ← important, this creates the DB.
   - **Backup: enable automated backups, retention 7 days.** ✅ (managed
     point-in-time recovery, separate from the S3 logical backups in Phase 9.)
9. **Create database.** Wait ~5–10 min until status is **Available**.
10. Open the database → copy the **Endpoint** (looks like
    `cine-ledger-db.xxxxxxxx.ap-south-1.rds.amazonaws.com`). Save it.

> You will connect RDS to EC2 in Phase 6 (step 6.3), after the EC2 security
> group exists.

---

## Phase 5 — Launch the EC2 server

1. **EC2 → Instances → Launch instance.**
2. Name: `cine-ledger-server`.
3. AMI: **Ubuntu Server 24.04 LTS** (64-bit x86).
4. Instance type: **t3.small** (2 GB RAM — comfortable for a few users).
5. Key pair: **Create new key pair** → name `cine-ledger-key`, type RSA,
   `.pem` → **download and keep it safe**. This is your SSH login.
6. Network settings → **Edit** → **Create security group** named
   `cine-ledger-ec2-sg` with these inbound rules:
   | Type  | Port | Source                |
   |-------|------|-----------------------|
   | SSH   | 22   | **My IP**             |
   | HTTP  | 80   | Anywhere (0.0.0.0/0)  |
   | HTTPS | 443  | Anywhere (0.0.0.0/0)  |
   > Do **not** open 8000 or 3000 — Nginx proxies to them internally.
7. Storage: **20 GB gp3.**
8. **Launch instance.**
9. **Give it a fixed IP:** EC2 → **Elastic IPs → Allocate Elastic IP address** →
   Allocate → select it → **Actions → Associate** → choose your instance.
   Copy this Elastic IP — it's your server's permanent public address.

---

## Phase 6 — Connect RDS to EC2 (security group rule)

Now that the EC2 security group exists, allow it (and only it) to reach RDS.

1. **RDS → Databases → cine-ledger-db → Connectivity & security →** click the
   VPC security group (`cine-ledger-rds-sg`).
2. **Inbound rules → Edit inbound rules → Add rule:**
   - Type: **PostgreSQL** (port 5432)
   - Source: **Custom** → start typing and select the **`cine-ledger-ec2-sg`**
     security group (not an IP address).
3. **Save rules.** Now your EC2 box can reach the database; nothing else can.

---

## Phase 7 — Free hostname + (later) HTTPS via DuckDNS

You don't have a domain, and Let's Encrypt won't certify a raw IP or an
`amazonaws.com` address. DuckDNS gives you a free hostname that **can** get
HTTPS. (When you buy a real domain later, just point its A-record at the same
Elastic IP and re-run certbot — nothing else changes.)

1. Go to [duckdns.org](https://www.duckdns.org) → sign in (Google/GitHub).
2. Create a subdomain, e.g. **`cineledger`** → you get
   `cineledger.duckdns.org`.
3. Set its **current ip** to your **EC2 Elastic IP** → **update ip**.

Your app will live at **`https://cineledger.duckdns.org`**.

---

## Phase 8 — Configure the server (SSH in)

From your laptop (in the folder with the `.pem`):

```bash
# Windows PowerShell: first restrict the key's permissions, then connect
ssh -i cine-ledger-key.pem ubuntu@<ELASTIC_IP>
```

> On Windows, if SSH complains the key is too open, run in PowerShell:
> `icacls cine-ledger-key.pem /inheritance:r /grant:r "$($env:USERNAME):(R)"`

### 8.1 Install dependencies
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y python3-venv python3-pip postgresql-client nginx git awscli
# Node.js 20 for Next.js
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

### 8.2 Get the code
```bash
cd /home/ubuntu
git clone https://github.com/<you>/Cine-Ledger.git
cd Cine-Ledger
```
> Private repo: use a GitHub Personal Access Token as the password, or set up a
> deploy key.

### 8.3 Verify the database connection
```bash
psql "postgresql://cine_admin:<RDS_PASSWORD>@<RDS_ENDPOINT>:5432/cine_ledger" -c "SELECT 1;"
```
You should see a `1`. If it hangs, the security group rule (Phase 6) isn't right.

---

## Phase 9 — Deploy the backend

```bash
cd /home/ubuntu/Cine-Ledger/backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

### 9.1 Create the env file
```bash
cp /home/ubuntu/Cine-Ledger/deploy/.env.production.example .env
nano .env
```
Fill in every `REPLACE_…` value:
- `DATABASE_URL` → your RDS endpoint + password (keep `+asyncpg` and DB name).
- `SECRET_KEY` → generate one: run `openssl rand -hex 32` and paste the output.
- AWS keys + `S3_BUCKET_NAME=cine-ledger-files` (from Phases 2–3).
- Mail settings (Gmail needs an **App Password**, not your login password).
- `FRONTEND_URL` and `BACKEND_URL` → `https://cineledger.duckdns.org`.

Save (Ctrl-O, Enter, Ctrl-X).

### 9.2 Create the schema + admin user (run once, on the empty DB)

This project builds the base schema from the models (`create_all`); the Alembic
migrations only apply incremental changes on top. So for a brand-new database,
run these three commands **in order**, from `backend/` with the venv active and
`.env` in place:

```bash
python init_db.py        # 1. create all tables from the current models
alembic stamp head       # 2. mark every migration as already applied
python create_admin.py   # 3. create the first admin (set creds inline)
```
Create the admin with your own credentials:
```bash
ADMIN_EMAIL='you@example.com' ADMIN_PASSWORD='AStrongPassword123!' \
  ADMIN_NAME='Admin' python create_admin.py
```
> **Order matters.** `init_db.py` creates the full current schema, so you
> `alembic stamp head` (mark as applied) rather than `alembic upgrade head`
> (which would try to re-add columns that already exist).
>
> **Never run `seed.py` in production** — it DROPS every table. It's only for
> local dev resets. Use `init_db.py` + `create_admin.py` instead (both are
> non-destructive and safe to re-run).
>
> On later deploys, when you pull new code that adds a migration, you *do* run
> `alembic upgrade head` (see "Updating the app" below).

### 9.3 Run the backend as a service
```bash
sudo cp /home/ubuntu/Cine-Ledger/deploy/cineledger-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cineledger-api
sudo systemctl status cineledger-api      # expect: active (running)
```
Quick local test:
```bash
curl http://127.0.0.1:8000/health          # -> {"status":"ok"}
```

---

## Phase 10 — Deploy the frontend

```bash
cd /home/ubuntu/Cine-Ledger/frontend
npm install
npm run build      # production build
```
Run it as a service:
```bash
sudo cp /home/ubuntu/Cine-Ledger/deploy/cineledger-web.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cineledger-web
sudo systemctl status cineledger-web       # expect: active (running)
```
The frontend already proxies `/api/*` to `127.0.0.1:8000` (see
`frontend/next.config.ts`), which is correct for this single-box setup.

---

## Phase 11 — Nginx reverse proxy + HTTPS

### 11.1 Install the proxy config
```bash
sudo cp /home/ubuntu/Cine-Ledger/deploy/nginx-cineledger.conf /etc/nginx/sites-available/cineledger
sudo sed -i 's/SERVER_NAME_HERE/cineledger.duckdns.org/g' /etc/nginx/sites-available/cineledger
sudo ln -sf /etc/nginx/sites-available/cineledger /etc/nginx/sites-enabled/cineledger
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl restart nginx
```
Now visit **`http://cineledger.duckdns.org`** — the login page should load.

### 11.2 Add free HTTPS
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d cineledger.duckdns.org
```
Answer the prompts (enter an email, agree to terms, choose to redirect HTTP→HTTPS).
Certbot edits Nginx for TLS and sets up auto-renewal. Visit
**`https://cineledger.duckdns.org`**.

---

## Phase 12 — Nightly database backups to S3

```bash
# Configure the AWS CLI with the cine-ledger-app keys (Phase 3)
aws configure        # enter Access Key, Secret, region ap-south-1, output json

# Fill in the backup script
nano /home/ubuntu/Cine-Ledger/deploy/backup-db.sh   # set DB_HOST, PGPASSWORD
chmod +x /home/ubuntu/Cine-Ledger/deploy/backup-db.sh

# Test it once — then confirm the object appears in the S3 backups bucket
/home/ubuntu/Cine-Ledger/deploy/backup-db.sh

# Schedule nightly at 2 AM
crontab -e
# add this line:
0 2 * * * /home/ubuntu/Cine-Ledger/deploy/backup-db.sh >> /home/ubuntu/backup.log 2>&1
```

**To restore** a backup later:
```bash
aws s3 cp s3://cine-ledger-backups/<file>.sql.gz - | gunzip | \
  psql "postgresql://cine_admin:<RDS_PASSWORD>@<RDS_ENDPOINT>:5432/cine_ledger"
```

---

## Phase 13 — Verify everything

1. Open **`https://cineledger.duckdns.org`** → log in with the admin you created.
2. **Change the admin password** from inside the app immediately.
3. Create a project, **upload a document** → confirms S3 works.
4. Trigger something that sends email (e.g. invite a user) → confirms SMTP.
5. Confirm a backup file landed in the `cine-ledger-backups` S3 bucket.

Debugging:
```bash
sudo journalctl -u cineledger-api -f     # backend logs
sudo journalctl -u cineledger-web -f     # frontend logs
sudo tail -f /var/log/nginx/error.log    # proxy/TLS logs
```

---

## Updating the app later (deploying new code)

```bash
cd /home/ubuntu/Cine-Ledger && git pull

# if the backend changed:
cd backend && source venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
sudo systemctl restart cineledger-api

# if the frontend changed:
cd ../frontend && npm install && npm run build
sudo systemctl restart cineledger-web
```

---

## Security checklist

- [ ] Root AWS account unused day-to-day; MFA enabled on it.
- [ ] EC2 security group: SSH limited to your IP; only 80/443 public.
- [ ] RDS: **Public access = No**; reachable only from the EC2 security group.
- [ ] `backend/.env` never committed to git; `SECRET_KEY` is a fresh random value.
- [ ] Admin password changed from the seeded default after first login.
- [ ] HTTPS enforced (certbot HTTP→HTTPS redirect).
- [ ] S3 buckets: **Block all public access = ON**.
- [ ] Backups verified to appear in S3, and a test restore tried at least once.

---

## Quick reference — what each value maps to

| Setting in `backend/.env` | Comes from |
|---|---|
| `DATABASE_URL` | RDS endpoint (Phase 4) + master password |
| `SECRET_KEY` | `openssl rand -hex 32` |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | IAM app user (Phase 3) |
| `S3_BUCKET_NAME` | `cine-ledger-files` (Phase 2a) |
| `FRONTEND_URL` / `BACKEND_URL` | `https://cineledger.duckdns.org` (Phase 7/11) |
| `MAIL_*` | Your SMTP provider / Gmail App Password |
