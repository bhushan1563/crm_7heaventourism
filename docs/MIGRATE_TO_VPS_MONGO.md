# Moving the database from MongoDB Atlas onto your own server

**Why:** the free Atlas database is full (512 MB limit). Your Hostinger server has plenty of room (50 GB disk, 36 GB free), so the
database moves there. The app, the website and every feature stay exactly as they are; only *where the data is stored* changes.

**Safety first - what protects your data:**

| Protection | How |
|---|---|
| Atlas is never changed | The move only *reads* Atlas. Your old data stays in Atlas, untouched, as a safety net. |
| Nothing can be missed | The app is switched off for the final copy (about 5-15 minutes), so nobody can save anything in between. |
| The copy is *proven* | Every stored document (including photos and encrypted chat) is read back from both databases as raw bytes and a checksum compared. One different byte stops everything. |
| Automatic undo | If anything is not identical, or the app is not healthy afterwards, the app is started again on Atlas exactly as before. If the script itself fails for any reason, it starts the app again too. |
| Extra backups | A full backup of Atlas is saved to `/var/backups/7heaven-atlas-final` (nothing ever deletes it) before the switch. |
| Private | The new database only listens on the server itself (not the internet) and needs a password. |

You do **not** need to know MongoDB. You only copy and paste a few commands and read the green/red messages.

---

## Before you start (10 minutes)

1. **Make sure the latest version is on the server.** On GitHub, the last run of "CI/CD" must show **Deploy to the server: success**.
   (If the deploy step failed with "port 22 closed", press *Re-run failed jobs*, or deploy by hand - see `docs/DEPLOYMENT.md`.)
2. **Take a snapshot** in Hostinger: *VPS -> Backups & Monitoring -> Snapshot -> Create*. It is one more safety net (it takes a few minutes).
3. **Save your secret settings somewhere safe, off the server.** Open the Web console and run:
   `cat /var/www/7heaven-crm/backend/.env` - copy the whole text into a password manager. **`CHAT_ENCRYPTION_KEY` and `JWT_SECRET` matter most:
   without the chat key, stored chat messages can never be read again.** (The move does not change these; this is just good practice.)
4. **Put a copy of your data on your own computer** (see the next section) - do this before the move, and keep doing it afterwards.
5. **Pick a quiet time** and tell the team the system will be offline for about 15 minutes.

## Keep a full copy on your own computer (do this now, and every week)

You asked for a copy of the whole database on your own computer too, so that nothing can ever be lost even if a server or a cloud
account has a problem. Two ways - both read-only for the database, both check that the copy is complete:

