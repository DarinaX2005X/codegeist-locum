// A bundle shaped like the shared demo site: the seeded Atlassian personas, an IT service desk (ITS) with
// components, Facilities (FAC), the HR desk with approvals, a Confluence space, and history that is a year old
// (nothing in the last 90 days), so recency has to come from «a person's last N items».

import type { Absence, ActivityItem, ActivityRole, CoWork, ItemRef, Person, SignalBundle, WorkItem } from '../../src/shared/types';

export const ID = {
  alana: 'acc-01-alana',
  mitch: 'acc-02-mitch',
  ada: 'acc-03-ada',
  jennifer: 'acc-04-jennifer',
  cassi: 'acc-05-cassi',
  emma: 'acc-06-emma',
  kevin: 'acc-07-kevin',
  max: 'acc-08-max',
  ryan: 'acc-09-ryan',
} as const;

export const TODAY = '2026-12-14'; // Monday
export const PERIOD = { from: '2026-12-15', to: '2027-01-06' };

const NAMES: Record<keyof typeof ID, string> = {
  alana: 'Alana Grant',
  mitch: 'Mitch Davis',
  ada: 'Ada Isadora',
  jennifer: 'Jennifer Evans',
  cassi: 'Cassi Owens',
  emma: 'Emma Paris',
  kevin: 'Kevin Campbell',
  max: 'Max Taylor',
  ryan: 'Ryan Lee',
};

const POLICY: Absence['policy'] = { mode: 'reply-and-pass', pass: { assignment: 'assign', mention: 'watch', approval: 'add-approver' }, replyOncePerThread: true };

export function absence(id: string, accountId: string, from: string, to: string, kind: Absence['kind'] = 'leave', status: Absence['status'] = 'planned'): Absence {
  return { id, accountId, from, to, kind, status, policy: POLICY, source: 'locum', planIds: [], createdBy: accountId, createdAt: '2026-12-10T09:00:00.000Z' };
}

interface Spec {
  project?: string;
  space?: string;
  components?: string[];
  labels?: string[];
  type?: string;
  linked?: ItemRef[];
}

let seq = 0;
function stamp(dayOffset: number): string {
  // Seed history: 2025, a year before today. dayOffset 0 = 2025-12-01, earlier items have larger offsets.
  const d = new Date(Date.UTC(2025, 11, 1) - dayOffset * 86_400_000 - (seq++ % 600) * 60_000);
  return d.toISOString();
}

class Builder {
  activity: ActivityItem[] = [];
  open: WorkItem[] = [];
  private issueNo = 10000;
  private pageNo = 500;

  issue(): ItemRef {
    return `jira:issue:${this.issueNo++}`;
  }
  page(): ItemRef {
    return `confluence:page:${this.pageNo++}`;
  }

  act(actor: string, ref: ItemRef, role: ActivityRole, day: number, s: Spec): void {
    this.activity.push({
      ref,
      actor,
      role,
      at: stamp(day),
      projectKey: s.project,
      spaceKey: s.space,
      components: s.components ?? [],
      labels: [...(s.labels ?? []), ...(s.project === 'ITS' ? ['seed-data'] : [])],
      issueType: s.type,
      linkedTo: s.linked ?? [],
    });
  }

  /** n closed issues for one person; returns their refs. */
  closed(actor: string, n: number, day: number, s: Spec, also: { who: string; role: ActivityRole }[] = []): ItemRef[] {
    const refs: ItemRef[] = [];
    for (let i = 0; i < n; i++) {
      const ref = this.issue();
      this.act(actor, ref, 'assignee', day + i, s);
      this.act(actor, ref, 'resolver', day + i, s);
      for (const a of also) this.act(a.who, ref, a.role, day + i, s);
      refs.push(ref);
    }
    return refs;
  }

  pages(actor: string, n: number, day: number, space: string, coEditors: string[] = []): ItemRef[] {
    const refs: ItemRef[] = [];
    for (let i = 0; i < n; i++) {
      const ref = this.page();
      this.act(actor, ref, 'contributor', day + i, { space });
      if (i < coEditors.length) this.act(coEditors[i], ref, 'contributor', day + i, { space });
      refs.push(ref);
    }
    return refs;
  }

  approvals(actor: string, n: number, day: number, project = 'HR'): ItemRef[] {
    const refs: ItemRef[] = [];
    for (let i = 0; i < n; i++) {
      const ref = this.issue();
      this.act(actor, ref, 'approver', day + i, { project, type: '[System] Service request with approvals' });
      refs.push(ref);
    }
    return refs;
  }

