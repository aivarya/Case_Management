import { useState, useEffect } from 'react';
import { api } from '../api';
import { PAUSE_REASONS, fmtDur, fmtClock, dubaiTime } from '../worktime';

const SCALE_OPTIONS = [
  { value: 'ok', label: 'Synced to all scales' },
  { value: 'pushed', label: 'Pushed manually, now OK' },
  { value: 'failed', label: 'Push failed' },
];

// Start / pause / finish bar shown at the top of a ticket.
export default function TicketTimer({ ticket, onChanged }) {
  const [timer, setTimer] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [panel, setPanel] = useState(''); // '', 'pause', 'finish', 'time'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resolution, setResolution] = useState('');
  const [scale, setScale] = useState({ offline: 0, recipes: '', arabic: '', remarks: '' });
  const [manual, setManual] = useState({ minutes: '', note: '' });

  const isScales = ticket.check?.kind === 'SCALES';
  const isCheck = !!ticket.checkId;
  const done = ticket.status === 'DONE';

  useEffect(() => {
    api.getTimer(ticket.id).then(setTimer).catch(e => setError(e.message));
  }, [ticket.id]);

  useEffect(() => {
    if (timer?.state !== 'RUNNING') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [timer?.state]);

  async function run(fn, after) {
    setBusy(true); setError('');
    try {
      const res = await fn();
      if (res?.state) setTimer(res);
      if (res?.timer) setTimer(res.timer);
      setPanel('');
      after && after(res);
      onChanged && onChanged(res);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  if (!timer) return error ? <p className="error-text">{error}</p> : null;

  // Server sums count an open stretch up to the moment it answered; add the seconds since.
  const fetchedAt = timer._at || (timer._at = Date.now());
  const liveWork = timer.workSec + (timer.state === 'RUNNING' ? Math.max(0, now - fetchedAt) / 1000 : 0);

  const problem = scale.offline > 0 || scale.recipes === 'failed' || scale.arabic === 'failed';

  function finish() {
    const body = isScales ? { checkResult: scale } : { resolution };
    run(() => api.finishTicket(ticket.id, body), res => {
      if (res?.followUpId) window.alert(`Follow-up ticket #${res.followUpId} raised for the problem scales.`);
    });
  }

  return (
    <div className="tt">
      <div className="tt-bar">
        <div className="tt-clock">
          <span className={`tt-state tt-${timer.state.toLowerCase()}`}>
            {timer.state === 'RUNNING' ? 'Working' : timer.state === 'PAUSED' ? `Paused: ${timer.reason}` : done ? 'Done' : timer.state === 'IDLE' ? 'Not started' : 'Stopped'}
          </span>
          <span className="tt-time">{fmtClock(liveWork)}</span>
          {timer.state !== 'IDLE' && (
            <span className="tt-sub">
              waiting {fmtDur(timer.waitSec)}{timer.breakSec ? ` · other pauses ${fmtDur(timer.breakSec)}` : ''}
              {timer.manualSec ? ` · ${fmtDur(timer.manualSec)} added by hand` : ''}
              {timer.since ? ` · since ${dubaiTime(timer.since)}` : ''}
            </span>
          )}
        </div>
        {!done && (
          <div className="tt-actions">
            {timer.state === 'RUNNING' ? (
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setPanel(panel === 'pause' ? '' : 'pause')}>Pause</button>
            ) : (
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.startTimer(ticket.id))}>
                {timer.state === 'PAUSED' ? 'Resume' : 'Start'}
              </button>
            )}
            <button className="btn btn-success btn-sm" disabled={busy} onClick={() => setPanel(panel === 'finish' ? '' : 'finish')}>Finish</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setPanel(panel === 'time' ? '' : 'time')} title="Time worked without the timer">+ Time</button>
          </div>
        )}
      </div>

      {panel === 'pause' && (
        <div className="tt-panel">
          <div className="form-label">Why is the work paused?</div>
          <div className="chip-row">
            {PAUSE_REASONS.map(r => (
              <button key={r} className="chip" disabled={busy} onClick={() => run(() => api.pauseTimer(ticket.id, r))}>{r}</button>
            ))}
          </div>
        </div>
      )}

      {panel === 'time' && (
        <div className="tt-panel">
          <div className="form-row">
            <div className="form-group" style={{ maxWidth: 120 }}>
              <label className="form-label">Minutes</label>
              <input className="input" type="number" min="1" max="600" value={manual.minutes} onChange={e => setManual(m => ({ ...m, minutes: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Why was it not timed?</label>
              <input className="input" value={manual.note} onChange={e => setManual(m => ({ ...m, note: e.target.value }))} placeholder="e.g. fixed on site before logging the ticket" />
            </div>
          </div>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.addTime(ticket.id, manual.minutes, manual.note), () => setManual({ minutes: '', note: '' }))}>Add time</button>
        </div>
      )}

      {panel === 'finish' && (
        <div className="tt-panel">
          {isScales ? (
            <>
              <div className="form-group">
                <label className="form-label">Scales newly offline (from the scale server ping)</label>
                <div className="stepper">
                  <button className="btn btn-ghost btn-sm" onClick={() => setScale(s => ({ ...s, offline: Math.max(0, s.offline - 1) }))}>−</button>
                  <span className={scale.offline ? 'stepper-val bad' : 'stepper-val'}>{scale.offline}</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => setScale(s => ({ ...s, offline: s.offline + 1 }))}>+</button>
                </div>
              </div>
              {[['recipes', 'Recipes'], ['arabic', 'Arabic content']].map(([k, label]) => (
                <div className="form-group" key={k}>
                  <label className="form-label">{label}</label>
                  <div className="chip-row">
                    {SCALE_OPTIONS.map(o => (
                      <button key={o.value} className={`chip${scale[k] === o.value ? ' chip-on' : ''}${o.value === 'failed' && scale[k] === o.value ? ' chip-bad' : ''}`}
                        onClick={() => setScale(s => ({ ...s, [k]: o.value }))}>{o.label}</button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="form-group">
                <label className="form-label" style={problem ? { color: '#c2410c' } : undefined}>
                  Remarks{problem ? ' * (which scales, what you tried)' : ''}
                </label>
                <textarea className={`textarea${problem && scale.remarks.trim().length < 10 ? ' input-error' : ''}`} rows={2}
                  value={scale.remarks} onChange={e => setScale(s => ({ ...s, remarks: e.target.value }))} />
                {problem && <p className="hint-text">One follow-up ticket will be raised for the problem.</p>}
              </div>
            </>
          ) : (
            <div className="form-group">
              <label className="form-label">{isCheck ? 'What did you check and find?' : 'Resolution: the cause and what you did'}</label>
              <textarea className="textarea" rows={3} value={resolution} onChange={e => setResolution(e.target.value)} />
            </div>
          )}
          <button className="btn btn-success btn-sm" disabled={busy} onClick={finish}>{busy ? 'Saving...' : 'Finish ticket'}</button>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