**A. Download the server's backups (easiest; works today and after the move).**
The server already makes a backup every night, and the move adds a full backup of Atlas. On your Windows computer, in the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\pull-server-backups.ps1 -Server root@YOUR.SERVER.IP
```

(The address is on the Hostinger VPS overview page; it asks for the server password.) The copies go to `7heaven-db-backups` in your user folder, and the
script ends with `All copies are complete and readable`. To check any backup folder yourself at any time: `node scripts/check-backup.mjs <folder>`.

**B. Directly from Atlas, right now (before the move).** Atlas only accepts connections from addresses on its *Network Access* list, which currently
holds only your server - so this computer is refused (that is good security; I tried). To allow it for a few minutes: Atlas -> *Network Access* ->
*Add IP Address* -> **Add Current IP Address** (never "Allow access from anywhere") -> Confirm. Then on your computer:

```powershell
node scripts\backup-db.mjs --dir E:\7heaven-db-backups --keep 1000
node scripts\check-backup.mjs E:\7heaven-db-backups
```

Afterwards delete your IP from the Atlas list again.

These backups hold **customer data and password hashes**: keep the folder private (not in the project folder, not in a shared drive), and
do not e-mail it. To use one: `node scripts/restore-db.mjs <backup folder> --yes` into any MongoDB (see "Backups and restore" in `docs/DEPLOYMENT.md`).

## The steps

Open hPanel -> your VPS -> **Web console** (the black terminal; you are the root user). Then:

```bash
cd /var/www/7heaven-crm
```

### Step 1 - check (reads only, changes nothing)

```bash
bash deploy/migrate-to-local-mongo.sh check
```

You should see the free disk space, "the app currently uses Atlas", and a list of every collection with its number of documents and
size (for example `guests`, `quotations`, `media` ...). Write down the **TOTAL** line - you can compare it at the end.

### Step 2 - prepare the new database (the app keeps running on Atlas)

```bash
bash deploy/migrate-to-local-mongo.sh prepare
```

It installs Docker if needed, starts MongoDB on this server, and creates two long random passwords (kept in `/root/.7heaven-mongo-credentials`,
readable only by root). You will see `ok` lines. It is safe to run again.

### Step 3 - rehearsal (the app keeps running on Atlas)

```bash
bash deploy/migrate-to-local-mongo.sh rehearse
```

A full practice copy followed by the proof. The app is still being used while it runs, so a **few documents may show as different**
("SMALL DIFFERENCES") - that is people saving things during the practice and is normal. What matters: it finishes with
`Rehearsal finished in <N> seconds`, and every collection and index is listed. The time shown is about how long the real move will take.
**If it says `NOT IDENTICAL` with a missing collection or index, or fails with a red message, stop and send the screen to your developer** -
nothing has been changed. (The real move in Step 4 stops the app first and must be exactly identical.)

### Step 4 - the real move (a few minutes offline)

```bash
bash deploy/migrate-to-local-mongo.sh cutover
```

Type `MIGRATE` and press Enter when asked. It then does six things and prints each one:

1. stops the app so no data can change
2. saves a full backup of Atlas
3. copies everything and proves it is identical
4. switches the app to the new database (the old connection line is saved as `backend/.env.before-local-mongo-<time>`)
5. starts the app and waits until it reports a connected database
6. checks that the daily backup works on the new database

At the end you see **`DONE. The app now uses the database on this server.`** If you see a red `fail`, read the message: it tells you
that the app was started again on Atlas (nothing lost, nothing changed). Send the screen to your developer.

### Step 5 - raise the photo limit

The app limits stored photos to 350 MB (that limit was made for Atlas). Now there is room:

```bash
bash deploy/migrate-to-local-mongo.sh photo-limit 10000
```

(10000 MB = about 10 GB of photos. Choose another number between 350 and 40000 if you like.)

## After the move - check everything (5 minutes)

Open the website and check: sign in; the guest list and a guest's details; open a quotation **with photos** and download its PDF;
HR: attendance, leave, payroll; **chat** (open an old conversation - old messages must be readable); the card scanner; announcements.
Then compare the numbers with what you wrote down in Step 1 (guests, quotations, users ...).

```bash
bash deploy/migrate-to-local-mongo.sh status
```

shows `the app uses the MongoDB on this server` and `the app answers and reports its database as connected`.

## If something looks wrong - go back (only in the first minutes)

```bash
bash deploy/migrate-to-local-mongo.sh rollback
```

Type `ROLLBACK`. The app points at Atlas again. **Important:** anything people saved *after* the move is in the server's database, not in Atlas,
so only roll back in the first minutes. After that, ask your developer - the data can be copied back first.

## Afterwards

- **Keep Atlas untouched for at least two weeks.** Do not delete the cluster. After that you may pause or delete it if you wish.
- **The database now exists only on this server**, so backups matter:
  - A backup runs every night at 03:15 into `/var/backups/7heaven` (the newest 14 are kept).
  - **Download copies to your own computer regularly** - once a week - with `scripts\pull-server-backups.ps1` (see "Keep a full copy on your
    own computer" above). It fetches `/var/backups/7heaven` and `/var/backups/7heaven-atlas-final` and checks them. They contain customer data: keep them private.
  - Hostinger's weekly snapshot also contains the database; keep it enabled.
- **Restore** (only if something is ever damaged): see "Backups and restore" in `docs/DEPLOYMENT.md`
  (`node scripts/restore-db.mjs /var/backups/7heaven/<folder> --yes --drop` with the app stopped).
- The new MongoDB runs in Docker with the name `7heaven-mongo` and starts again by itself after a server restart. To look at it:
  `docker ps`, `docker logs --tail 50 7heaven-mongo`, `docker stats --no-stream`.
- Memory: the database is limited to 1.8 GB so it cannot starve the app on this 4 GB server.

## What each command does, for your developer

- `scripts/migrate-mongo.mjs` copies and verifies (`--inspect` reads only, `--verify-only` proves target == source, `--drop` replaces a target).
  It uses exact BSON types, copies indexes and collection options, and compares a SHA-256 over the raw stored bytes of every document in `_id` order.
  The addresses come from `SOURCE_MONGODB_URI` / `TARGET_MONGODB_URI` and are never printed.
- `deploy/migrate-to-local-mongo.sh` orchestrates it on the server (see the comments at its top). Tested in `backend/test/integration/migrateScript.test.js`
  with two real databases, including the failure and rollback paths; `backend/test/integration/mongoCopy.test.js` tests the copy and the proof.
- The app needs no code change: it only reads `MONGODB_URI` from `backend/.env`. It uses no transactions, change streams or Atlas-only features,
  so a standalone MongoDB is enough.
