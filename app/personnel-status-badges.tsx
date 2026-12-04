import { partStatus, statusLabel, type PersonnelStatusPerson } from './followup-status';
import type { FollowupDraftStore } from './personnel';
const legacyParts = [
  { kind: 'op', label: 'Operativ' },
  { kind: 'simulator', label: 'Simulator' },
];
export default function PersonnelStatusBadges({
  person,
  drafts,
  year,
  parts = legacyParts,
}: {
  person: PersonnelStatusPerson;
  drafts: FollowupDraftStore;
  year: string;
  parts?: { kind: string; label: string }[];
}) {
  return (
    <span className="personnelstatuses" aria-label="Uppföljningsstatus">
      {parts.map(({ kind, label }) => {
        const status = partStatus(person, kind, drafts, year);
        return (
          <span className="personnelpartstatus" key={kind}>
            <small>{label}</small>
            <span className={'personnelstatusbadge ' + status}>{statusLabel(status)}</span>
          </span>
        );
      })}
    </span>
  );
}
