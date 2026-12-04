/** Add whole months to a YYYY-MM-DD date; a day that does not exist becomes the month's last day. */
export function addMonths(date: string, months: number) {
  const [y, m, d] = date.split('-').map(Number),
    target = new Date(Date.UTC(y, m - 1 + months, 1)),
    end = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, end)).padStart(2, '0')}`;
}
/** The last recorded examination day, not today's save date. */
export function examDate(logs: { date: string }[]) {
  const date = logs
    .map(l => l.date)
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
    .at(-1);
  if (!date) throw Error('Examinationsdatum saknas');
  return date;
}
/** The IU follow-up must be carried out at the latest 4 months after the approved examination. */
export function examReminderDue(logs: { date: string }[]) {
  return addMonths(examDate(logs), 4);
}
/** Reminder created when a student with an approved examination is moved to Personal. */
export function iuReminder(name: string, logs: { date: string }[]) {
  const exam = examDate(logs);
  return {
    title: `IU 4-mån - ${name.trim()}`,
    body: `Planera in\nBeställ samtal\nSkicka inbjudan\n\nGenomförs senast: ${addMonths(exam, 4)}`,
    due: addMonths(exam, 3) + 'T23:59',
  };
}
