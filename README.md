# IT Case Manager

The OFC IT team's internal ticket system. Live at https://cms.organic-erp.com.

Last updated: 13 Dec 2026 (daily summary email, commit dca4f50).

## What it does

**For agents and admins**
- **Dashboard:** open, overdue and resolved counts, tickets by priority, open tickets by department (green within due date, red overdue), and opened vs resolved for the last 7 days.
- **Kanban:** Unassigned, To do, In progress, In review, Done. Drag to change status.
- **List:** tabs (including Unassigned), filters (including IT Section, with a "No section" option), search, bulk assign and bulk status. The IT Section column sorts, is matched by search and is included in the Excel export.
- **Calendar:** tickets by due date.
- **Ticket screen:** Department, Reported By with the contact's call and email buttons, Reporting Channel, timer, comments, activity, resolution.
- **IT Section** (ERP, E-Com, Infra, Retail): which IT team owns the work. Department says who raised the issue; IT Section says who in IT handles it. See "How IT Section works" below.
- **My day** and **Time report:** time worked per ticket and per agent.
- **Recurring checks:** scheduled checks that raise tickets on their own (channel "Scheduled").
- **End users:** departments, their portal logins and their contacts.
- **Admin only:** Admin panel (staff accounts), Suppliers, Invoices, CW Compass sync.
- **Daily summary email:** n8n emails an IT summary every morning at 7:00 Dubai time. See "Daily summary email" below.

**For departments (the portal)**
- One shared login per department or outlet (SZR, Greens and so on), owned by the division head.
- **Raise a ticket:** pick your own name under "Reported by", choose Low, Medium or High urgency. Department and the Portal channel are set automatically, and the ticket arrives unassigned.
- **Our tickets:** every ticket of that department, with a plain-language History, the "What IT did" resolution and comments. The department can comment but cannot change status, urgency or assignee.
- **Contacts:** the division head adds the people who may raise tickets (name and mobile required, role and email optional).

## How the portal works

1. An agent or admin goes to **End users**, creates the department and its login. The login owner is added as the first contact.
2. The division head logs in and adds the department's contacts.
3. Anyone with the shared login raises a ticket and picks their own name.
4. The ticket lands in **Unassigned** on Kanban and List, visible to every agent.
5. An agent clicks **Assign to me**, or **Assign to...** another agent. From there the normal flow applies.

Rules worth knowing:
- **Unassigned** means every To do ticket with no owner, not only portal tickets.
- On a portal ticket with no due date, the agent's first due date needs **no reason**. Every later change asks for one, as before.
- The portal History hides internal entries: due-date reasons, time added by hand and blocked close attempts.
- Removing a contact only hides it from the dropdown; old tickets keep the name.
- Departments without a login (Finance, HR and other back-office teams) can still be picked on tickets by agents.
- Portal logins are blocked from every staff page and API, and only ever see their own department's tickets. A disabled login is locked out on its next request.
- Agents cannot choose Portal or Scheduled as a channel; those are set by the system.
- No email alerts yet (agreed as out of scope for this release).

## How IT Section works

Each IT agent has a home section. Assigning a ticket to them fills the section in.

| Agent | Section | Can be changed on a ticket? |
|---|---|---|
| Thahir | E-Com | Yes (default only) |
| Santhosh | ERP | Yes (default only) |
| Naseef | Infra | No, fixed |
| Visakh | Retail | No, fixed |

- For a fixed agent the field is greyed out, and the server enforces the same rule, so an API call cannot override it.
- An unassigned ticket can have a section picked by hand.
- The rule applies wherever a ticket gets an assignee: the form, Assign to me / Assign to..., bulk assign, pressing Start on an unassigned ticket, recurring checks and follow-up tickets. It lives in one place, `backend/lib/sections.js`.
- A section change is written to the ticket's activity history.
- Home sections are set on the `User` row (`section`, `sectionFixed`). There is no admin screen for them yet; change them in the database.
- Existing tickets were back-filled from their assignee on 4 Dec 2026: 834 E-Com, 901 ERP, 281 Infra, 609 Retail, 18 unassigned left blank. Older tickets of Thahir and Santhosh may sit in the wrong one of their two sections.

