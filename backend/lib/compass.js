// CW Compass client and sync (compass.cwsuite.com, the vendor's support portal).
//
// Read-only. One login per sync through the portal's own NextAuth credentials flow, then
// its JSON API. Login is never retried: a wrong password must not lock the account.
//
// Two portal fields are unreliable and are recomputed here:
// - updatedAt: CW bulk-touches open tickets, so "last activity" comes from the notes thread.
// - slaBreached: always false. Overdue is computed from slaResolutionDue.

const BASE = 'https://compass.cwsuite.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';
const CLOSED = new Set(['resolved', 'closed']);
const PAGE_SIZE = 100;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

class CompassClient {
  constructor(user, pass) {
    this.user = user;
    this.pass = pass;
    this.cookies = new Map();
  }

  async req(path, form) {
    const headers = { 'User-Agent': UA, Accept: 'application/json' };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    let body;
    if (form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    const res = await fetch(BASE + path, { method: form ? 'POST' : 'GET', headers, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    if (res.status >= 400) throw new Error(`Compass ${path.split('?')[0]} returned ${res.status}`);
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  }

  async login() {
    const { csrfToken } = await this.req('/api/auth/csrf');
    await this.req('/api/auth/callback/credentials', {
      email: this.user, password: this.pass, redirect: 'false',
      csrfToken, callbackUrl: `${BASE}/portal`, json: 'true',
    });
    const session = await this.req('/api/auth/session');
    if (!session.user) throw new Error('Compass login failed. Not retrying; check COMPASS_USER / COMPASS_PASS.');
    return session.user;
  }

  async tickets() {
    const out = [];
    for (let page = 1; ; page++) {
      const q = new URLSearchParams({ view: 'project', page, limit: PAGE_SIZE, sortBy: 'createdAt', sortOrder: 'desc' });
      const data = await this.req(`/api/tickets?${q}`);
      const batch = data.tickets || [];
      out.push(...batch);
      const total = data.pagination?.total || data.total;
      if (!batch.length || batch.length < PAGE_SIZE || (total && out.length >= total)) return out;
      await sleep(500);
    }
  }

  async notes(id) {
    const data = await this.req(`/api/tickets/${id}/activities`);
    return (data.activities || [])
      .filter(a => a.action === 'Note added')
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  }
}

// Who has to speak next. CW staff are recognised as anyone who appears as an assignee
// on any ticket; a few of them also raise tickets, and those are always CW's to move.
function waitingOn(t, last, cwPeople) {
  if (!last) return 'CW_NEVER_REPLIED';
  if (cwPeople.has(t.createdBy)) return 'CW';
  return cwPeople.has(last.author) ? 'OFC' : 'CW';
}

let running = null;

async function syncCompass(prisma) {
  if (running) return running;
  running = (async () => {
    const user = process.env.COMPASS_USER;
    const pass = process.env.COMPASS_PASS;
    if (!user || !pass) throw new Error('COMPASS_USER and COMPASS_PASS are not set on the server.');

    const log = await prisma.compassSync.create({ data: {} });
    try {
      const c = new CompassClient(user, pass);
      await c.login();
      const tickets = await c.tickets();
      const cwPeople = new Set(tickets.flatMap(t => t.assignee || []));
      const now = new Date();

      for (const t of tickets) {
        const open = !CLOSED.has(t.status);
        let notes = [];
        if (open) {
          notes = await c.notes(t.id);
          await sleep(300);
        }
        const last = notes[notes.length - 1];
        const data = {
          ticketNumber: t.ticketNumber,
          title: (t.title || '').trim(),
          description: t.description || null,
          status: t.status,
          priority: t.priority,
          category: t.category || null,
          requester: t.createdBy || null,
          assignees: t.assignee || [],
          createdAt: new Date(t.createdAt),
          slaResolutionDue: t.slaResolutionDue ? new Date(t.slaResolutionDue) : null,
          resolution: t.resolution || null,
          open,
          // Closed tickets are not re-read for notes; keep what an earlier sync stored.
          ...(open && {
            notesCount: notes.length,
            lastNoteAt: last ? new Date(last.createdAt) : null,
            lastNoteBy: last?.author || null,
            lastNote: last?.details ? last.details.slice(0, 500) : null,
            waitingOn: waitingOn(t, last, cwPeople),
          }),
          ...(!open && { waitingOn: null }),
          syncedAt: now,
        };
        await prisma.compassTicket.upsert({ where: { id: t.id }, create: { id: t.id, ...data }, update: data });
      }

      // Tickets that vanished from the portal view are no longer outstanding.
      await prisma.compassTicket.updateMany({ where: { syncedAt: { lt: now }, open: true }, data: { open: false, waitingOn: null } });

      return await prisma.compassSync.update({
        where: { id: log.id },
        data: { finishedAt: new Date(), ok: true, ticketCount: tickets.length, openCount: tickets.filter(t => !CLOSED.has(t.status)).length },
      });
    } catch (err) {
      await prisma.compassSync.update({ where: { id: log.id }, data: { finishedAt: new Date(), ok: false, error: err.message } });
      throw err;
    }
  })().finally(() => { running = null; });
  return running;
}

// Scheduled sync, off unless credentials are set. A failed login stops the schedule so a
// changed password cannot rack up failed attempts against the account.
function startCompassSchedule(prisma) {
  const hours = parseFloat(process.env.COMPASS_SYNC_HOURS || '3');
  if (!process.env.COMPASS_USER || !hours) return;
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    syncCompass(prisma).catch(err => {
      console.error('Compass sync failed:', err.message);
      if (/login failed/i.test(err.message)) {
        stopped = true;
        console.error('Compass schedule stopped after a failed login. Fix the credentials and restart.');
      }
    });
  };
  setTimeout(tick, 60 * 1000);
  setInterval(tick, hours * 60 * 60 * 1000);
}

module.exports = { CompassClient, syncCompass, startCompassSchedule, BASE };
