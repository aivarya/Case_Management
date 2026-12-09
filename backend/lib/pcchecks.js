// Plain wording for each APC_Health check, used on PC Health tickets and the PC Health page.
//   shortOf(c)  : what is wrong, as a heading ("Desktop backup failed")
//   topicOf(c)  : a few words for the ticket title ("Desktop backup")
//   actionOf(c) : what the agent should do
//   summaryOf(c): a short version of the PC's detail for the list
//   priorityOf(c): 1 critical (exposed now), 2 high, 3 medium (licensing, backup), 4 low (housekeeping)
// c = { area, check, status, detail }. Checks that carry a user or drive in the name
// ("Folders (j.thomas)", "Drive D:") are matched on the first word.

const userOf = c => (c.check.match(/\(([^)]+)\)$/) || [])[1] || '';
const notBacked = c => {
  const m = (c.detail || '').match(/NOT backed up:\s*(.+)$/i);
  return m ? m[1].split(/\s*,\s*/).filter(Boolean) : [];
};
const and = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const clipTo = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

const RULES = {
  'Users / Signed-in': {
    priority: () => 3,
    short: () => 'Nobody signed in during the check',
    topic: () => 'no signed-in user',
    action: () => 'Ask the user to stay signed in, then run a fresh check so the OneDrive, Office and data checks run.',
  },
  'Acronis / Services': {
    priority: () => 1,
    short: c => (/not installed/i.test(c.detail) ? 'Acronis is not installed' : 'Acronis services stopped'),
    topic: () => 'Acronis services',
    action: () => 'Start the stopped Acronis services, or reinstall the agent from the Acronis console if they will not start.',
  },
  'Acronis / Antivirus': {
    priority: () => 1,
    short: () => 'Antivirus protection is not right',
    topic: () => 'antivirus protection',
    action: () => 'Make sure Acronis is the active antivirus with protection on, and update its definitions.',
  },
  'Acronis / Defender': {
    priority: () => 4,
    short: () => 'Defender running alongside Acronis',
    topic: () => 'Defender mode',
    action: () => 'Set Defender to passive so only Acronis is the active antivirus.',
  },
  'Windows / Activation': {
    priority: () => 3,
    short: () => 'Windows is not activated',
    topic: () => 'Windows activation',
    action: () => 'Activate Windows with the correct licence key.',
  },
  'Windows / Updates': {
    priority: c => (c.status === 'FAIL' ? 1 : 2),
    short: c => (c.status === 'FAIL' ? 'Windows updates badly overdue' : 'Windows updates overdue'),
    topic: () => 'Windows updates',
    action: () => 'Install all pending Windows updates and restart; check why updates stopped if any failed.',
  },
  'Windows / Restart': {
    priority: () => 2,
    short: () => 'Restart needed',
    topic: () => 'pending restart',
    action: () => 'Agree a time with the user and restart the PC.',
  },
  'Office / Licence': {
    priority: () => 3,
    short: c => (/not installed/i.test(c.detail) ? 'Microsoft 365 is not installed' : `Office licence problem${userOf(c) ? ` for ${userOf(c)}` : ''}`),
    topic: () => 'Office licence',
    action: () => 'Sign the user in to Office with their company account and confirm Office shows as licensed.',
  },
  'OneDrive / Policies': {
    priority: () => 3,
    short: () => 'OneDrive backup policies missing',
    topic: () => 'OneDrive policies',
    action: () => 'Run APC_Health.ps1 -Setup as admin to put the backup policies back.',
  },
  'OneDrive / Watchdog': {
    priority: () => 3,
    short: () => 'OneDrive watchdog task not right',
    topic: () => 'OneDrive watchdog',
    action: () => 'Run APC_Health.ps1 -Setup as admin to recreate the watchdog task.',
  },
  'OneDrive / Running': {
    priority: () => 3,
    short: () => 'OneDrive is not running',
    topic: () => 'OneDrive not running',
    action: () => 'Start OneDrive for the user and check that it stays running after sign-in.',
  },
  'OneDrive / Account': {
    priority: () => 3,
    short: c => `OneDrive not signed in with the company account${userOf(c) ? ` (${userOf(c)})` : ''}`,
    topic: () => 'OneDrive sign-in',
    action: () => 'Sign OneDrive in with the user\'s company account.',
  },
  'OneDrive / Folders': {
    priority: () => 3,
    short: c => { const f = notBacked(c); return f.length ? `${and(f)} backup failed` : 'Folder backup failed'; },
    topic: c => { const f = notBacked(c); return f.length ? `${and(f)} backup` : 'folder backup'; },
    action: () => 'Restore the folder backup in OneDrive settings (Manage backup) and verify that the files sync.',
  },
  'Data / Folders': {
    priority: () => 4,
    short: () => 'Folders on C:\\ may hold work files',
    topic: () => 'folders on C:',
    action: () => 'Check the listed folders with the user; move work files into OneDrive.',
  },
  'Data / Drive': {
    priority: () => 4,
    short: c => `${c.check.replace(/^Drive\s*/, 'Drive ')} is not backed up`,
    topic: c => c.check.replace(/^Drive\s*/, 'drive '),
    action: () => 'Check the drive with the user; move work files into OneDrive.',
  },
  'Data / Downloads': {
    priority: () => 4,
    short: () => 'Large Downloads folder',
    topic: () => 'Downloads folder',
    action: () => 'Clear old downloads with the user; move anything needed into OneDrive.',
  },
  'Data / Outlook': {
    priority: () => 4,
    short: () => 'Outlook PST files found',
    topic: () => 'Outlook PST files',
    action: () => 'Confirm with the user whether the PST is still needed; import it into the mailbox or archive and move it off the PC.',
  },
  'Disk / C:': {
    priority: c => (c.status === 'FAIL' ? 2 : 3),
    short: c => (c.status === 'FAIL' ? 'C: drive almost full' : 'C: drive low on space'),
    topic: () => 'C: disk space',
    action: () => 'Free space on C: (Disk Cleanup, old downloads, temp files) to above 15%.',
  },
  'Disk / Health': {
    priority: () => 2,
    short: () => 'Disk reports a problem',
    topic: () => 'disk health',
    action: () => 'Check the disk; if it is failing, make sure OneDrive is up to date and plan a replacement.',
  },
  'Security / Firewall': {
    priority: () => 1,
    short: () => 'Firewall is off',
    topic: () => 'firewall',
    action: () => 'Turn Windows Firewall on for every profile.',
  },
  'Security / Remote': {
    priority: () => 2,
    short: () => 'Remote Desktop is on',
    topic: () => 'Remote Desktop',
    action: () => 'Turn Remote Desktop off unless an exception has been approved.',
  },
  'Security / Screen': {
    priority: () => 3,
    short: () => 'Screen does not lock within 15 minutes',
    topic: () => 'screen lock',
    action: () => 'Set the screen to lock after 15 minutes or less.',
  },
  'Security / BitLocker': {
    priority: () => 3,
    short: () => 'BitLocker is off',
    topic: () => 'BitLocker',
    action: () => 'Report only: no action unless asked.',
  },
  'Security / Local': {
    priority: () => 2,
    short: c => (/Signed-in user is admin/i.test(c.detail) ? 'Signed-in user is a local administrator'
      : c.status === 'WARN' ? 'Local admin list needs confirming' : 'Extra local administrators'),
    topic: () => 'local admin access',
    action: () => 'Check whether the access is approved. If not, remove it after confirming IT still has administrative access.',
  },
  // ---- POS tills (APC_Health -Profile POS)
  'Defender / Real-time': {
    priority: () => 1,
    short: () => 'Defender protection is off',
    topic: () => 'Defender protection',
    action: () => 'Turn Defender real-time protection back on; if another antivirus took over, remove it (tills run Defender only).',
  },
  'Defender / Definitions': {
    priority: c => (c.status === 'FAIL' ? 1 : 2),
    short: () => 'Defender definitions out of date',
    topic: () => 'Defender definitions',
    action: () => 'Update Defender (Windows Security > Virus protection updates) and check why the till is not getting updates.',
  },
  'Defender / Tamper': {
    priority: () => 1,
    short: () => 'Defender tamper protection is off',
    topic: () => 'tamper protection',
    action: () => 'Turn Tamper Protection on in Windows Security > Virus and threat protection settings.',
  },
  'POS / OB': {
    priority: () => 1,
    short: () => 'OB Hardware Manager not working',
    topic: () => 'OB Hardware Manager',
    action: () => 'Start C:\\HardwareManager\\bin\\start.bat on the till (or restart the till) and confirm the printer and scale work.',
  },
  'POS / CW': {
    priority: () => 1,
    short: () => 'CW Hardware Controller not working',
    topic: () => 'CW Hardware Controller',
    action: () => 'Start the CW-HWM shortcut on the till (or restart the till) and confirm the payment terminal and printer work.',
  },
  'POS / Startup': {
    priority: () => 3,
    short: () => 'Till startup shortcuts missing',
    topic: () => 'till startup',
    action: () => 'Put the CW POS, CW-HWM and OB-HWM shortcuts back in the Startup folder so the till comes up by itself after a restart.',
  },
  'POS / Chrome': {
    priority: c => (c.status === 'FAIL' ? 1 : 3),
    short: c => (c.status === 'FAIL' ? 'Chrome is not installed' : 'Chrome update waiting'),
    topic: () => 'Chrome',
    action: c => (c.status === 'FAIL' ? 'Install Chrome and restore the CW POS shortcut.' : 'Close and reopen Chrome outside trading hours so the update applies.'),
  },
  'POS / Java': {
    priority: () => 2,
    short: () => 'No Java on the till',
    topic: () => 'Java',
    action: () => 'Reinstall Java; the OB Hardware Manager cannot start without it.',
  },
  'Windows / Time': {
    priority: () => 2,
    short: () => 'Clock is not syncing',
    topic: () => 'time sync',
    action: () => 'Run APC_Health -Setup -Profile POS on the till (it sets Windows Time to Automatic and resyncs), or start the service by hand.',
  },
  'Remote / Not': {
    priority: () => 3,
    short: () => 'Remote tool that is not allowed',
    topic: () => 'unapproved remote tool',
    action: () => 'Uninstall the tool and delete any portable copies; RealVNC is the only approved remote tool.',
  },
  'Remote / RealVNC': {
    priority: () => 4,
    short: () => 'RealVNC Server missing or stopped',
    topic: () => 'RealVNC Server',
    action: () => 'Install RealVNC Server or start its service, and confirm the PC is reachable.',
  },
};