## Data model (main points)

- `Role`: ADMIN, AGENT, PORTAL. A PORTAL user has a `departmentId` and an `ownerMobile`.
- `Department`: name (unique), active.
- `Contact`: name, role, mobile, email, active, belongs to a department.
- `Ticket`: `departmentId`, `contactId`, `reportedBy` (text), `channel` (CALL, WALK_IN, WHATSAPP, EMAIL, SELF, PORTAL, SCHEDULED), status TODO, IN_PROGRESS, IN_REVIEW, DONE, priority LOW, MEDIUM, HIGH, CRITICAL.
- `Ticket.section` and `User.section`: ERP, ECOM, INFRA, RETAIL, ENDPOINT (nullable; ENDPOINT is "Endpoint Support", no migration needed since the column is a string). PC Health tickets (`pcId` set) start in ENDPOINT and are exempt from `sectionFixed`: reassigning keeps their section, and the agent can still change it (`lib/sections.js`). `User.sectionFixed` marks a fixed home section. Added by migration `20261204000001_it_section` (columns only, matched the four agents by id and name).
- The old `requestor` column is kept but no longer used. Migration `20261203000001_department_portal` copied each old Requestor name into Reported By. Department is blank on old tickets until an agent fills it in.

## Code layout

```
backend/
  server.js            Express entry, mounts every route under /api
  seed.js              Creates admin@company.com ONLY when no admin exists
  middleware/auth.js   requireAuth / requireAdmin (staff only), requirePortal
  prisma/              schema.prisma and migrations
  routes/
    tickets.js         tickets CRUD, department and contact fields, unassigned queue
    departments.js     staff side: departments, contacts, portal logins
    portal.js          portal side: contacts, tickets, history, comments
    timer.js, reports.js, checks.js, comments.js, users.js, auth.js
    suppliers.js, invoices.js, compass.js, ai.js
  lib/dailyreport.js   builds the daily summary JSON (read-only)
n8n/
  build-email.js       master copy of the n8n "Build Email" code
  preview.js           local preview: node n8n/preview.js daily.json out.html
  live-report-token.env  copy of the live REPORT_TOKEN (git-ignored)
frontend/src/
  pages/               Dashboard, KanbanBoard, ListView, CalendarView, MyDay,
                       TimeReport, ChecksSchedule, EndUsers, PortalPage,
                       CreateTicketForm, AdminPanel, Login, ...
  components/          TicketModal, DeptFields, TicketCard, TicketTimer, Navbar, ...
  styles/global.css    FMS light theme (green #0A5C2E on cream #F6F4EE)
staging/               local test copy scripts (git-ignored)
```

Portal logins use a username (for example `szr`), staff use their email. Both go through the same login page; portal users are sent straight to `/portal`.

## Staging (on Sreyas's PC)

Test every change here before live.

- `staging/start.ps1` starts the local copy: database on port 5433, backend on 3001, frontend on http://localhost:5173.
- `staging/stop.ps1` stops it.
- `staging/refresh-db.ps1` replaces the staging database with a copy of live (read-only on live). Stop the staging backend first. This wipes all test data, including the test logins below, which then need re-creating.
- Test logins: `stg-agent@test.local` and `stg-admin@test.local`, password `stagingtest`. Department logins are whatever you create under End users.
- Build check: `npx vite build` in `frontend/`.

## Deploying to live

Live runs in Docker on the EC2 server (54.169.119.103): containers `db`, `backend`, `frontend` and `nginx`. Database migrations run automatically when the backend starts.

