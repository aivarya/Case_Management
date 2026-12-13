// n8n Code node "Build Email": turns GET /api/reports/daily into the morning email.
// Master copy; paste into the n8n node after changes. Test locally: node n8n/preview.js <daily.json>
const d = $input.first().json;
const CMS = 'https://cms.organic-erp.com';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtDay = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const red = n => (n ? `<span style="color:#b42318;font-weight:600">${n}</span>` : '0');

const C = { ink: '#1d2939', mute: '#667085', line: '#e4e7ec', head: '#f2f4f7', green: '#1f5130', red: '#b42318' };
const THS = `padding:6px 10px;background:${C.head};border-bottom:1px solid ${C.line};font-size:12px;color:${C.mute};text-transform:uppercase;letter-spacing:.03em`;
const TD = `style="padding:6px 10px;border-bottom:1px solid ${C.line};vertical-align:top"`;
const TDN = `style="padding:6px 10px;border-bottom:1px solid ${C.line};text-align:right;vertical-align:top"`;

function table(cols, rows, empty = 'Nothing to show.') {
  if (!rows.length) return `<p style="color:${C.mute};margin:4px 0 12px">${empty}</p>`;
  const h = cols.map(c => `<th style="text-align:${c.num ? 'right' : 'left'};${THS}">${c.label}</th>`).join('');
  const b = rows.map(r => `<tr>${cols.map(c => `<td ${c.num ? TDN : TD}>${c.get(r)}</td>`).join('')}</tr>`).join('');
  return `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:14px;margin:4px 0 16px;border:1px solid ${C.line}">${'<tr>' + h + '</tr>'}${b}</table>`;
}
const h2 = (n, t, link) => `<h2 style="font-size:17px;color:${C.green};margin:28px 0 6px;border-bottom:2px solid ${C.green};padding-bottom:4px">${n}. ${t}${link ? ` <a href="${CMS}${link}" style="font-size:12px;font-weight:400;color:${C.mute}">open</a>` : ''}</h2>`;
const p = t => `<p style="margin:6px 0">${t}</p>`;
const prio = s => {
  const bg = { urgent: '#fee4e2', high: '#fef0c7', medium: '#fef6e0', low: '#f2f4f7' }[s] || '#f2f4f7';
  return `<span style="background:${bg};padding:1px 6px;border-radius:3px;font-size:11px;font-weight:600">${esc(String(s || '').toUpperCase())}</span>`;
};

// ---------------------------------------------------------------- Top 5
const top = d.top5.length
  ? `<ol style="margin:6px 0 0 18px;padding:0">${d.top5.map(t => `<li style="margin:4px 0">${esc(t)}</li>`).join('')}</ol>`
  : p('Nothing needs you today.');

// ---------------------------------------------------------------- 1. PC Health
const ph = d.pcHealth;
const s1 = [
  table(
    [{ label: 'P1', get: r => red(r.p1), num: 1 }, { label: 'P2', get: r => r.p2, num: 1 }, { label: 'P1/P2 with no open ticket', get: r => red(r.n), num: 1 },
     { label: 'Gaps', get: r => red(r.gaps), num: 1 }, { label: 'Silent 3+ days', get: r => r.silent, num: 1 }],
    [{ p1: ph.priority.p1, p2: ph.priority.p2, n: ph.p1p2NoTicket, gaps: ph.gaps, silent: ph.silent }]),
  `<table cellpadding="0" cellspacing="0" width="100%"><tr>
    <td width="55%" style="vertical-align:top;padding-right:10px"><div style="font-weight:600;margin:4px 0">Most common P1/P2 problems</div>${table(
      [{ label: 'Problem', get: r => esc(r.finding) }, { label: 'PCs', get: r => r.pcs, num: 1 }], ph.topFindings)}</td>
    <td width="45%" style="vertical-align:top"><div style="font-weight:600;margin:4px 0">P1 PCs by department</div>${table(
      [{ label: 'Department', get: r => esc(r.department) }, { label: 'PCs', get: r => r.pcs, num: 1 }], ph.p1ByDepartment)}</td>
  </tr></table>`,
  ph.p1NoTicket.length ? p(`<b>P1 with no ticket:</b> ${ph.p1NoTicket.map(esc).join(', ')}`) : '',
  ph.oldestSilent ? p(`<span style="color:${C.mute}">Longest silent: ${esc(ph.oldestSilent.name)}, last report ${esc(ph.oldestSilent.since)}.</span>`) : '',
].join('');

// ---------------------------------------------------------------- 2. Tickets
const tk = d.tickets;
const agentRows = [...tk.byAgent, { ...tk.total, agent: '<b>Total</b>' }];
const s2 = [
  table(
    [{ label: 'Agent', get: r => (r.agent.startsWith('<b>') ? r.agent : esc(r.agent)) }, { label: 'Open', get: r => r.open, num: 1 },
     { label: 'Overdue', get: r => red(r.overdue), num: 1 }, { label: 'In review', get: r => r.inReview, num: 1 },
     { label: 'Untouched 3+ days', get: r => r.untouched, num: 1 }, { label: 'Closed yesterday', get: r => r.closedYesterday, num: 1 }],
    agentRows, 'No open tickets.'),
  tk.oldestOverdue.length ? `<div style="font-weight:600;margin:4px 0">Oldest overdue</div>` + table(
    [{ label: '#', get: r => `${r.id}` }, { label: 'Title', get: r => esc(r.title) },
     { label: 'Agent', get: r => esc(r.agent) }, { label: 'Due', get: r => esc(r.due) }], tk.oldestOverdue) : '',
  p(`<span style="color:${C.mute}">New tickets yesterday: ${tk.createdYesterday}${tk.createdBy.length ? ' (' + tk.createdBy.map(c => `${esc(c.name)} ${c.n}`).join(', ') + ')' : ''}.</span>`),
].join('');