  task(owner: string, title: string, s: Spec & { due?: string; context?: ItemRef[]; approvers?: string[] }): WorkItem {
    const ref = this.issue();
    const n = ref.split(':')[2];
    const w: WorkItem = {
      ref,
      kind: 'issue',
      key: `${s.project ?? 'X'}-${Number(n) - 9000}`,
      title,
      excerpt: `${title}.`,
      url: `https://one-atlas-unqf.atlassian.net/browse/${s.project}-${Number(n) - 9000}`,
      projectKey: s.project,
      issueType: s.type ?? 'Task',
      components: s.components ?? [],
      labels: [...(s.labels ?? []), ...(s.project === 'ITS' ? ['seed-data'] : [])],
      due: s.due,
      status: 'In Progress',
      statusCategory: 'indeterminate',
      owner,
      approvers: s.approvers,
      context: s.context ?? [],
      writable: true,
    };
    this.open.push(w);
    return w;
  }
}

export interface FixtureOptions {
  /** Teamwork Graph teams: 'flat' = everyone shares the same 7 seeded teams (as on the demo site), 'varied', or 'none'. */
  teams?: 'flat' | 'varied' | 'none';
  people?: (keyof typeof ID)[];
  absences?: Absence[];
  noDueDates?: boolean;
}

/** The demo-site team around Alana Grant, who goes on leave from 15 Dec to 6 Jan. */
export function seedBundle(opts: FixtureOptions = {}): SignalBundle {
  seq = 0;
  const b = new Builder();
  const { alana, mitch, ada, jennifer, cassi, emma, kevin, max, ryan } = ID;
  const ITS = (components: string[], extra: Spec = {}): Spec => ({ project: 'ITS', components, type: 'Incident', ...extra });

  // Alana's history (newest first by day offset).
  const alanaLaptops = b.closed(alana, 6, 0, ITS(['Laptops']), [{ who: mitch, role: 'commenter' }]);
  b.closed(alana, 2, 8, ITS(['Laptops']));
  b.closed(alana, 4, 12, ITS(['VPN']), [{ who: ada, role: 'commenter' }]);
  b.closed(alana, 3, 20, ITS(['Access']));
  b.closed(alana, 3, 25, { project: 'ITS', labels: ['onboarding'], type: 'Service request' });
  const badge = b.closed(alana, 4, 30, { project: 'FAC', components: ['Badge readers'], type: 'Task' });
  b.pages(alana, 4, 35, 'IT', [cassi, cassi]);
  b.approvals(alana, 4, 40);
  b.closed(alana, 4, 60, ITS(['Laptops'])); // older, past her last 30

  // Colleagues.
  b.closed(mitch, 9, 1, ITS(['Laptops']));
  b.closed(mitch, 7, 15, ITS(['VPN']));
  b.closed(mitch, 2, 30, ITS(['Access']));
  b.closed(mitch, 40, 50, { project: 'ITO', components: ['Servers'], type: 'Incident' }); // most of his work is elsewhere, older

  b.closed(ada, 6, 3, ITS(['Access']));
  b.closed(ada, 2, 12, ITS(['VPN']));
  b.closed(ada, 3, 18, { project: 'ITS', labels: ['onboarding'], type: 'Service request' });

  b.closed(emma, 5, 2, ITS(['Laptops']));
  b.closed(emma, 1, 9, ITS(['VPN']));

  b.approvals(jennifer, 6, 2);
  b.closed(jennifer, 4, 10, { project: 'HR', type: 'Task' });
  b.approvals(ryan, 2, 5);
  b.closed(ryan, 3, 10, { project: 'HR', type: 'Task' });

  b.closed(cassi, 5, 4, { project: 'FAC', components: ['Cleaning'], type: 'Task' });
  b.pages(cassi, 3, 8, 'IT');

  b.closed(kevin, 4, 6, ITS(['Laptops']));
  b.closed(max, 6, 4, ITS(['VPN']));

  // Open work. Alana's is what the Hand off window lists.
  const due = (d: string) => (opts.noDueDates ? undefined : d);
  b.task(alana, 'Replace the battery on the reception laptop', { ...ITS(['Laptops']), due: due('2026-12-15') });
  b.task(alana, 'Reimage three laptops for the January starters', { ...ITS(['Laptops']), due: due('2026-12-18') });
  b.task(alana, 'VPN drops every 20 minutes for the Lisbon office', { ...ITS(['VPN']), due: due('2026-12-16') });
  b.task(alana, 'Give the auditors read access to the finance share', { ...ITS(['Access']), due: due('2026-12-17') });
  b.task(alana, 'Onboarding checklist for the new support hires', { project: 'ITS', labels: ['onboarding'], type: 'Service request' });
  b.task(alana, 'Badge reader on floor 3 rejects new cards', { project: 'FAC', components: ['Badge readers'], type: 'Task', due: due('2026-12-22'), context: badge.slice(0, 3) });
  b.task(alana, 'Update the IT runbook for the holiday rota', { project: 'ITS', type: 'Task', due: due('2027-01-05') });
  b.task(alana, 'Second monitor for the design team', { ...ITS(['Laptops']), due: due('2026-12-21'), context: alanaLaptops.slice(0, 1) });

  b.task(mitch, 'Patch the print server', { ...ITS(['Laptops']), due: due('2026-12-16') });
  b.task(mitch, 'Rotate the VPN certificates', { ...ITS(['VPN']), due: due('2026-12-28') });
  b.task(ada, 'Quarterly access review', { ...ITS(['Access']), due: due('2026-12-17') });
  for (let i = 0; i < 6; i++) b.task(emma, `Laptop ticket ${i + 1}`, { ...ITS(['Laptops']), due: due(`2026-12-${15 + (i % 3)}`) });
  b.task(jennifer, 'Holiday payroll cut-off', { project: 'HR', type: 'Task', due: due('2026-12-18') });
  b.task(cassi, 'Desk move for the finance team', { project: 'FAC', components: ['Cleaning'], type: 'Task', due: due('2026-12-17') });
  b.task(kevin, 'Kiosk keyboard', { ...ITS(['Laptops']), due: due('2026-12-16') });
  b.task(max, 'VPN client rollout', { ...ITS(['VPN']), due: due('2027-01-08') });
  b.task(ryan, 'Leave request for Alana', { project: 'HR', type: '[System] Service request with approvals', approvers: [alana] });

  const chosen = opts.people ?? (Object.keys(ID) as (keyof typeof ID)[]);
  const ids = new Set<string>(chosen.map((k) => ID[k]));
  const people: Person[] = chosen.map((k) => ({ accountId: ID[k], displayName: NAMES[k], active: true }));

  const coWork: CoWork[] = [];
  const teams = opts.teams ?? 'flat';
  if (teams !== 'none') {
    for (const p of people) {
      if (p.accountId === alana) continue;
      let n: number;
      if (teams === 'flat') n = 7;
      else n = p.accountId === ada ? 3 : p.accountId === mitch ? 1 : p.accountId === cassi ? 2 : 0;
      if (n === 0) continue;
      const items = Array.from({ length: n }, (_, i) => `manual:team:ari:cloud:identity::team/seed-${i + 1}` as ItemRef);
      coWork.push({ a: alana, b: p.accountId, items, source: 'teamwork-graph' });
    }
  }

  const absences = opts.absences ?? [
    absence('abs-alana', alana, PERIOD.from, PERIOD.to, 'leave'),
    absence('abs-mitch', mitch, '2026-12-21', '2026-12-24', 'conference'),
    absence('abs-max', max, '2026-12-14', '2027-01-08', 'leave', 'active'),
  ];

  const assignable: Record<string, string[]> = {
    ITS: [...ids].filter((id) => id !== kevin),
    FAC: [...ids],
    HR: [...ids],
    ITO: [...ids],
  };

  return {
    builtAt: `${TODAY}T08:00:00.000Z`,
    site: { cloudId: 'cloud-1', timeZone: 'Europe/Lisbon', baseUrl: 'https://one-atlas-unqf.atlassian.net' },
    subject: alana,
    period: PERIOD,
    people,
    openWork: b.open.filter((w) => ids.has(w.owner)),
    activity: b.activity.filter((a) => ids.has(a.actor)),
    absences: absences.filter((a) => ids.has(a.accountId)),
    assignable,
    coWork: coWork.filter((c) => ids.has(c.b)),
    health: { teamworkGraph: teams === 'none' ? 'empty' : 'ok', confluence: 'ok', historyItems: b.activity.length, candidates: people.length - 1, notes: [] },
  };
}

export const nameOf = (id: string) => Object.entries(ID).find(([, v]) => v === id)?.[0] ?? id;