1. Test on staging.
2. Commit and push to GitHub `main` (aivarya account).
3. SSH in with the `Case_Management.pem` key as `ubuntu`, then `cd ~/Case_Management`.
4. **Back up first:**
   `docker compose exec -T db pg_dump -U postgres casemgmt | gzip > ~/backups/casemgmt-<label>-<date>.sql.gz`
   Keep a copy on this PC in `staging/live-backups/`.
5. `git pull --ff-only origin main && docker compose up -d --build backend frontend`
   Then `docker compose restart nginx`: nginx keeps the old container addresses and the whole site returns 502 until it restarts (seen 13 Dec 2026).
6. Check `docker compose logs backend` shows the migrations applied, then open the site and log in.

Never commit `certs/`, `.pem` files or `staging/`.

Nightly backups on live (since 11 Dec 2026): cron runs `~/bin/casemgmt-backup.sh` at 22:00 UTC (02:00 Dubai), writing `~/backups/casemgmt-nightly-<date>.sql.gz` and logging to `~/backups/backup.log`. Nightly dumps older than 14 days are deleted; the manual pre-deploy dumps are never touched. These copies sit on the same server, so they do not protect against losing the instance itself.

Off-server copy (since 11 Dec 2026): the office server 10.31.7.39 pulls the newest nightly into `E:\Backup\casemgmt-<yyyyMMdd>.sql.gz` at 02:15 UAE (task "Fetch Case Manager Backup", script `E:\Scripts\CaseManagerBackup\Fetch-CaseManagerBackup.ps1`, log `E:\Backup\fetch-log.txt`). It uses its own key (comment `casemgmt-backup-fetch@39` in `~/.ssh/authorized_keys`), forced to `~/bin/casemgmt-latest.sh`: that key can only download the newest backup, and the script refuses if the newest is over 6 hours old. To revoke, delete that line. The kit is in `backup-fetch/` (git-ignored, holds the private key).

Verified on 39 on 11 Dec 2026 15:57: `OK casemgmt-20261211.sql.gz 514874 bytes`, same size as the source, and the task "Fetch Case Manager Backup" is created (daily 02:15, SYSTEM). The kit folder is locked to Administrators and SYSTEM. Each night, check that a new `OK` line appears in `E:\Backup\fetch-log.txt`; a `SKIPPED` line means today's file was already there, and a `FAILED` line gives plink's reason.

Notes for the 39 server (Server 2008 R2, PowerShell 2.0):
- Scripts started by name are blocked by execution policy; always run `powershell -NoProfile -ExecutionPolicy Bypass -File <script>` (the task does this).
- No `Get-ChildItem -File` and no `Register-ScheduledTask`; use `schtasks`.
- `cmd /c` with a long command fails there with "The input line is too long", so the script starts plink directly and writes the stream itself.
- In PowerShell, quote icacls grants: `"Administrators:(OI)(CI)F"`.
- The earlier route (copy to `\\10.31.7.39\IT-Dept\Case Manager Backups`, then a move task) was dropped the same day. Remove the "Move Case Manager Backups" task, `E:\Scripts\Move-CaseManagerBackups.ps1` and that share folder if they are still there; never put backups on the IT-Dept share, which other PCs can read.
- `E:\Backup` is never pruned (about 0.5 MB a night).

PC Health on live: the enrolment code is `APC_ENROLL_CODE` in `~/Case_Management/.env` on the server (not in git). The script the PCs download is `~/Case_Management/apc/APC_Health.ps1`, mounted read-only into the backend. To update it, copy the master `Endpoint/APC_Health.ps1` there with scp; no restart needed, every PC picks it up on its next daily run. On the PC the script presents itself as an Acronis add-on: the setup screen shows only a short status, the tasks are `\Acronis\Acronis Agent Sync` (daily report) and `\Acronis\Acronis OneDrive Helper`, and results are only in Case Manager. Run it with `-Detail` to see the full result table (admin only).

## Daily summary email

