import { describe, expect, it } from 'vitest';
import { resolveCover, topicsOf } from '../../src/backend/cover/resolve';
import { mergeAbsences } from '../../src/backend/cover/absences';
import { backOnDate, dayLabel } from '../../src/backend/cover/text';
import { idsInChangelogValue, mentionsInStorage, readJira } from '../../src/backend/cover/classify';
import { datesInText, leaveAbsence } from '../../src/backend/cover/leave';
import { absence, ADA, coverMap, MITCH } from './fake';

describe('topic → cover', () => {
  it('orders topics from most specific', () => {
    expect(topicsOf({ projectKey: 'FAC', components: ['Refunds'], labels: ['urgent'] })).toEqual(['component:FAC:Refunds', 'label:urgent', 'project:FAC']);
    expect(topicsOf({ projectKey: 'HR', components: ['x'], labels: [], approvalProject: 'HR' })).toEqual(['approvals:HR']);
  });

  it('uses the date-split assignment for the day (engine routeItem)', () => {
    const map = coverMap();
    map.assignments = [
      { topic: 'project:FAC', topicName: 'Facilities', cover: MITCH, from: '2026-12-10', to: '2026-12-18', evidence: [], text: '', runnersUp: [], changedByUser: false },
      { topic: 'project:FAC', topicName: 'Facilities', cover: ADA, from: '2026-12-19', to: '2027-01-05', evidence: [], text: '', runnersUp: [], changedByUser: false },
    ];
    const item = { projectKey: 'FAC', components: [], labels: [] };
    expect(resolveCover(map, item, '2026-12-14').cover).toBe(MITCH);
    expect(resolveCover(map, item, '2026-12-21').cover).toBe(ADA);
  });

  it('an approval goes to the approvals topic of its desk', () => {
    expect(resolveCover(coverMap(), { components: [], labels: [], approvalProject: 'HR' }, '2026-12-14')).toMatchObject({ topic: 'approvals:HR', cover: ADA });
  });

  it('falls back for work that matches no topic', () => {
    expect(resolveCover(coverMap(), { projectKey: 'ZZZ', components: [], labels: [] }, '2026-12-14')).toMatchObject({ topic: 'other', cover: MITCH });
  });
});

describe('absences and dates', () => {
  it('back on is the next weekday after the last day out', () => {
    expect(dayLabel(backOnDate('2027-01-05'))).toBe('Wed 6 Jan');
    expect(dayLabel(backOnDate('2026-12-18'))).toBe('Mon 21 Dec');
  });

  it('a Locum absence wins over the leave request it came from', () => {
    const leave = absence({ id: 'leave_1', source: 'jsm-request', sourceRef: 'jira:issue:9' });
    const locum = absence({ id: 'abs_9', sourceRef: 'jira:issue:9' });
    expect(mergeAbsences([locum], [leave], '2026-12-14').map((a) => a.id)).toEqual(['abs_9']);
    expect(mergeAbsences([], [leave], '2026-12-14').map((a) => a.id)).toEqual(['leave_1']);
    expect(mergeAbsences([absence({ status: 'cancelled' })], [], '2026-12-14')).toEqual([]);
  });
});

describe('HR leave requests', () => {
  const src = { projectKey: 'HR', requestTypeName: 'Request for Leave' };
  const issue = (fields: Record<string, unknown>) => ({ id: '12376', key: 'HR-29', fields: { reporter: { accountId: 'alana' }, status: { name: 'Resolved', statusCategory: { key: 'done' } }, summary: 'Request for Leave', created: '2026-12-01T10:00:00.000+0000', ...fields } });

  it('reads dates from the text of an approved request', () => {
    expect(datesInText('Out from 21 Dec 2026 to Jan 5, 2027')).toEqual(['2026-12-21', '2027-01-05']);
    const a = leaveAbsence(issue({ description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Vacation 2026-12-21 until 2027-01-05' }] }] } }), src)!;
    expect(a).toMatchObject({ id: 'leave_12376', accountId: 'alana', from: '2026-12-21', to: '2027-01-05', source: 'jsm-request', sourceRef: 'jira:issue:12376' });
  });

  it('skips declined or open requests and requests without dates', () => {
    expect(leaveAbsence(issue({ summary: 'Leave 2026-12-21 to 2026-12-24', resolution: { name: 'Declined' } }), src)).toBeNull();
    expect(leaveAbsence(issue({ summary: 'Leave 2026-12-21 to 2026-12-24', status: { name: 'Waiting for support', statusCategory: { key: 'indeterminate' } } }), src)).toBeNull();
    expect(leaveAbsence(issue({}), src)).toBeNull();
  });
});

describe('event reading', () => {
  it('reads the assignee on create (no changelog) and the derived key', () => {
    const lead = readJira({ eventType: 'avi:jira:assigned:issue', timestamp: '1797242404000', issue: { id: '1', key: 'A-1', fields: { assignee: { accountId: 'x' } } } }, 0)!;
    expect(lead.addressed).toEqual(['x']);
    expect(lead.eventKey).toBe('avi:jira:assigned:issue:1::1797242404000');
    expect(lead.eventAt).toBe(1797242404000);
  });

  it('reads approver changes and storage mentions', () => {
    expect(idsInChangelogValue('[a1, b2]')).toEqual(['a1', 'b2']);
    expect(readJira({ eventType: 'avi:jira:updated:issue', issue: { id: '1' }, changelog: { items: [{ field: 'status', to: '3' }] } }, 0)).toBeNull();
    expect(mentionsInStorage('<ac:link><ri:user ri:account-id="q1" /></ac:link> and <ri:user ri:account-id="q1"/>')).toEqual(['q1']);
  });
});
