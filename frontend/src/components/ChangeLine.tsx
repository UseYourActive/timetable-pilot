import { Alert } from '@mui/material';
import type { RuleChange } from '../api/client';
import { withReadableDates } from '../lib/format';

/** What happened to the matches: a reward (E12) counts wishes that are met, every other rule counts violations. */
function sentence(change: RuleChange): string {
  if (change.reward) return `спазени предпочитани часове преди: ${change.matchesBefore}, след: ${change.matches}.`;
  // A rule can cost more with fewer matches (E13): "broken more: 7 → 6" would contradict itself.
  const worse = change.matches > change.matchesBefore ? 'се нарушава повече' : 'се влошава';
  const verb = change.worse ? worse : 'се подобрява';
  return `${verb}: ${change.matchesBefore} → ${change.matches} пъти.`;
}

/** One rule that changed with a previewed move of a class or an exam, in words. */
export function ChangeLine({ change }: { change: RuleChange }) {
  const severity = change.worse ? (change.hard ? 'error' : 'warning') : 'success';
  const kind = change.hard ? 'твърдо' : 'меко';
  // The examples of a reward are the wishes still met: next to "worse" they would read as violations.
  const examples = change.worse && !change.reward ? change.examples.slice(0, 3) : [];
  return (
    <Alert severity={severity}>
      {change.rule} {change.constraint} ({kind}){change.reward ? ': ' : ' '}
      {sentence(change)}
      {examples.length > 0 && ` ${withReadableDates(examples.join('; '))}`}
    </Alert>
  );
}