Every morning at 7:00 Dubai time the n8n workflow **"IT Case Manager - Daily Summary Email"** (n8n.sreyx.com, id `l2cc49OSD8HeaD01`, active since 13 Dec 2026) reads `GET https://cms.organic-erp.com/api/reports/daily` and emails the result from no-reply@organicfoodsandcafe.com to sreyas@organicfoodsandcafe.com.

The email covers the previous day (Dubai) and has a "Needs you today" box followed by four sections:
1. **PC Health:** P1 and P2 PCs, the top findings, P1 by department, P1 PCs with no ticket, gaps and silent PCs. Office PCs only, with exclusions applied, using the same rules as the PC Health page.
2. **Tickets:** open and overdue per agent (most first), the oldest overdue tickets, and tickets created and closed that day.
3. **CW Compass:** the six headline counts, "Waiting on us" (longest wait first) and "Chase CW" (urgent first, then longest silent), in tables. Same rules as the CW Compass page.
4. **Department:** timers left running, closes the PC's next report still flags, agents with no activity, and checks due today.

How it fits together:
- The endpoint is read-only and needs header `X-Report-Token` equal to `REPORT_TOKEN` in the server `.env`. Wrong or missing token gives 401; with `REPORT_TOKEN` unset it gives 503 (switched off). `?day=YYYY-MM-DD` reports another day.
- n8n sends the token from its credential "Case Manager report token". To change the token, update both the server `.env` (then restart the backend) and that credential. The local copy is `n8n/live-report-token.env`.
- n8n retries the fetch 3 times. If it still fails, you get an email "IT daily summary failed to build" with the error. A 404 "Cannot GET" means the route is not on the server; a 401 means the tokens differ.
- To change the email layout, edit `n8n/build-email.js`, check it with `n8n/preview.js`, then paste it into the workflow's "Build Email" step. The n8n copy is what runs.

## Release history

