/* The sample team the kit page renders. One source: every count, load, pick,
   reason and heading on the kit page is derived from these records, never typed
   twice. It mirrors what «Create a sample team» seeds; the real engine
   (lead-tech) replaces the small scoring below. Illustrative data. */
(function (global) {
  // Four working weeks from Monday 14 December 2026. Indexes 9 and 14 are public holidays.
  const DAYS = ['Mon 14', 'Tue 15', 'Wed 16', 'Thu 17', 'Fri 18', 'Mon 21', 'Tue 22', 'Wed 23', 'Thu 24', 'Fri 25',
    'Mon 28', 'Tue 29', 'Wed 30', 'Thu 31', 'Fri 1', 'Mon 4', 'Tue 5', 'Wed 6', 'Thu 7', 'Fri 8'];
  const MONTH = (i) => (i <= 13 ? 'Dec' : 'Jan');
  const dayName = (i) => `${DAYS[i]} ${MONTH(i)}`;
  const DAY_LETTERS = DAYS.map(d => d[0]);
  const HOLIDAYS = { 9: 'Christmas Day', 14: 'New Year’s Day' };
  const WEEKS = [['14 Dec', 0], ['21 Dec', 5], ['28 Dec', 10], ['4 Jan', 15]];
  const TODAY = 0;          // Monday 14 December 2026
  const CAPACITY = 2;       // a normal full day, in due-weighted units

  const people = {
    anna:   { id: 'anna', name: 'Anna Lindqvist', short: 'Anna', role: 'Backend engineer', hue: 25, trade: 'backend', away: { from: 0, to: 16, why: 'Vacation', back: 'Wed 6 Jan' } },
    ben:    { id: 'ben', name: 'Ben Okafor', short: 'Ben', role: 'Backend engineer', hue: 150, trade: 'backend', later: { from: 5, to: 8, why: 'Conference', back: 'Mon 28 Dec' } },
    marco:  { id: 'marco', name: 'Marco Rossi', short: 'Marco', role: 'Backend engineer', hue: 250, trade: 'backend' },
    lena:   { id: 'lena', name: 'Lena Fischer', short: 'Lena', role: 'Backend engineer', hue: 300, trade: 'backend', away: { from: 0, to: 4, why: 'Sick leave', back: 'Mon 21 Dec' } },
    chloe:  { id: 'chloe', name: 'Chloé Martin', short: 'Chloé', role: 'QA engineer', hue: 80, trade: 'qa' },
    dmitri: { id: 'dmitri', name: 'Dmitri Volkov', short: 'Dmitri', role: 'Frontend engineer', hue: 200, trade: 'frontend' },
    priya:  { id: 'priya', name: 'Priya Raman', short: 'Priya', role: 'Product designer', hue: 340, trade: 'design', later: { from: 17, to: 19, why: 'Vacation', back: 'Mon 11 Jan' } },
    sam:    { id: 'sam', name: 'Sam Whitaker', short: 'Sam', role: 'Engineering manager', hue: 110, trade: 'lead', later: { from: 10, to: 13, why: 'Vacation', back: 'Mon 4 Jan' } }
  };
  const TEAM = ['anna', 'ben', 'marco', 'lena', 'chloe', 'dmitri', 'priya'];
  const BOARD = ['anna', 'ben', 'marco', 'lena', 'chloe', 'dmitri', 'priya', 'sam'];
  // Every absence on the board, current or planned.
  const spans = (id) => [people[id].away, people[id].later].filter(Boolean);
  const outOn = (id, day) => spans(id).some(s => day >= s.from && day <= s.to);

  // What each person already has, by due day (index into DAYS).
  const own = {
    anna: [],
    ben: [['PAY-120', 1], ['PAY-133', 2], ['PAY-144', 7]],
    marco: [['PAY-161', 4], ['PAY-176', 8]],
    lena: [['PAY-109', 6], ['PAY-148', 7]],
    chloe: [['PAY-152', 1], ['PAY-169', 3], ['PAY-171', 8], ['PAY-172', 9]],
    dmitri: [['PAY-140', 2], ['PAY-157', 4], ['PAY-165', 6]],
    priya: [['PAY-150', 4]]
  };

  // Closed in the last 90 days, by component or label; pages co-edited with Anna.
  const history = {
    ben:    { Refunds: 5, API: 3, Reconciliation: 1, coedit: 3 },
    marco:  { Refunds: 1, API: 2, Reports: 3, Chargebacks: 2, coedit: 1 },
    lena:   { Refunds: 4, API: 2, Reconciliation: 1, coedit: 2 },
    chloe:  { 'flaky test': 6, API: 2, coedit: 2 },
    dmitri: { 'Checkout UI': 7, API: 1, coedit: 1 },
    priya:  { Docs: 3, 'Checkout UI': 2, coedit: 2 }
  };

  // Anna's open work.
  const tasks = [
    { key: 'PAY-131', title: 'Customer reports a double charge on order 58213', desc: 'Support ticket from a Lisbon merchant: one card was charged twice within four seconds. The second charge has no matching order event.', type: 'Bug', area: 'Refunds', trade: 'backend', due: 0 },
    { key: 'PAY-117', title: 'Settlement report shows EUR for SEK payouts', desc: 'The nightly settlement CSV takes the currency from the merchant account instead of the payout. Swedish merchants see amounts labelled EUR.', type: 'Bug', area: 'Reports', trade: 'backend', due: 1 },
    { key: 'PAY-142', title: 'Refund webhook retries stop after the third attempt', desc: 'Stripe sends charge.refunded again after a timeout, but the handler marks the event as processed before the ledger write, so attempts four and five are dropped.', type: 'Bug', area: 'Refunds', trade: 'backend', due: 2 },
    { key: 'PAY-170', title: 'ChargeServiceTest fails one run in ten on CI', desc: 'Fails on the shared runner only. The mock clock is created before the test container, so the expiry check sometimes sees yesterday.', type: 'Bug', area: 'flaky test', trade: 'qa', due: 3 },
    { key: 'PAY-151', title: 'Add an idempotency key to POST /charges', desc: 'Clients retry on 502 and create duplicate charges. Accept Idempotency-Key, keep it for 24 hours and return the first response for repeats.', type: 'Story', area: 'API', trade: 'backend', due: 4 },
    { key: 'PAY-174', title: 'Payout schedule copy for the Help Center', desc: 'Merchants ask why payouts land on Thursdays. Explain the T+2 schedule and bank holidays in two short paragraphs with one example.', type: 'Task', area: 'Docs', trade: 'design', due: 4 },
    { key: 'PAY-158', title: '3-D Secure fallback when the bank page times out', desc: 'After 30 seconds without a challenge result, show the retry screen instead of a blank frame and keep the basket.', type: 'Story', area: 'Checkout UI', trade: 'frontend', due: 6 },
    { key: 'PAY-88', title: 'Reconciliation rules for the Nordea bank feed', desc: 'Match incoming Nordea transfers to payouts by reference and amount, with a two-day window for weekend batches.', type: 'Task', area: 'Reconciliation', trade: 'backend', due: 7, exclusive: { only: 7, of: 8, ramp: 3 } },
    { key: 'PAY-166', title: 'Show saved card brand icons on checkout', desc: 'Returning customers see four dots and the last digits. Add the card brand mark next to them, with a text fallback for unknown brands.', type: 'Story', area: 'Checkout UI', trade: 'frontend', due: 8 }
  ];

  const weightOn = (due) => { const w = new Array(DAYS.length).fill(0); w[due] += 1; if (due > 0) w[due - 1] += 0.5; return w; };

  function loadOf(personId, extraKeys = []) {
    const ownW = new Array(DAYS.length).fill(0);
    (own[personId] || []).forEach(([, d]) => weightOn(d).forEach((v, i) => { ownW[i] += v; }));
    const inW = new Array(DAYS.length).fill(0);
    extraKeys.forEach(k => { const t = tasks.find(x => x.key === k); weightOn(t.due).forEach((v, i) => { inW[i] += v; }); });
    return { own: ownW, incoming: inW };
  }
  const dueThisWeek = (personId) => (own[personId] || []).filter(([, d]) => d <= 4).length;
  const isAway = (p, day = TODAY) => p.away && day >= p.away.from && day <= p.away.to;

  // Similar work counts most, working next to Anna helps, every item due this week
  // (already theirs or handed to them in this plan) pulls the score down.
  // A day that would go past a full day costs a lot: Locum does not propose overload.
  function score(task, personId, keys = []) {
    const h = history[personId] || {}; const p = people[personId];
    if (personId === 'anna' || isAway(p) || p.trade !== task.trade) return null;
    const after = loadOf(personId, [...keys, task.key]);
    const overflow = after.own.some((v, i) => v + after.incoming[i] > CAPACITY);
    const weekCount = dueThisWeek(personId) + keys.filter(k => tasks.find(x => x.key === k).due <= 4).length;
    return (h[task.area] || 0) * 2 + (h.coedit || 0) * 0.5 - weekCount * 0.8 - (overflow ? 6 : 0);
  }
  function candidates(task, keysBy = {}) {
    return TEAM.map(id => ({ id, s: score(task, id, keysBy[id] || []) })).filter(c => c.s !== null).sort((a, b) => b.s - a.s);
  }
  // The whole proposal, earliest due first, so one strong person is not handed everything.
  function plan() {
    const keysBy = {}; const picks = {};
    [...tasks].sort((a, b) => a.due - b.due).forEach(t => {
      const p = proposal(t, keysBy); picks[t.key] = p;
      if (p !== 'keep') (keysBy[p] = keysBy[p] || []).push(t.key);
    });
    return picks;
  }
  function unfit(task) {
    return TEAM.filter(id => id !== 'anna' && score(task, id) === null).map(id => {
      const p = people[id];
      if (isAway(p)) return { id, why: `${p.away.why}, back ${p.away.back}` };
      return { id, why: `${p.role}; this is ${task.trade === 'qa' ? 'test' : task.trade} work` };
    });
  }
  function proposal(task, keysBy = {}) {
    if (task.exclusive && task.exclusive.only / task.exclusive.of >= 0.75) return 'keep';
    const c = candidates(task, keysBy); return c.length ? c[0].id : 'keep';
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function facts(task, personId, incomingThisWeek = 0, { week = true } = {}) {
    if (personId === 'keep') {
      const e = task.exclusive;
      if (!e) return [{ kind: 'only', text: `No one else fits: no free ${task.trade} colleague this week` }];
      return [{ kind: 'only', text: `Only Anna touched <b>${e.only} of ${e.of}</b> linked issues and pages` },
              { kind: 'ramp', text: `About <b>${plural(e.ramp, 'day', 'days')}</b> for anyone else to catch up` }];
    }
    const h = history[personId] || {}; const out = [];
    const n = h[task.area] || 0;
    out.push({ kind: 'similar', text: n ? `<b>${n}</b> ${task.area} ${n === 1 ? 'issue' : 'issues'} closed in 90 days` : `No ${task.area} work in 90 days` });
    if (h.coedit) out.push({ kind: 'together', text: `<b>${plural(h.coedit, 'page', 'pages')}</b> co-edited with Anna` });
    const w = dueThisWeek(personId);
    const more = incomingThisWeek ? `, ${incomingThisWeek} more from Anna` : '';
    if (week) out.push({ kind: 'week', text: w ? `<b>${w}</b> due this week${more}` : `Nothing due this week${more}` });
    return out;
  }

  // While Anna is away: what arrived for her and where it went.
  const coverLog = [
    { time: 'Tue 15 Dec, 10:42', kind: 'New assignment', icon: 'arrived', item: { key: 'PAY-181', title: 'Chargeback evidence upload fails for PDFs over 5 MB' }, from: 'Jira automation «Chargebacks to Anna»', to: 'marco', facts: [{ kind: 'similar', text: '<b>2</b> Chargebacks issues closed in 90 days' }, { kind: 'week', text: '<b>1</b> due this week' }], state: 'routed' },
    { time: 'Tue 15 Dec, 11:05', kind: 'Mention in Confluence', icon: 'mention', item: { key: 'Q1 payments roadmap', title: 'Can you confirm the Nordea cut-off time?' }, from: 'Olga Petrova', to: 'anna', facts: [{ kind: 'only', text: 'Asks about Nordea reconciliation, which only Anna worked on' }], state: 'held', note: 'Olga was told Anna is back on Mon 4 Jan.' },
    { time: 'Wed 16 Dec, 09:12', kind: 'Mention in Jira', icon: 'mention', item: { key: 'PAY-151', title: 'Should the key expire after 24 hours or after the charge settles?' }, from: 'Chloé Martin', to: 'ben', facts: [{ kind: 'routed', text: 'Ben has PAY-151 since Mon 14 Dec' }], state: 'routed' },
    { time: 'Wed 16 Dec, 14:30', kind: 'Approval request', icon: 'approve', item: { key: 'CHG-77', title: 'Raise the refund limit to 2,000 EUR' }, from: 'Jira Service Management', to: null, facts: [{ kind: 'only', text: 'Approvals need the Payments approver role; nobody else on the team has it' }], state: 'choose' }
  ];

  // After: the return briefing, one slip per item, as Anna sees it on Mon 4 Jan.
  const briefing = [
    { key: 'PAY-142', title: 'Refund webhook retries stop after the third attempt', who: 'ben', status: 'done', what: 'Fixed on Thu 17 Dec: the ledger write now happens before the event is marked processed.', comments: 4 },
    { key: 'PAY-151', title: 'Add an idempotency key to POST /charges', who: 'ben', status: 'progress', what: 'In review since Tue 22 Dec. Ben asks you to check the 24 hour retention before it merges.', comments: 6, needs: true },
    { key: 'PAY-88', title: 'Reconciliation rules for the Nordea bank feed', who: 'anna', status: 'untouched', what: 'Stayed with you as decided on Fri 11 Dec. Nobody worked on it; it was due Wed 23 Dec.', comments: 0, needs: true },
    { key: 'Q1 payments roadmap', title: 'Olga asked: can you confirm the Nordea cut-off time?', who: 'anna', held: true, status: 'untouched', what: 'Held for you on Tue 15 Dec. Olga knows you are back today.', comments: 1, needs: true },
    { key: 'PAY-181', title: 'Chargeback evidence upload fails for PDFs over 5 MB', who: 'ben', caught: true, status: 'progress', what: 'Assigned to you on Tue 15 Dec by automation and moved to Ben. He has a fix in progress.', comments: 3 },
    { key: 'PAYD-208', title: 'Refund over the limit: 2,400 EUR for order 58213', who: 'sam', caught: true, status: 'done', what: 'Sam approved it on Tue 15 Dec as your deputy.', comments: 1 }
  ];

  // ---- Anna's desk: the topics that bring her work, and who covers each while she is out ----
  const topics = [
    { id: 'refunds', label: 'Refunds', kind: 'component', where: 'Component in PAY', area: 'Refunds', trade: 'backend', volume: 14 },
    { id: 'api', label: 'Charges API', kind: 'component', where: 'Component in PAY', area: 'API', trade: 'backend', volume: 9 },
    { id: 'reports', label: 'Settlement reports', kind: 'component', where: 'Component in PAY', area: 'Reports', trade: 'backend', volume: 5 },
    { id: 'help', label: 'Payouts help pages', kind: 'space', where: 'Confluence space HELP', area: 'Docs', trade: 'design', volume: 4 },
    { id: 'nordea', label: 'Nordea reconciliation', kind: 'label', where: 'Label in PAY', area: 'Reconciliation', trade: 'backend', volume: 6, exclusive: { only: 7, of: 8 } },
    { id: 'approvals', label: 'Refund approvals', kind: 'approvals', where: 'Approver on the Payments service desk', trade: 'approver', volume: 11 }
  ];
  const approvers = ['sam', 'marco'];
  const absence = people.anna.away;
  const workDays = (from, to) => { const d = []; for (let i = from; i <= to; i++) if (!HOLIDAYS[i]) d.push(i); return d; };
  // Days of Anna's absence on which this colleague is out too.
  const clash = (id) => workDays(absence.from, absence.to).filter(d => outOn(id, d));
  function coverScore(topic, id) {
    const p = people[id]; if (id === 'anna') return null;
    if (topic.trade === 'approver') { if (!approvers.includes(id)) return null; return (id === 'sam' ? 3 : 2) - clash(id).length * 0.2; }
    if (p.trade !== topic.trade) return null;
    const h = history[id] || {}; const days = workDays(absence.from, absence.to).length;
    if (clash(id).length > days / 2) return null;            // out for most of her absence: not a cover
    return (h[topic.area] || 0) * 2 + (h.coedit || 0) * 0.5 - clash(id).length * 0.5;
  }
  // Each topic a colleague already covers costs 3, so one strong person is not given the whole desk.
  const coverCandidates = (topic, taken = {}) => BOARD.map(id => ({ id, s: coverScore(topic, id) })).filter(c => c.s !== null)
    .map(c => ({ ...c, s: c.s - (taken[c.id] || 0) * 3 })).sort((a, b) => b.s - a.s);
  function coverMap() {
    const map = {}; const taken = {};
    topics.forEach(t => {
      const id = t.exclusive && t.exclusive.only / t.exclusive.of >= 0.75 ? 'hold' : (coverCandidates(t, taken)[0] || { id: 'hold' }).id;
      map[t.id] = id; if (id !== 'hold') taken[id] = (taken[id] || 0) + 1;
    });
    return map;
  }
  function coverFacts(topic, id) {
    if (id === 'hold') return [{ kind: 'only', text: `Only Anna touched <b>${topic.exclusive.only} of ${topic.exclusive.of}</b> linked issues and pages` }];
    if (topic.trade === 'approver') return [{ kind: 'approve', text: `Has the approver role on the Payments desk` }];
    const h = history[id] || {}; const out = [];
    const n = h[topic.area] || 0;
    out.push({ kind: 'similar', text: n ? `<b>${n}</b> ${topic.area} ${n === 1 ? 'issue' : 'issues'} closed in 90 days` : `No ${topic.area} work in 90 days` });
    if (h.coedit) out.push({ kind: 'together', text: `<b>${plural(h.coedit, 'page', 'pages')}</b> co-edited with Anna` });
    return out;
  }
  // Stretches of Anna's absence when the chosen cover is out as well: the gaps the board flags.
  function gaps(map = coverMap()) {
    const out = [];
    topics.forEach(t => {
      const id = map[t.id]; if (id === 'hold') return;
      const c = clash(id); if (!c.length) return;
      out.push({ topic: t, id, from: c[0], to: c[c.length - 1] });
    });
    return out;
  }

  // ---- The switchboard: what arrived for Anna, newest last ----
  const catches = [
    { id: 'c1', time: '10:42', ago: '1 h ago', kind: 'assigned', label: 'New assignment', where: 'jira', item: { key: 'PAY-181', title: 'Chargeback evidence upload fails for PDFs over 5 MB' }, from: 'Jira automation «Chargebacks to Anna»', topic: 'refunds', did: 'assigned' },
    { id: 'c2', time: '11:05', ago: '58 min ago', kind: 'mention', label: 'Mention in Confluence', where: 'confluence', item: { key: 'Q1 payments roadmap', title: 'Can you confirm the Nordea cut-off time?' }, from: 'Olga Petrova', topic: 'nordea', did: 'held' },
    { id: 'c3', time: '11:31', ago: '32 min ago', kind: 'approval', label: 'Approval request', where: 'jsm', item: { key: 'PAYD-208', title: 'Refund over the limit: 2,400 EUR for order 58213' }, from: 'Payments service desk', topic: 'approvals', did: 'approver' },
    { id: 'c4', time: '11:58', ago: '5 min ago', kind: 'mention', label: 'Mention in Jira', where: 'jira', item: { key: 'PAY-151', title: 'Should the key expire after 24 hours or after the charge settles?' }, from: 'Chloé Martin', topic: 'api', did: 'watcher' }
  ];
  // The one that arrives while the kit page is open.
  const incoming = { id: 'c5', time: '12:03', ago: 'just now', kind: 'mention', label: 'Mention in Jira', where: 'jira', item: { key: 'PAY-142', title: 'Is the retry limit configurable per merchant?' }, from: 'Dmitri Volkov', topic: 'refunds', did: 'watcher' };

  // The engine checked against this site's own past reassignments (illustrative figures for the sample).
  const trackRecord = { hits: 23, cases: 27, months: 12 };

  // Things the Jira and Confluence APIs cannot change, listed with links.
  const byHand = [
    { what: 'Automation rule «Chargebacks to Anna»', where: 'Project settings, Automation' },
    { what: 'Plan «Payments Q1» lists Anna as an assignee in 3 places', where: 'Plans' }
  ];

  const holds = {
    pages: ['Payments runbook', 'Refunds: how retries work', 'Nordea feed: reconciliation rules', 'On-call notes, December'],
    filters: ['PAY: my open bugs', 'Payments health (dashboard)'],
    roles: ['Component lead, Refunds']
  };

  global.LocumSample = { DAYS, DAY_LETTERS, HOLIDAYS, WEEKS, dayName, TODAY, CAPACITY, people, TEAM, BOARD, own, history, tasks, coverLog, briefing, trackRecord, byHand, holds,
    topics, approvers, catches, incoming, spans, outOn, clash, coverCandidates, coverMap, coverFacts, gaps, workDays,
    loadOf, dueThisWeek, isAway, candidates, unfit, proposal, plan, facts };
})(window);
