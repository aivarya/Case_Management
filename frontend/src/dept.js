// "SZR / Café" when the ticket carries a dept section, the plain department name otherwise.
// Works on a ticket (department + deptSection) or on a plain department row.
export const deptLabel = (d, section) => {
  if (!d) return '';
  if (d.department !== undefined) return deptLabel(d.department, d.deptSection);
  return section ? `${d.name} / ${section.name}` : d.name;
};