const ruleOf = c => RULES[`${c.area} / ${String(c.check).split(/\s/)[0]}`] || null;

const shortOf = c => (ruleOf(c)?.short(c)) || c.check;
const topicOf = c => (ruleOf(c)?.topic(c)) || c.check;
const priorityOf = c => (c.status === 'OK' ? null : (ruleOf(c)?.priority(c)) || 3);
const actionOf = c => (ruleOf(c)?.action(c)) || 'Check this on the PC and fix it.';

// Short version of the PC's detail for the list: the user/drive name plus the start of the detail.
function summaryOf(c) {
  const f = notBacked(c);
  if (c.area === 'OneDrive' && /^Folders/.test(c.check) && f.length) return `${and(f)} ${f.length > 1 ? 'aren\'t' : 'isn\'t'} backed up`;
  if (c.area === 'Security' && /^Local/.test(c.check)) {
    const m = (c.detail || '').match(/Signed-in user is admin:\s*([^.]+)/i);
    if (m) return `${m[1].trim()} is a local admin`;
  }
  return clipTo(c.detail || '', 90);
}

// Title-case the first letter of the joined topics.
const titleTopics = list => { const s = and(list); return s.charAt(0).toUpperCase() + s.slice(1); };

module.exports = { priorityOf, shortOf, topicOf, actionOf, summaryOf, titleTopics };
