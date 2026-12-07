// Plain wording for each APC_Health check, used on PC Health tickets and the PC Health page.
//   shortOf(c)  : what is wrong, as a heading ("Desktop backup failed")
//   topicOf(c)  : a few words for the ticket title ("Desktop backup")
//   actionOf(c) : what the agent should do
//   summaryOf(c): a short version of the PC's detail for the list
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
    short: () => 'Nobody signed in during the check',
    topic: () => 'no signed-in user',
    action: () => 'Ask the user to stay signed in, then run a fresh check so the OneDrive, Office and data checks run.',
  },
  'Acronis / Services': {
    short: c => (/not installed/i.test(c.detail) ? 'Acronis is not installed' : 'Acronis services stopped'),
    topic: () => 'Acronis services',
    action: () => 'Start the stopped Acronis services, or reinstall the agent from the Acronis console if they will not start.',
  },
  'Acronis / Antivirus': {
    short: () => 'Antivirus protection is not right',
    topic: () => 'antivirus protection',
    action: () => 'Make sure Acronis is the active antivirus with protection on, and update its definitions.',
  },
  'Acronis / Defender': {
    short: () => 'Defender running alongside Acronis',
    topic: () => 'Defender mode',
    action: () => 'Set Defender to passive so only Acronis is the active antivirus.',
  },
  'Windows / Activation': {
    short: () => 'Windows is not activated',
    topic: () => 'Windows activation',
    action: () => 'Activate Windows with the correct licence key.',
  },
  'Windows / Updates': {
    short: c => (c.status === 'FAIL' ? 'Windows updates badly overdue' : 'Windows updates overdue'),
    topic: () => 'Windows updates',
    action: () => 'Install all pending Windows updates and restart; check why updates stopped if any failed.',
  },
  'Windows / Restart': {
    short: () => 'Restart needed',
    topic: () => 'pending restart',
    action: () => 'Agree a time with the user and restart the PC.',
  },
  'Office / Licence': {
    short: c => (/not installed/i.test(c.detail) ? 'Microsoft 365 is not installed' : `Office licence problem${userOf(c) ? ` for ${userOf(c)}` : ''}`),
    topic: () => 'Office licence',
    action: () => 'Sign the user in to Office with their company account and confirm Office shows as licensed.',
  },
  'OneDrive / Policies': {
    short: () => 'OneDrive backup policies missing',
    topic: () => 'OneDrive policies',
    action: () => 'Run APC_Health.ps1 -Setup as admin to put the backup policies back.',
  },
  'OneDrive / Watchdog': {
    short: () => 'OneDrive watchdog task not right',
    topic: () => 'OneDrive watchdog',
    action: () => 'Run APC_Health.ps1 -Setup as admin to recreate the watchdog task.',
  },
  'OneDrive / Running': {
    short: () => 'OneDrive is not running',
    topic: () => 'OneDrive not running',
    action: () => 'Start OneDrive for the user and check that it stays running after sign-in.',
  },
  'OneDrive / Account': {
    short: c => `OneDrive not signed in with the company account${userOf(c) ? ` (${userOf(c)})` : ''}`,
    topic: () => 'OneDrive sign-in',
    action: () => 'Sign OneDrive in with the user\'s company account.',
  },
  'OneDrive / Folders': {
    short: c => { const f = notBacked(c); return f.length ? `${and(f)} backup failed` : 'Folder backup failed'; },
    topic: c => { const f = notBacked(c); return f.length ? `${and(f)} backup` : 'folder backup'; },
    action: () => 'Restore the folder backup in OneDrive settings (Manage backup) and verify that the files sync.',
  },
  'Data / Folders': {
    short: () => 'Folders on C:\\ may hold work files',
    topic: () => 'folders on C:',
    action: () => 'Check the listed folders with the user; move work files into OneDrive.',
  },
  'Data / Drive': {
    short: c => `${c.check.replace(/^Drive\s*/, 'Drive ')} is not backed up`,
    topic: c => c.check.replace(/^Drive\s*/, 'drive '),
    action: () => 'Check the drive with the user; move work files into OneDrive.',
  },
  'Data / Downloads': {
    short: () => 'Large Downloads folder',
    topic: () => 'Downloads folder',
    action: () => 'Clear old downloads with the user; move anything needed into OneDrive.',
  },
  'Data / Outlook': {
    short: () => 'Outlook PST files found',
    topic: () => 'Outlook PST files',
    action: () => 'Confirm with the user whether the PST is still needed; import it into the mailbox or archive and move it off the PC.',
  },
  'Disk / C:': {
    short: c => (c.status === 'FAIL' ? 'C: drive almost full' : 'C: drive low on space'),
    topic: () => 'C: disk space',
    action: () => 'Free space on C: (Disk Cleanup, old downloads, temp files) to above 15%.',
  },
  'Disk / Health': {
    short: () => 'Disk reports a problem',
    topic: () => 'disk health',
    action: () => 'Check the disk; if it is failing, make sure OneDrive is up to date and plan a replacement.',
  },
  'Security / Firewall': {
    short: () => 'Firewall is off',
    topic: () => 'firewall',
    action: () => 'Turn Windows Firewall on for every profile.',
  },
  'Security / Remote': {
    short: () => 'Remote Desktop is on',
    topic: () => 'Remote Desktop',
    action: () => 'Turn Remote Desktop off unless an exception has been approved.',
  },
  'Security / Screen': {
    short: () => 'Screen does not lock within 15 minutes',
    topic: () => 'screen lock',
    action: () => 'Set the screen to lock after 15 minutes or less.',
  },
  'Security / BitLocker': {
    short: () => 'BitLocker is off',
    topic: () => 'BitLocker',
    action: () => 'Report only: no action unless asked.',
  },
  'Security / Local': {
    short: c => (/Signed-in user is admin/i.test(c.detail) ? 'Signed-in user is a local administrator'
      : c.status === 'WARN' ? 'Local admin list needs confirming' : 'Extra local administrators'),
    topic: () => 'local admin access',
    action: () => 'Check whether the access is approved. If not, remove it after confirming IT still has administrative access.',
  },
  'Remote / Not': {
    short: () => 'Remote tool that is not allowed',
    topic: () => 'unapproved remote tool',
    action: () => 'Uninstall the tool and delete any portable copies; RealVNC is the only approved remote tool.',
  },
  'Remote / RealVNC': {
    short: () => 'RealVNC Server missing or stopped',
    topic: () => 'RealVNC Server',
    action: () => 'Install RealVNC Server or start its service, and confirm the PC is reachable.',
  },
};

const ruleOf = c => RULES[`${c.area} / ${String(c.check).split(/\s/)[0]}`] || null;

const shortOf = c => (ruleOf(c)?.short(c)) || c.check;
const topicOf = c => (ruleOf(c)?.topic(c)) || c.check;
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

module.exports = { shortOf, topicOf, actionOf, summaryOf, titleTopics };
