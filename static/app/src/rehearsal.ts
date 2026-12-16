import type {
  SignalBundle,
  Person,
  CoverPolicy,
  WorkItem,
  ItemRef,
  HandoffPlan,
  ReturnRow,
  CoverMap,
  TopicRef,
} from '@shared/types';
import { addDays, proposeHandoff, routeItem } from '@shared/engine';
import { topicParts } from '@shared/engine/topics';

export const today = () => new Date().toISOString().slice(0, 10);
export const policy = (pass: boolean): CoverPolicy => ({
  mode: pass ? 'reply-and-pass' : 'reply-only',
  pass: { assignment: 'assign', mention: 'watch', approval: 'none' },
  replyOncePerThread: true,
});

const team = [
  ['anna', 'Anna Lind', 'Operations lead'],
  ['ben', 'Ben Okafor', 'Payments'],
  ['maya', 'Maya Park', 'Customer care'],
  ['luc', 'Luc Martin', 'Finance'],
];
export const crew: Person[] = team.map(([accountId, displayName, role]) => ({
  accountId,
  displayName,
  active: true,
}));

const tickets = [
  [
    'Payments',
    'Release the second vendor payout',
    'The bank has confirmed receipt. Match the settlement batch to the new invoice before release.',
  ],
  [
    'Refunds',
    'Review a duplicate refund',
    'Customer received two credits for one return. Check the gateway reversal before replying.',
  ],
  [
    'Partnerships',
    'Renew the North Pier agreement',
    'Only Anna attended the final negotiation. The rebate schedule is still open.',
  ],
  [
    'Payments',
    'Reconcile Friday’s settlement',
    'Two charges arrived after the cutoff. Add them to Monday’s batch.',
  ],
  [
    'Refunds',
    'Check the return window for Oslo',
    'The replacement arrived a week late. Confirm the extended return date.',
  ],
];
export const questions: Record<string, string> = {
  Payments: 'Can we release the vendor payout today?',
  Refunds: 'A customer got two refunds. Can you check the reversal?',
  Partnerships: 'Which rebate did North Pier agree to?',
};
export function sample(from: string, to: string): SignalBundle {
  const builtAt = new Date().toISOString();
  const activity: SignalBundle['activity'] = [];
  const openWork: WorkItem[] = tickets.map(([name, title, excerpt], i) => ({
    ref: `jira:issue:${140 + i}`,
    key: `OPS-${140 + i}`,
    kind: 'issue',
    title,
    excerpt,
    url: '',
    projectKey: 'OPS',
    issueType: 'Task',
    components: [name],
    labels: [],
    due: addDays(from, i),
    owner: 'anna',
    context: i === 2 ? ['jira:issue:120', 'jira:issue:121', 'jira:issue:122'] : [],
    writable: true,
    status: 'Open',
    statusCategory: 'new',
  }));
  const history = (topic: string, actor: string, start: number, count: number) => {
    for (let i = 0; i < count; i++)
      activity.push({
        ref: `jira:issue:${start + i}`,
        actor,
        role: 'resolver',
        at: addDays(today(), -i - 1) + 'T09:00:00Z',
        projectKey: 'OPS',
        components: [topic],
        labels: [],
        issueType: 'Task',
        linkedTo: [],
      });
  };
  history('Payments', 'anna', 50, 9);
  history('Payments', 'ben', 60, 12);
  history('Payments', 'luc', 72, 5);
  history('Refunds', 'anna', 80, 7);
  history('Refunds', 'maya', 90, 10);
  history('Refunds', 'ben', 101, 3);
  history('Partnerships', 'anna', 120, 4);
  return {
    builtAt,
    site: { cloudId: 'sample', baseUrl: '', timeZone: 'UTC' },
    subject: 'anna',
    period: { from, to },
    people: crew,
    openWork,
    activity,
    absences: [],
    assignable: { OPS: crew.map((p) => p.accountId) },
    coWork: [],
    health: {
      teamworkGraph: 'unavailable',
      confluence: 'not-connected',
      historyItems: activity.length,
      candidates: 3,
      notes: [],
    },
  };
}
export function samplePlan(from: string, to: string): HandoffPlan {
  const bundle = sample(from, to);
  return {
    ...proposeHandoff(bundle),
    id: 'preview',
    version: 1,
    absenceId: 'sample',
    owner: 'anna',
    period: bundle.period,
    createdBy: 'anna',
    createdAt: bundle.builtAt,
    computedMs: 0,
    health: bundle.health,
    status: 'draft',
  };
}
export function arrival(map: CoverMap, ref: TopicRef, day: string) {
  const [a, b] = topicParts(ref);
  const item = {
    projectKey: a,
    spaceKey: ref.startsWith('space:') ? a : undefined,
    labels: ref.startsWith('label:') ? [a] : [],
    components: b ? [b] : [],
    approval: ref.startsWith('approvals:'),
  };
  return routeItem(map, item, day);
}
export function returnRow(
  item: WorkItem,
  cover: string | null,
  via: ReturnRow['via'],
  done = false,
): ReturnRow {
  return {
    ref: item.ref,
    item: { ...item, owner: cover || 'anna', status: done ? 'Done' : cover ? 'In progress' : 'Open' },
    via,
    coveredBy: cover || 'anna',
    whileAway: { actors: cover ? [cover] : [], comments: 0, resolved: done },
    proposal: done ? 'done' : cover ? 'give-back' : 'keep-with-cover',
    decision: { selected: !!cover && !done },
  };
}

