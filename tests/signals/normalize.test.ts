import { describe, expect, it } from 'vitest';
import {
  addDays, buildCoWork, decisionIsApproved, excerptOf, foldTwgState, isRealColleague, issueToActivity, issueToWorkItem, lastNPerActor,
  leaveDates, parseDateLoose, pickPool, toIso, twgNote,
} from '../../src/backend/signals/normalize';
import type { ActivityItem } from '../../src/shared/types';

const issue = (over: any = {}) => ({
  id: '10001',
  key: 'PAY-1',
  fields: {
    summary: 'Refund webhook retries',
    description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Retries stop after the first 500.' }] }] },
    status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
    duedate: '2026-12-18',
    priority: { name: 'High' },
    components: [{ name: 'Payments' }, { name: 'API' }],
    labels: ['refunds', 'b2b'],
    issuetype: { name: 'Bug' },
    issuelinks: [{ inwardIssue: { id: '10002' } }],
    subtasks: [{ id: '10003' }],
    parent: { id: '10000' },
    project: { key: 'PAY' },
    updated: '2026-03-04T10:11:12.345+0500',
    created: '2026-03-01T10:00:00.000+0500',
    assignee: { accountId: 'alana' },
    reporter: { accountId: 'mitch' },
    ...over,
  },
});

describe('issue to work item', () => {
  it('maps fields, sorts components and labels, links context', () => {
    const w = issueToWorkItem(issue(), 'https://x.atlassian.net/');
    expect(w.ref).toBe('jira:issue:10001');
    expect(w.url).toBe('https://x.atlassian.net/browse/PAY-1');
    expect(w.components).toEqual(['API', 'Payments']);
    expect(w.labels).toEqual(['b2b', 'refunds']);
    expect(w.context).toEqual(['jira:issue:10002', 'jira:issue:10003', 'jira:issue:10000']);
    expect(w.statusCategory).toBe('indeterminate');
    expect(w.owner).toBe('alana');
    expect(w.excerpt).toBe('Retries stop after the first 500.');
  });
  it('handles an unassigned issue without due date', () => {
    const w = issueToWorkItem(issue({ assignee: null, duedate: null }), 'https://x');
    expect(w.owner).toBe('');
    expect(w.due).toBeUndefined();
  });
  it('shortens long descriptions', () => {
    expect(excerptOf('a'.repeat(400)).length).toBe(220);
  });
});

describe('issue to activity', () => {
  it('gives assignee and reporter, resolver when done', () => {
    const open = issueToActivity(issue());
    expect(open.map((a) => [a.actor, a.role])).toEqual([['alana', 'assignee'], ['mitch', 'reporter']]);
    const done = issueToActivity(issue({ status: { statusCategory: { key: 'done' } }, resolutiondate: '2026-03-10T09:00:00.000+0500' }));
    expect(done[0].role).toBe('resolver');
    expect(done[0].at).toBe('2026-03-10T04:00:00.000Z');
  });
  it('adds commenters once and not the assignee', () => {
    const a = issueToActivity(
      issue({ comment: { comments: [{ author: { accountId: 'ada' }, created: '2026-03-02T10:00:00.000+0500' }, { author: { accountId: 'ada' }, created: '2026-03-03T10:00:00.000+0500' }, { author: { accountId: 'alana' }, created: '2026-03-03T10:00:00.000+0500' }] } }),
      { comments: true },
    );
    expect(a.filter((x) => x.role === 'commenter').map((x) => x.actor)).toEqual(['ada']);
  });
  it('toIso reads Jira offsets', () => {
    expect(toIso('2026-03-04T10:11:12.345+0500')).toBe('2026-03-04T05:11:12.345Z');
    expect(toIso('nonsense')).toBeUndefined();
  });
});

describe('last N per actor', () => {
  const mk = (actor: string, n: number): ActivityItem => ({ ref: `jira:issue:${n}`, actor, role: 'assignee', at: `2026-01-${String(n).padStart(2, '0')}T00:00:00.000Z`, components: [], labels: [], linkedTo: [] });
  it('keeps the newest N of each person, not a calendar window', () => {
    const items = [1, 2, 3, 4, 5].map((n) => mk('a', n)).concat([1, 2].map((n) => mk('b', n)));
    const out = lastNPerActor(items, 3);
    expect(out.filter((x) => x.actor === 'a').map((x) => x.ref)).toEqual(['jira:issue:5', 'jira:issue:4', 'jira:issue:3']);
    expect(out.filter((x) => x.actor === 'b')).toHaveLength(2);
  });
  it('drops exact duplicates and is deterministic', () => {
    const items = [mk('a', 1), mk('a', 1), mk('a', 2)];
    expect(lastNPerActor(items, 5)).toHaveLength(2);
    expect(lastNPerActor([...items].reverse(), 5)).toEqual(lastNPerActor(items, 5));
  });
});