| Date | Change |
|---|---|
| 13 Dec 2026 22:00 UAE (latest) | Daily summary email (commit dca4f50): read-only `GET /api/reports/daily` (token `REPORT_TOKEN`) for the n8n morning email; workflow switched on for 7:00 Dubai. Pre-deploy backup `casemgmt-pre-dailyreport-20261213-1800.sql.gz` (copy in `staging/live-backups/`). After the rebuild the site gave 502 for about 2 minutes until nginx was restarted. No migration. |
| 12 Dec 2026 02:00 UAE | Login hardening (commit eb47872): login and change-password reject non-text email or password with 400 instead of 500; malformed JSON returns 400 "Invalid request body" instead of a stack trace. Deployed unattended by a one-off timer, then 67 OS updates (Docker 29.10, containerd 2.4, systemd and others) and a reboot onto kernel 7.0.0-1021-aws, the first restart in 193 days. All 4 containers came back by themselves. Backup was that night's nightly `casemgmt-nightly-20261211-2200.sql.gz`. Log in `~/backups/deploy-loginfix.log`. 13 updates held back by Ubuntu's phased rollout, left for a later upgrade. No migration. |
| 9 Dec 2026 | PC Health view switch: Office PCs / POS tills / Everything at the top of the page. Default Office; counts and every filter chip follow the chosen view; choice remembered per browser and settable with `?view=office|pos|all`. POS tag shown only in Everything. Replaces the "POS tills" chip. No migration. |
| 9 Dec 2026 (later) | PC Health POS profile: APC_Health.ps1 v1.6, tills set up with `-Setup -Profile POS` (saved on the PC). POS mode skips Acronis, Office, OneDrive, Data, screen lock, BitLocker and local admins, and checks Defender, the OB Hardware Manager (Java, port 8090), the CW Hardware Controller (CWHCPOS.exe, 127.0.0.1:8070), startup shortcuts, Chrome, Java and time sync. Portable AnyDesk and RealVNC 4 are allowed on tills; old Java is kept for OB; the check starts Windows Time by itself if it is off. New P1 to P3 rules in `pcchecks.js`, "POS tills" filter and POS tag on the PC list. No migration. |
| 9 Dec 2026 | PC Health priority levels: every flagged check carries P1 (exposed now: antivirus, Acronis services, updates 60+ days, firewall off), P2 (updates 35+ days, local admins, restart, Remote Desktop, disk), P3 (activation, Office licence, OneDrive, BitLocker, unapproved remote tools) or P4 (housekeeping). Set server-side in `backend/lib/pcchecks.js`, so levels change without a PC rerun. Colour-coded badge per finding, findings sorted by level, new sortable Priority column on the PC list (default order puts P1 PCs first). No migration. |
| 8 Dec 2026 | PC Health: "Exclude selected" excludes several ticked checks on a PC in one go with one reason and mode; checkboxes now also cover report-only checks and checks with an open ticket (Assign still takes only assignable ones). Frontend only, no backup needed. |
| 7 Dec 2026 (later) | PC Health exclusions: admin excludes a FAIL/WARN check per PC with a reason, "until the finding changes" or "always"; excluded checks leave counts, Needs attention and gap flags; fleet-wide Exclusions tab on the list page. Script counts only users with a desktop open (an account used for "Run as administrator" is no longer checked). Migration `20261207000001_pc_exclusion` (additive). |
| 7 Dec 2026 | PC Health (admin only): PCs enrol with APC_Health.ps1 -Setup and report daily; admin assigns selected issues as one ticket per PC (channel PC Health, section Endpoint Support); closed tickets re-checked on the next report and gaps flagged; PCs silent 3 days flagged. Migration `20261206000001_pc_health` (additive). Pre-deploy backup `casemgmt-predeploy-pchealth-20261207-0643.sql.gz`. |
| 4 Dec 2026 (later) | IT Section filter, sortable column, search match and Excel export column on the List view (commit 34b1d79). Frontend only, no backup needed. |
| 4 Dec 2026 | IT Section (ERP, E-Com, Infra, Retail) on tickets, filled from the assignee; Naseef and Visakh fixed, Thahir and Santhosh changeable (commit 5a093d5). Pre-deploy backup `casemgmt-predeploy-section-20261204-0504.sql.gz`. |
| 3 Dec 2026 (later) | Disabled users hidden from the Assignee filters on Kanban, Calendar and List, and from List's bulk "Set assignee" (commit 31f02d4). Pre-deploy backup `casemgmt-predeploy-hidedisabled-20261203-1439.sql.gz`. |
| 3 Dec 2026 | Department portal, End users, Unassigned queue, Assign to me / Assign to..., Department replaces Requestor, portal ticket history, first due date without a reason, dashboard "Open tickets by department". Also timer, My day, Time report, Recurring checks and the redesigned Dashboard, Kanban, Calendar, List and ticket screens. Placeholder accounts admin@company.com and test@ofc.com removed; seed no longer re-creates the default admin on every restart. Pre-deploy backup `casemgmt-predeploy-portal-20261203-0819.sql.gz`. |
| Oct 2026 | CW Compass sync. |
| Apr 2026 | Suppliers and invoices. |
| Mar 2026 | First release: tickets, Kanban, Calendar, comments, admin panel. |

## Open items

- Create the real department logins on live (SZR, Greens and the other outlets).
- Fill Department on old tickets as agents touch them.
- Correct the section on older Thahir and Santhosh tickets where the back-fill guessed wrong.
- IT Section is not yet on Kanban or the Dashboard (a "tickets by section" chart is the obvious next step), and has no admin screen.
- Not built yet: Type / Site / System fields, a sidebar, stopping the timer when a ticket is reassigned, email alerts.
- Daily summary: ticket numbers are plain text because the CMS has no link to a single ticket; a `/tickets/:id` route would let the email link to each one.
