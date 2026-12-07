// IT section (ERP, E-Com, Infra, Retail, Endpoint Support). Picking an assignee fills in their home section.
// PC Health tickets pass free: they stay in Endpoint Support whoever is assigned, and the agent can change it.
// For members whose section is fixed (Naseef, Visakh) it is locked; the server enforces the same rule.
export const SECTIONS = [
  { value: 'ERP', label: 'ERP' },
  { value: 'ECOM', label: 'E-Com' },
  { value: 'INFRA', label: 'Infra' },
  { value: 'RETAIL', label: 'Retail' },
  { value: 'ENDPOINT', label: 'Endpoint Support' },
];
export const sectionLabel = v => SECTIONS.find(s => s.value === v)?.label || '';

const homeOf = (users, id) => users.find(u => String(u.id) === String(id));

// Use in place of a plain set('assignedToId', ...) so the section follows the assignee.
// PC Health tickets (free) keep their section whoever they go to.
export function withAssignee(form, id, users, free = false) {
  const home = homeOf(users, id);
  return { ...form, assignedToId: id, ...(!free && home?.section && { section: home.section }) };
}

// free: PC Health ticket. It starts in Endpoint Support and the fixed-section rule does not apply.
export default function SectionField({ form, setForm, users, free = false }) {
  const home = homeOf(users, form.assignedToId);
  const fixed = !free && !!(home?.sectionFixed && home.section);
  return (
    <label className="tk-field">IT Section
      <select className="select" value={fixed ? home.section : form.section || ''} disabled={fixed}
        title={fixed ? `${home.name} always works in ${sectionLabel(home.section)}` : undefined}
        onChange={e => setForm(f => ({ ...f, section: e.target.value }))}>
        <option value="">Not set</option>
        {SECTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </label>
  );
}