describe('candidate pool', () => {
  it('ranks shared teams above project activity above plain assignable, never the subject', () => {
    const pool = pickPool({
      subject: 'alana',
      teamMembers: new Map([['mitch', 2], ['alana', 3]]),
      projectActivity: new Map([['ada', 30], ['jen', 5]]),
      assignable: { PAY: ['alana', 'mitch', 'ada', 'jen', 'zed', 'amy'] },
      max: 10,
    });
    expect(pool).toEqual(['mitch', 'ada', 'jen', 'amy', 'zed']);
  });
  it('respects the cap and a person with no signals still gets a pool', () => {
    const pool = pickPool({ subject: 's', teamMembers: new Map(), projectActivity: new Map(), assignable: { A: ['b', 'c', 'd'] }, max: 2 });
    expect(pool).toEqual(['b', 'c']);
  });
  it('keeps only real colleagues', () => {
    expect(isRealColleague({ accountId: 'x', active: true, accountType: 'atlassian' })).toBe(true);
    expect(isRealColleague({ accountId: 'x', active: true, accountType: 'app' })).toBe(false);
    expect(isRealColleague({ accountId: 'x', active: false, accountType: 'atlassian' })).toBe(false);
  });
});

describe('co-work', () => {
  it('builds team, page and issue co-work for the subject and each candidate', () => {
    const act = (actor: string, id: string): ActivityItem => ({ ref: `jira:issue:${id}`, actor, role: 'assignee', at: '2026-01-01T00:00:00.000Z', components: [], labels: [], linkedTo: [] });
    const cw = buildCoWork({
      subject: 'alana',
      candidates: ['mitch', 'ada'],
      sharedTeams: new Map([['mitch', ['t1', 't2']]]),
      pagesBy: new Map([['p1', ['alana', 'mitch']], ['p2', ['alana', 'ada']], ['p3', ['mitch']]]),
      pageSource: 'teamwork-graph',
      activity: [act('alana', '1'), act('alana', '2'), act('mitch', '2'), act('ada', '9')],
    });
    expect(cw).toEqual([
      { a: 'alana', b: 'ada', items: ['confluence:page:p2'], source: 'teamwork-graph' },
      { a: 'alana', b: 'mitch', items: ['manual:team:t1', 'manual:team:t2'], source: 'teamwork-graph' },
      { a: 'alana', b: 'mitch', items: ['confluence:page:p1'], source: 'teamwork-graph' },
      { a: 'alana', b: 'mitch', items: ['jira:issue:2'], source: 'jira' },
    ]);
  });
});

describe('Teamwork Graph state and text', () => {
  it('folds calls into one state, telling permission from failure', () => {
    expect(foldTwgState([])).toBe('unavailable');
    expect(foldTwgState([{ state: 'empty' }, { state: 'ok' }])).toBe('ok');
    expect(foldTwgState([{ state: 'empty' }, { state: 'empty' }])).toBe('empty');
    expect(foldTwgState([{ state: 'error', error: 'Missing scope read:graph:user:atlassian' }])).toBe('no-scope');
    expect(foldTwgState([{ state: 'error', error: 'boom' }, { state: 'empty' }])).toBe('unavailable');
    expect(foldTwgState([{ state: 'throttled' }])).toBe('throttled');
  });
  it('says it in plain words and names the fallback', () => {
    expect(twgNote('no-scope', 'Alana', { teams: 0, pages: 0 })).toMatch(/Teamwork Graph not granted on this site: reasons use Jira history only/);
    expect(twgNote('empty', 'Alana Grant', { teams: 0, pages: 0 })).toMatch(/Alana Grant/);
    expect(twgNote('ok', 'A', { teams: 1, pages: 3 })).toBe('Teamwork Graph answered: 1 shared team and 3 co-edited pages count as co-work.');
  });
});

describe('leave requests', () => {
  it('parses the date formats Jira uses', () => {
    expect(parseDateLoose('2026-12-20')).toBe('2026-12-20');
    expect(parseDateLoose('2026-12-20T00:00:00.000+0000')).toBe('2026-12-20');
    expect(parseDateLoose('20/Dec/26')).toBe('2026-12-20');
    expect(parseDateLoose('5 Jan 2027')).toBe('2027-01-05');
    expect(parseDateLoose('Annual leave')).toBeUndefined();
  });
  it('finds start and end by label, or by order when labels say nothing', () => {
    expect(leaveDates([{ label: 'Start date', value: '2026-12-20' }, { label: 'End date', value: '2027-01-03' }])).toEqual({ from: '2026-12-20', to: '2027-01-03' });
    expect(leaveDates([{ label: 'Date 2', value: '2027-01-03' }, { label: 'Date 1', value: '2026-12-20' }])).toEqual({ from: '2026-12-20', to: '2027-01-03' });
    expect(leaveDates([{ label: 'Summary', value: 'Holiday' }])).toEqual({});
  });
  it('approved only when every decided approval approved, or the status says so', () => {
    expect(decisionIsApproved([{ finalDecision: 'approved' }], 'Open')).toBe(true);
    expect(decisionIsApproved([{ finalDecision: 'approved' }, { finalDecision: 'declined' }], 'Open')).toBe(false);
    expect(decisionIsApproved([{ finalDecision: 'pending' }], 'Waiting for approval')).toBe(false);
    expect(decisionIsApproved([], 'Approved')).toBe(true);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
});