// ---------------------------------------------------------------- 3. CW Compass
const cw = d.compass, k = cw.counts;
const syncAge = cw.lastSync ? Math.round((Date.parse(d.generatedAt) - Date.parse(cw.lastSync)) / 3600000) : null;
const s3 = [
  table(
    [{ label: 'Outstanding', get: r => r.outstanding, num: 1 }, { label: 'Urgent', get: r => red(r.urgent), num: 1 },
     { label: 'Waiting on us', get: r => red(r.waitingOnUs), num: 1 }, { label: 'Silent 14+ days', get: r => r.silent14, num: 1 },
     { label: "Past CW's SLA", get: r => r.pastSla, num: 1 }, { label: 'CW never replied', get: r => r.neverReplied, num: 1 }], [k]),
  `<div style="font-weight:600;margin:4px 0">Waiting on us (${cw.waitingOnUs.length}): reply to CW</div>`,
  table(
    [{ label: 'Ticket', get: r => '#' + esc(r.number) }, { label: 'Priority', get: r => prio(r.priority) }, { label: 'Title', get: r => esc(r.title) },
     { label: 'Our owner', get: r => esc(r.requester) }, { label: 'Days since CW note', get: r => (r.idle >= 7 ? red(r.idle) : r.idle), num: 1 }],
    cw.waitingOnUs, 'Nothing is waiting on us.'),
  `<div style="font-weight:600;margin:4px 0">Chase CW (top ${cw.chase.length} of ${cw.chaseTotal})</div>`,
  table(
    [{ label: 'Ticket', get: r => '#' + esc(r.number) }, { label: 'Priority', get: r => prio(r.priority) }, { label: 'Title', get: r => esc(r.title) },
     { label: 'Raised by', get: r => esc(r.requester) }, { label: 'Days silent', get: r => r.idle, num: 1 },
     { label: 'Days past SLA', get: r => (r.slaOverdue ? red(r.slaOverdue) : '-'), num: 1 }, { label: 'Why', get: r => esc(r.why) }],
    cw.chase, 'Nothing to chase.'),
  syncAge !== null && syncAge > 26 ? p(`<span style="color:${C.red}">Compass last synced ${syncAge} hours ago; these figures may be out of date.</span>`) : '',
].join('');

// ---------------------------------------------------------------- 4. Department
const dp = d.department;
const items = [
  dp.runningTimers && `<b>${dp.runningTimers} timers left running</b> (${dp.timersByAgent.map(t => `${esc(t.agent)} ${t.n}`).join(', ')}), oldest since ${esc(dp.oldestTimer)}. Time worked is overstated until they are stopped.`,
  dp.flaggedCloses.length && `<b>${dp.flaggedCloses.length} closed tickets flagged</b>: the PC's next report still shows the problem (${dp.flaggedCloses.map(f => `#${f.id} ${esc(f.agent)}`).join(', ')}).`,
  dp.noActivity.length && `<b>No activity logged yesterday:</b> ${dp.noActivity.map(esc).join(', ')}. Leave, or work not logged?`,
  dp.closeBlocked8d && `${dp.closeBlocked8d} close attempts blocked for a weak resolution in the last 8 days.`,
  dp.unassignedPortal.length && `<b>${dp.unassignedPortal.length} portal tickets unassigned:</b> ${dp.unassignedPortal.map(t => `#${t.id} ${esc(t.title)}`).join('; ')}.`,
  `Recurring checks due today and still open: ${dp.checksDueToday}.`,
].filter(Boolean);
const s4 = `<ul style="margin:6px 0 0 18px;padding:0">${items.map(i => `<li style="margin:5px 0">${i}</li>`).join('')}</ul>`;

// ---------------------------------------------------------------- Assemble
const html = `<!DOCTYPE html><html><body style="margin:0;background:#f6f7f4">
<div style="max-width:860px;margin:0 auto;padding:20px 24px;background:#fff;font-family:Segoe UI,Arial,sans-serif;color:${C.ink};font-size:14px;line-height:1.45">
<div style="font-size:12px;color:${C.mute}">IT Case Manager</div>
<h1 style="font-size:21px;margin:2px 0 14px">Daily IT summary: ${esc(fmtDay(d.day))}</h1>
<div style="background:#f3f7f2;border-left:4px solid ${C.green};padding:10px 14px"><b>Needs you today</b>${top}</div>
${h2(1, 'PC Health: P1 and P2', '/pchealth')}${s1}
${h2(2, 'Open and overdue tickets by agent', '/list')}${s2}
${h2(3, 'CW Compass: needs attention or follow-up', '/compass')}${s3}
${h2(4, 'Running the department', '')}${s4}
<p style="margin-top:26px;font-size:12px;color:${C.mute}">Generated ${esc(new Date(d.generatedAt).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' }))} Dubai time from ${CMS}. Read-only; the report changes nothing.</p>
</div></body></html>`;

const subject = `IT daily summary ${d.day} | ${tk.total.overdue}/${tk.total.open} tickets overdue | ${ph.priority.p1} P1 PCs | ${k.waitingOnUs} CW waiting on us`;
return [{ json: { subject, html } }];
