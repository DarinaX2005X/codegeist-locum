/* Locum kit page. Plain functions that return markup for each shared component,
   so builders can read one function and port it to a React component 1:1.
   Everything is derived from LocumSample (data.js). */
(function () {
  const S = window.LocumSample; const P = S.people; const I = window.lcIcon;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const initials = (p) => p.name.split(' ').map(w => w[0]).join('').slice(0, 2);
  const task = (key) => S.tasks.find(t => t.key === key);

  /* ---------- primitives ---------- */
  const avatar = (p, size = '', away = false) => `<span class="lc-avatar ${size ? 'lc-avatar--' + size : ''}" style="--hue:${p.hue}" ${away ? 'data-away' : ''} aria-hidden="true">${initials(p)}</span>`;
  const person = (p, size = '') => `<span class="lc-person">${avatar(p, size)}<span class="lc-person__text"><span class="lc-person__name">${esc(p.name)}</span><span class="lc-person__role">${esc(p.role)}</span></span></span>`;
  const fact = (f) => `<button type="button" class="lc-fact" data-kind="${f.kind}">${I(f.kind === 'routed' ? 'routed' : f.kind)}<span>${f.text}</span></button>`;
  const dueFact = (t) => `<button type="button" class="lc-fact" data-kind="due" ${t.due <= 1 ? 'data-soon' : ''}>${I('due')}<span>${t.due === S.TODAY ? 'Due <b>today</b>' : 'Due <b>' + S.DAYS[t.due] + ' Dec</b>'}</span></button>`;

  /* ---------- the week ---------- */
  function dayParts(load, i) {
    const cap = S.CAPACITY, own = load.own[i], inc = load.incoming[i], total = own + inc;
    const ownH = Math.min(own, cap) / cap * 100;
    const inH = Math.max(0, Math.min(total, cap) - Math.min(own, cap)) / cap * 100;
    const overH = Math.min(Math.max(0, total - cap) / cap, 0.45) * 100;
    return { ownH, inH, overH, over: total > cap, busy: total >= cap * 0.75 };
  }
  function week(load, { full = false, days = full ? 10 : 5, offDays = [] } = {}) {
    let cells = '';
    for (let i = 0; i < days; i++) {
      const d = dayParts(load, i);
      cells += `<span class="lc-week__day" data-i="${i}" ${i === S.TODAY ? 'data-today' : ''} ${offDays.includes(i) ? 'data-off' : ''}>`
        + `<span class="lc-week__fill lc-week__fill--own" style="height:${d.ownH}%"></span>`
        + `<span class="lc-week__fill lc-week__fill--in" style="bottom:${d.ownH}%;height:${d.inH}%"></span>`
        + `<span class="lc-week__fill lc-week__fill--over" style="bottom:100%;height:${d.overH}%"></span></span>`;
    }
    return `<span class="lc-week ${full ? 'lc-week--full' : ''}" style="--days:${days}" role="img" aria-label="${esc(weekSay(load, days))}">${cells}</span>`;
  }
  function paintWeek(el, load) {
    $$('.lc-week__day', el).forEach(cell => {
      const i = +cell.dataset.i; const d = dayParts(load, i);
      const [o, n, v] = cell.children; const before = n.style.height;
      o.style.height = d.ownH + '%'; n.style.bottom = d.ownH + '%'; n.style.height = d.inH + '%'; v.style.height = d.overH + '%';
      if (before !== n.style.height) { cell.removeAttribute('data-pulse'); void cell.offsetWidth; cell.setAttribute('data-pulse', ''); }
    });
    el.setAttribute('aria-label', weekSay(load, $$('.lc-week__day', el).length));
  }
  function weekSay(load, days = 5) {
    const over = [], busy = [];
    for (let i = 0; i < Math.min(days, 5); i++) { const d = dayParts(load, i); if (d.over) over.push(S.DAYS[i].slice(0, 3)); else if (d.busy) busy.push(S.DAYS[i].slice(0, 3)); }
    const list = (a) => a.length > 2 ? `${a[0]} to ${a[a.length - 1]}` : a.join(' and ');
    if (over.length) return `Too much on ${list(over)}`;
    if (busy.length) return `Busy ${list(busy)}`;
    return 'Room every day';
  }
  const isOver = (say) => say.startsWith('Too much');
  const weekline = (load, opts) => `<span class="lc-weekline">${week(load, opts)}<span class="lc-weekline__say" ${isOver(weekSay(load)) ? 'data-over' : ''}>${weekSay(load)}</span></span>`;
  const dayLabels = (days = 10) => `<div class="lc-days" style="--days:${days}" aria-hidden="true">${S.DAY_LETTERS.slice(0, days).map((d, i) => `<span ${i === S.TODAY ? 'data-today' : ''}>${d}</span>`).join('')}</div>`;

  const inout = (p) => {
    const out = S.isAway(p);
    return `<span class="lc-inout" data-state="${out ? 'out' : 'in'}"><span class="lc-inout__slot" aria-hidden="true"><span class="lc-inout__mag"></span></span><span><span class="lc-inout__word">${out ? 'Out' : 'In'}</span>${out ? ` <span class="lc-quiet">until ${p.away.back.replace('Mon ', '')}</span>` : ''}</span></span>`;
  };

  /* ---------- the Hand off plan (one source for rows, crew and button) ---------- */
  const plan = { picks: S.plan(), base: S.plan(), selected: new Set(S.tasks.map(t => t.key)), state: {} };
  const incomingKeys = (pid) => S.tasks.filter(t => plan.selected.has(t.key) && plan.picks[t.key] === pid).map(t => t.key);
  const incomingThisWeek = (pid, exceptKey) => incomingKeys(pid).filter(k => k !== exceptKey && task(k).due <= 4).length;
  const loadFor = (pid) => S.loadOf(pid, incomingKeys(pid));

  /* ---------- picker ---------- */
  function triggerInner(t, pid, st = '') {
    if (pid === 'keep') return `<span class="lc-option__keep" aria-hidden="true">${I('held')}</span><span class="lc-picker__who"><span class="lc-picker__for">Stays with</span><span class="lc-picker__name">Anna, nobody takes it</span></span><span class="lc-picker__chev">${I('chevron')}</span>`;
    const p = P[pid];
    const load = loadFor(pid); const say = weekSay(load);
    return `${avatar(p, '40')}<span class="lc-picker__who"><span class="lc-picker__for">${st === 'passed' ? 'Now with' : 'For'}</span><span class="lc-picker__name">${esc(p.name)}</span><span class="lc-weekline__say" ${say.startsWith('Too much') ? 'data-over' : ''}>${say}</span></span>${week(load)}<span class="lc-picker__chev">${I('chevron')}</span>`;
  }
  const trigger = (t, pid, extra = '', st = '') => `<button type="button" class="lc-picker__trigger" aria-haspopup="listbox" aria-expanded="false" ${pid === 'keep' ? 'data-keep' : ''} ${extra} aria-label="Stand-in for ${t.key}">${triggerInner(t, pid, st)}</button>`;

  function menu(t, current, { stat = false } = {}) {
    const cands = S.candidates(t); const base = plan.base[t.key];
    const opt = (pid, why, { disabled = false } = {}) => {
      const p = P[pid]; const sel = pid === current;
      return `<button type="button" class="lc-option" role="option" data-pid="${pid}" aria-selected="${sel}" ${disabled ? 'aria-disabled="true"' : ''}>${avatar(p, '', disabled)}<span class="lc-option__text"><span class="lc-option__name">${esc(p.name)}</span><span class="lc-option__why">${why}</span></span>${disabled ? '' : week(loadFor(pid))}</button>`;
    };
    const why = (pid) => S.facts(t, pid).map(f => f.text.replace(/<\/?b>/g, ''))[0];
    let html = '';
    if (base !== 'keep') html += `<div class="lc-menu__group lc-menu__group--pick" role="group" aria-label="Locum's pick"><div class="lc-menu__head">Locum's pick</div>${opt(base, why(base))}</div>`;
    const rest = cands.filter(c => c.id !== base);
    if (rest.length) html += `<div class="lc-menu__group" role="group" aria-label="Also fits"><div class="lc-menu__head">Also fits</div>${rest.map(c => opt(c.id, why(c.id))).join('')}</div>`;
    const no = S.unfit(t);
    if (no.length) html += `<div class="lc-menu__group" role="group" aria-label="Away or a different job"><div class="lc-menu__head">Away or a different job</div>${no.map(u => opt(u.id, esc(u.why), { disabled: true })).join('')}</div>`;
    html += `<div class="lc-menu__group lc-menu__group--apart" role="group" aria-label="Nobody"><button type="button" class="lc-option" role="option" data-pid="keep" aria-selected="${current === 'keep'}"><span class="lc-option__keep" aria-hidden="true">${I('held')}</span><span class="lc-option__text"><span class="lc-option__name">Nobody, keep with Anna</span><span class="lc-option__why">${base === 'keep' ? 'Locum suggests this: ' + S.facts(t, 'keep')[0].text.replace(/<\/?b>/g, '') : 'It waits for her return'}</span></span></button></div>`;
    return `<div class="lc-menu ${stat ? 'lc-menu--static' : ''}" role="listbox" aria-label="Who takes ${t.key}">${html}</div>`;
  }

  /* ---------- the handoff row ---------- */
  const statusText = {
    proposed: '', changed: '', keep: '', off: '',
    passing: 'Assigning in Jira',
    passed: 'Checked in Jira, note added',
    dropped: 'Jira didn’t answer in time. Anna still has it.'
  };
  function rowWhy(t, pid) {
    if (pid === 'keep') return `<span class="lc-row__whyhead">Why it stays</span>${S.facts(t, 'keep').map(fact).join('')}`;
    return `<span class="lc-row__whyhead">Why ${esc(P[pid].short)}</span>${S.facts(t, pid, 0, { week: false }).map(fact).join('')}`;
  }
  function rowState(t) {
    if (plan.state[t.key]) return plan.state[t.key];
    if (!plan.selected.has(t.key)) return 'off';
    if (plan.picks[t.key] === 'keep') return 'keep';
    return plan.picks[t.key] !== plan.base[t.key] ? 'changed' : 'proposed';
  }
  function rowNote(t, st) {
    const pid = plan.picks[t.key];
    if (st === 'changed') return `<span>Your pick. Locum suggested ${plan.base[t.key] === 'keep' ? 'keeping it with Anna' : esc(P[plan.base[t.key]].short)}.</span><button type="button" class="lc-link lc-link--quiet lc-small" data-undo="${t.key}">Use Locum’s pick</button>`;
    if (st === 'keep' && plan.base[t.key] === 'keep') return `<span>Locum suggests keeping this with Anna</span>`;
    if (st === 'off') return `<span>Not in this handoff</span>`;
    return '';
  }
  function row(t, { state, pid } = {}) {
    if (pid) plan.picks[t.key] = pid;
    pid = plan.picks[t.key]; const st = state || rowState(t);
    const status = statusText[st] ? `<div class="lc-row__status" role="status">${st === 'passed' ? I('check') : st === 'dropped' ? I('close') : ''}<span>${(plan.stateText && plan.stateText[t.key] && !state) ? plan.stateText[t.key] : statusText[st]}</span>${st === 'dropped' ? `<button type="button" class="lc-btn lc-btn--retry lc-btn--compact" data-retry="${t.key}">${I('retry')}Retry</button>` : ''}</div>` : `<div class="lc-row__note">${rowNote(t, st)}</div>`;
    const locked = ['passing', 'passed'].includes(st);
    return `<div class="lc-row" data-key="${t.key}" data-state="${st}">
      <label class="lc-tick lc-row__tick"><input type="checkbox" ${plan.selected.has(t.key) && st !== 'off' ? 'checked' : ''} ${locked ? 'disabled' : ''} aria-label="Include ${t.key} in this handoff"></label>
      <div class="lc-row__task">
        <div class="lc-row__title"><span class="lc-row__key">${t.key}</span><span class="t" title="${esc(t.title)}">${esc(t.title)}</span>${dueFact(t)}</div>
        <div class="lc-row__desc">${esc(t.desc)}</div>
        <div class="lc-row__why">${rowWhy(t, pid)}</div>
      </div>
      <div class="lc-row__for"><div class="lc-picker">${trigger(t, pid, locked ? 'disabled' : '', st)}</div>${status}</div>
    </div>`;
  }

  /* ---------- crew: each stand-in's week above the button ---------- */
  const CREW = ['ben', 'marco', 'chloe', 'dmitri', 'priya'];
  function crewCard(pid) {
    const n = incomingKeys(pid).length; const p = P[pid];
    const load = loadFor(pid); const say = weekSay(load);
    return `<div class="lc-crew__card" data-pid="${pid}" ${n ? '' : 'data-none'}><span class="lc-person">${avatar(p, '24')}<span class="lc-person__text"><span class="lc-person__name lc-small">${esc(p.name)}</span><span class="lc-crew__count">${n ? `Takes ${n} from Anna` : 'Takes nothing from Anna'}</span></span></span>
      <span class="lc-crew__week">${dayLabels(5)}${week(load).replace('class="lc-week ', 'class="lc-week lc-week--mid ')}</span><span class="lc-weekline__say" ${say.startsWith('Too much') ? 'data-over' : ''}>${say}</span></div>`;
  }
  const crew = () => `<div class="lc-crew__head"><span class="lc-heading">Their week with this handoff</span><span class="lc-small lc-quiet">Grey is work they already have, red print is what they take from Anna</span></div><div class="lc-crew" aria-label="What each stand-in's week looks like with this handoff">${CREW.map(crewCard).join('')}</div>`;

  function summary() {
    const sel = S.tasks.filter(t => plan.selected.has(t.key));
    const moving = sel.filter(t => plan.picks[t.key] !== 'keep').length;
    const keeping = S.tasks.length - moving;
    const over = CREW.filter(pid => weekSay(loadFor(pid)).startsWith('Too much')).map(pid => P[pid].short);
    return { moving, keeping, over };
  }

  /* ---------- the Hand off window ---------- */
  function dialog() {
    const a = P.anna; const tr = S.trackRecord; const sm = summary();
    return `<section class="lc-dialog" role="dialog" aria-labelledby="ho-title" id="handoff">
      <header class="lc-dialog__head">${avatar(a, '40')}
        <div><h2 class="lc-title" id="ho-title">Hand off Anna’s open issues</h2>
          <div class="lc-dialog__sub"><span>${I('out')} Before she goes: ${a.away.why.toLowerCase()}, Mon 14 Dec to Tue 5 Jan</span><span>${S.tasks.length} open issues, each with a stand-in Locum picked from your team’s history</span></div></div>
        <button type="button" class="lc-btn lc-btn--quiet" aria-label="Close">${I('close')}</button></header>
      <div class="lc-dialog__bar"><span>On this site, the person who finished reassigned work was among Locum’s top three picks in <b>${tr.hits} of ${tr.cases}</b> handoffs over the last ${tr.months} months.</span><button type="button" class="lc-link lc-small">How this is checked</button></div>
      <div class="lc-dialog__body"><div class="lc-rows" id="ho-rows">${S.tasks.map(t => row(t)).join('')}</div></div>
      <footer class="lc-dialog__foot">
        <div id="ho-crew">${crew()}</div>
        <div class="lc-dialog__actions"><span class="lc-dialog__consequence" id="ho-say" ${sm.over.length ? 'data-over' : ''}>${sayText(sm)}</span>
          <span style="display:flex;gap:var(--s-2)"><button type="button" class="lc-btn lc-btn--quiet">Cancel</button><button type="button" class="lc-btn lc-btn--primary" id="ho-go">${goText(sm)}</button></span></div>
      </footer></section>`;
  }
  const sayText = (sm) => sm.over.length ? `${sm.over.join(' and ')} would be over a full day this week. Change a stand-in or go ahead.` : `${sm.keeping ? sm.keeping + ' stays with Anna. ' : ''}Every stand-in gets a note in the issue.`;
  const goText = (sm) => sm.moving ? `Hand off ${sm.moving} ${sm.moving === 1 ? 'issue' : 'issues'}` : 'Nothing to hand off';

  function refresh(changedKey) {
    const root = $('#handoff'); if (!root) return;
    S.tasks.forEach(t => {
      const el = $(`.lc-row[data-key="${t.key}"]`, root); const st = rowState(t); const pid = plan.picks[t.key];
      if (t.key === changedKey || el.dataset.pid !== pid || el.dataset.state !== st) {
        const holder = document.createElement('div'); holder.innerHTML = row(t); const fresh = holder.firstElementChild; fresh.dataset.pid = pid;
        if (t.key === changedKey) $$('.lc-fact', fresh).forEach(f => f.setAttribute('data-changed', ''));
        el.replaceWith(fresh);
      } else {
        const wk = $('.lc-week', el); if (wk && pid !== 'keep') paintWeek(wk, loadFor(pid));
        const say = $('.lc-weekline__say', el); if (say && pid !== 'keep') { const s = weekSay(loadFor(pid)); say.textContent = s; say.toggleAttribute('data-over', s.startsWith('Too much')); }
        const why = $('.lc-row__why', el); if (why) why.innerHTML = rowWhy(t, pid);
      }
    });
    CREW.forEach(pid => {
      const card = $(`.lc-crew__card[data-pid="${pid}"]`, root); const n = incomingKeys(pid).length;
      paintWeek($('.lc-week', card), loadFor(pid));
      const s = weekSay(loadFor(pid)); const say = $('.lc-weekline__say', card); say.textContent = s; say.toggleAttribute('data-over', s.startsWith('Too much'));
      $('.lc-crew__count', card).textContent = n ? `Takes ${n} from Anna` : 'Takes nothing from Anna';
      card.toggleAttribute('data-none', !n);
    });
    const sm = summary(); const say = $('#ho-say'); say.textContent = sayText(sm); say.toggleAttribute('data-over', !!sm.over.length);
    const go = $('#ho-go'); if (go.getAttribute('aria-busy') !== 'true' && !go.dataset.done) { go.textContent = goText(sm); go.disabled = !sm.moving; }
  }
  function flashCrew(pids) { pids.forEach(pid => { const c = $(`.lc-crew__card[data-pid="${pid}"]`); if (!c) return; c.setAttribute('data-touched', ''); setTimeout(() => c.removeAttribute('data-touched'), 900); }); }

  /* open menu handling, shared by every picker on the page */
  let openMenu = null;
  function closeMenu(focusBack = true) {
    if (!openMenu) return; const { trig, el } = openMenu; el.remove(); trig.setAttribute('aria-expanded', 'false'); if (focusBack) trig.focus(); openMenu = null;
  }
  function choose(key, pid) {
    const prev = plan.picks[key]; if (pid === prev) return;
    plan.picks[key] = pid; plan.selected.add(key); delete plan.state[key];
    refresh(key); flashCrew([prev, pid].filter(x => x && x !== 'keep'));
  }
  document.addEventListener('click', (e) => {
    const trig = e.target.closest('#handoff .lc-picker__trigger');
    if (trig && !trig.disabled) {
      const key = trig.closest('.lc-row').dataset.key;
      if (openMenu && openMenu.trig === trig) { closeMenu(); return; }
      closeMenu(false);
      const holder = document.createElement('div'); holder.innerHTML = menu(task(key), plan.picks[key]); const el = holder.firstElementChild;
      trig.parentElement.appendChild(el); trig.setAttribute('aria-expanded', 'true'); openMenu = { trig, el, key };
      const first = $('.lc-option[aria-selected="true"]', el) || $('.lc-option:not([aria-disabled])', el); first && first.setAttribute('data-active', '');
      return;
    }
    const opt = e.target.closest('#handoff .lc-option');
    if (opt && openMenu) { if (opt.getAttribute('aria-disabled') === 'true') return; const key = openMenu.key; closeMenu(); choose(key, opt.dataset.pid); return; }
    if (openMenu && !e.target.closest('.lc-menu')) closeMenu(false);
    const undo = e.target.closest('[data-undo]'); if (undo) { choose(undo.dataset.undo, plan.base[undo.dataset.undo]); return; }
    const retry = e.target.closest('[data-retry]'); if (retry) { pass(retry.dataset.retry, false); return; }
    if (e.target.closest('#ho-go')) go();
  });
  document.addEventListener('change', (e) => {
    const box = e.target.closest('#handoff .lc-row__tick input'); if (!box) return;
    const key = box.closest('.lc-row').dataset.key; box.checked ? plan.selected.add(key) : plan.selected.delete(key); refresh(key);
  });
  document.addEventListener('keydown', (e) => {
    if (!openMenu) return; const opts = $$('.lc-option:not([aria-disabled="true"])', openMenu.el);
    const cur = opts.findIndex(o => o.hasAttribute('data-active'));
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); opts.forEach(o => o.removeAttribute('data-active')); const n = opts[(cur + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length]; n.setAttribute('data-active', ''); n.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); const key = openMenu.key; const pid = opts[cur].dataset.pid; closeMenu(); choose(key, pid); }
  });

  /* the press: each selected row is assigned, read back and checked; one fails once to show the retry */
  const failOnce = new Set(['PAY-117']);
  function setRow(key, st, text) { plan.state[key] = st; plan.stateText = plan.stateText || {}; if (text) plan.stateText[key] = text; else delete plan.stateText[key]; refresh(key); }
  function pass(key, first) {
    setRow(key, 'passing', 'Assigning in Jira');
    setTimeout(() => setRow(key, 'passing', 'Reading back from Jira'), 520);
    return new Promise(res => setTimeout(() => {
      if (first && failOnce.has(key)) { failOnce.delete(key); setRow(key, 'dropped'); }
      else setRow(key, 'passed', 'Checked in Jira, note added');
      finish(); res();
    }, 1100));
  }
  function go() {
    const btn = $('#ho-go'); if (btn.getAttribute('aria-busy') === 'true' || btn.dataset.done) return;
    const keys = S.tasks.filter(t => plan.selected.has(t.key) && plan.picks[t.key] !== 'keep' && plan.state[t.key] !== 'passed').map(t => t.key); if (!keys.length) return;
    btn.setAttribute('aria-busy', 'true'); btn.textContent = `Handing off ${keys.length}…`;
    keys.forEach((k, i) => setTimeout(() => pass(k, true), Math.min(i * 160, 900)));
  }
  function finish() {
    const keys = S.tasks.filter(t => plan.selected.has(t.key) && plan.picks[t.key] !== 'keep').map(t => t.key);
    const st = keys.map(k => plan.state[k]); if (st.some(s => s === 'passing' || !s)) return;
    const btn = $('#ho-go'); const failed = st.filter(s => s === 'dropped').length; const ok = st.filter(s => s === 'passed').length;
    btn.removeAttribute('aria-busy');
    if (failed) { btn.textContent = `Retry ${failed}`; $('#ho-say').textContent = `${ok} handed off and checked. ${failed} didn’t reach Jira; Anna still has ${failed === 1 ? 'it' : 'them'}.`; }
    else { btn.textContent = 'See the result'; btn.dataset.done = '1'; btn.onclick = () => document.getElementById('result').scrollIntoView({ behavior: 'smooth' }); $('#ho-say').textContent = `${ok} handed off and checked in Jira. New work for Anna goes to her cover map until Wed 6 Jan.`; }
  }

  /* ---------- slips: the handoff note, the cover log entry, the return briefing ---------- */
  function slip({ kind, time = '', state = '', fields = [], ticks = [], foot = '' }) {
    return `<article class="lc-slip" ${state ? `data-state="${state}"` : ''}><div class="lc-slip__paper">
      <div class="lc-slip__head"><span class="lc-slip__kind">${kind}</span>${time ? `<span class="lc-slip__time">${time}</span>` : ''}</div>
      <dl class="lc-slip__fields">${fields.map(([dt, dd]) => `<dt>${dt}</dt><dd>${dd}</dd>`).join('')}</dl>
      ${ticks.length ? `<div class="lc-slip__ticks">${ticks.map(([label, on, tone]) => `<span class="lc-box" ${on ? 'data-on' : ''} ${tone ? `data-tone="${tone}"` : ''}>${label}</span>`).join('')}</div>` : ''}
      ${foot ? `<div class="lc-slip__foot">${foot}</div>` : ''}</div></article>`;
  }
  const itemLine = (key, title) => `<span class="lc-slip__item"><span class="lc-slip__key">${esc(key)}</span>${esc(title)}</span>`;
  function handoffNote(state = 'passed') {
    const t = task('PAY-142');
    return slip({ kind: 'Handed to you', time: 'Mon 14 Dec, 09:31', fields: [
      ['For', person(P.ben, '24')],
      ['From', `<span class="lc-person">${avatar(P.anna, '24')}<span>Anna Lindqvist, <span class="lc-quiet">back on Wed 6 Jan</span></span></span>`],
      ['Why you', `<span class="lc-facts">${S.facts(t, 'ben').map(fact).join('')}</span>`],
      ['Due', `<b>Wed 16 Dec</b>`],
      ['Read first', `<span style="display:grid;gap:4px"><button class="lc-link" type="button">Refunds: how retries work</button><button class="lc-link" type="button">Payments runbook, section 4</button></span>`],
      ['Last decision', `<blockquote class="lc-slip__quote">Let’s keep the retry limit at five and fix the order of writes instead of raising it.<cite>Anna Lindqvist, Thu 10 Dec</cite></blockquote>`],
      ['Open question', `Does the fix need a backfill for refunds dropped since 1 Dec?`]
    ], ticks: [['Handed off and checked', state !== 'held', 'checked'], ['Done', false], ['Needs Anna', false]],
    foot: `<span class="lc-small lc-quiet" style="margin-right:auto">When Anna is back, Locum asks you both whether it goes back to her.</span><button type="button" class="lc-btn lc-btn--compact">Open in Locum</button>` });
  }
  // In the issue panel of an item that was caught: the stand-in sees whom they cover for and why it reached them.
  function caughtNote() {
    const t = topic('refunds');
    return slip({ kind: 'Caught for you', time: 'Tue 15 Dec, 12:03', fields: [
      ['For', `<span class="lc-person">${avatar(P.ben, '24')}<span><b>Ben Okafor</b>, <span class="lc-quiet">covering Refunds for Anna</span></span></span>`],
      ['Arrived as', `A mention of Anna by Dmitri Volkov: “Is the retry limit configurable per merchant?”`],
      ['Why you', `<span class="lc-facts">${S.coverFacts(t, 'ben').map(fact).join('')}</span>`],
      ['Anna’s last word', `<blockquote class="lc-slip__quote">Let’s keep the retry limit at five and fix the order of writes instead of raising it.<cite>Anna Lindqvist, Thu 10 Dec</cite></blockquote>`],
      ['Until', `Anna is back on Wed 6 Jan. Your answer goes on her pad.`]
    ], ticks: [['Seen', true, 'checked'], ['Answered', false], ['Needs Anna', false]],
    foot: `<button type="button" class="lc-btn lc-btn--compact lc-btn--quiet">Send to someone else</button><button type="button" class="lc-btn lc-btn--compact">Open in Locum</button>` });
  }
  function coverSlip(e, arriving = false) {
    const to = e.to ? P[e.to] : null;
    const where = e.state === 'routed' ? `${person(to, '24')}` : e.state === 'held' ? `<span class="lc-person">${avatar(P.anna, '24')}<span>Held for Anna</span></span>` : `<span><b>Waiting for you</b></span>`;
    const foot = e.state === 'choose' ? `<button type="button" class="lc-btn lc-btn--compact">Open CHG-77</button><button type="button" class="lc-btn lc-btn--compact lc-btn--primary">Approve as manager</button>` : e.state === 'routed' ? `<button type="button" class="lc-btn lc-btn--compact lc-btn--quiet">Send to someone else</button>` : '';
    return slip({ kind: e.kind, time: e.time, state: arriving ? 'arriving' : (e.state === 'held' ? 'held' : ''), fields: [
      ['Item', itemLine(e.item.key, e.item.title)], ['From', esc(e.from)], [e.state === 'routed' ? 'Went to' : 'Now', where],
      ['Why', `<span class="lc-facts">${e.facts.map(fact).join('')}</span>${e.note ? `<div class="lc-small lc-quiet" style="margin-top:6px">${e.note}</div>` : ''}`]
    ], foot });
  }
  function briefSlip(b) {
    const who = P[b.who];
    const foot = b.who === 'anna' ? `<button type="button" class="lc-btn lc-btn--compact lc-btn--primary">Open it</button>`
      : b.status === 'done' ? `<span class="lc-small lc-quiet" style="margin-right:auto">${b.comments} comments while you were away</span><button type="button" class="lc-btn lc-btn--compact">Read the thread</button>`
      : `<button type="button" class="lc-btn lc-btn--compact lc-btn--quiet">Leave with ${who.short}</button><button type="button" class="lc-btn lc-btn--compact lc-btn--primary">Take it back</button>`;
    const kind = b.who === 'anna' ? (b.held ? 'Held for you' : 'Kept for you') : b.caught ? `Arrived while away, went to ${who.short}` : `Handed to ${who.short}`;
    return slip({ kind, state: b.who === 'anna' ? 'held' : '', fields: [
      ['Item', itemLine(b.key, b.title)], ['Who had it', b.who === 'anna' ? 'Stayed with you' : person(who, '24')], ['What happened', esc(b.what)]
    ], ticks: [['Done', b.status === 'done', 'checked'], ['In progress', b.status === 'progress'], ['Needs you', !!b.needs, 'needs']], foot });
  }

  /* ---------- screens ---------- */
  function resultScreen() {
    const picks = S.plan(); const by = {};
    S.tasks.forEach(t => { const p = picks[t.key]; (by[p] = by[p] || []).push(t); });
    const moved = S.tasks.filter(t => picks[t.key] !== 'keep');
    const stack = (pid) => { const ts = by[pid] || []; if (!ts.length) return ''; const p = P[pid];
      return `<div class="lc-stack"><div class="lc-stack__who">${avatar(p, '40')}<div><div class="lc-strong">${esc(p.name)}</div><div class="lc-small lc-quiet">${ts.length === 1 ? 'Took 1 issue' : `Took ${ts.length} issues`}</div></div></div>
        <div class="lc-stack__slips" style="--n:${ts.length}">${ts.map((t, i) => `<div class="lc-mini" style="--i:${i}"><span class="lc-slip__key">${t.key}</span><span class="lc-mini__t">${esc(t.title)}</span><span class="lc-box" data-on data-tone="checked">Checked in Jira</span></div>`).join('')}</div></div>`; };
    return `<div class="lc-screen">
      <div class="lc-result__top"><div><h1 class="lc-display">Anna is covered</h1><p class="lc-body lc-quiet lc-measure">${moved.length} issues went to ${Object.keys(by).filter(k => k !== 'keep').length} people. Locum read each one back from Jira, and every stand-in has a note in the issue. Until she is back on Wed 6 Jan, whatever new arrives for her goes to her cover map.</p></div>
        <div class="lc-result__actions"><button type="button" class="lc-btn lc-btn--primary">Open the switchboard</button><button type="button" class="lc-btn">Export CSV</button></div></div>
      <div class="lc-stacks">${CREW.map(stack).join('')}</div>
      <div class="lc-cols lc-cols--even">
        <div class="lc-notice">${I('held')}<div><b>Stays with Anna</b><br>${(by.keep || []).map(t => `${t.key} ${esc(t.title)}`).join('')}. Only she touched 7 of 8 linked items.</div><span></span></div>
        <div class="lc-notice">${I('external')}<div><b>Change these by hand</b><br>${S.byHand.map(b => `<button class="lc-link" type="button">${esc(b.what)}</button>`).join('<br>')}</div><span></span></div>
      </div></div>`;
  }

  function briefingScreen() {
    const items = [...S.briefing].sort((a, b) => (b.needs ? 1 : 0) - (a.needs ? 1 : 0));
    const needs = items.filter(b => b.needs).length;
    const back = S.briefing.filter(b => b.who !== 'anna' && b.status !== 'done').length;
    return `<div class="lc-screen"><div class="lc-screenhead"><div><h1 class="lc-display">While you were out</h1><p class="lc-body lc-quiet" style="margin:var(--s-2) 0 0">Mon 14 Dec to Tue 5 Jan. Locum caught ${S.catches.length + 1} things for you and ${S.tasks.length - 1} issues were handed off. ${needs} need you first.</p></div>
      <button type="button" class="lc-btn lc-btn--primary" style="height:var(--h-field)">Take back ${back} unfinished</button></div>
      <div class="lc-brief">${items.map(briefSlip).join('')}</div></div>`;
  }

  function startArea(state = 'rest') {
    const stages = [['Creating the Payments sample project', 'done'], ['Adding 7 people with their roles', state === 'pending' ? 'now' : 'todo'], ['Writing 90 days of issues, comments and pages', 'todo']];
    const right = `<div class="lc-start__art" aria-hidden="true">
      ${['ben', 'anna', 'chloe'].map((id, i) => `<div class="lc-start__line">${avatar(P[id])}<span class="lc-strong lc-small">${P[id].name}</span>${inout(P[id])}${week(S.loadOf(id, id === 'ben' ? ['PAY-142'] : []))}</div>`).join('')}
      <div class="lc-start__slip">${slip({ kind: 'Handed to you', fields: [['For', 'Ben Okafor'], ['Item', itemLine('PAY-142', 'Refund webhook retries stop after the third attempt')]] })}</div></div>`;
    const action = state === 'pending'
      ? `<ol class="lc-stages" aria-live="polite">${stages.map(([s, st]) => `<li data-st="${st}">${st === 'done' ? I('check') : '<span class="lc-stages__dot"></span>'}${s}</li>`).join('')}</ol>`
      : `<div style="display:flex;flex-wrap:wrap;gap:var(--s-3);align-items:center"><button type="button" class="lc-btn lc-btn--primary" style="height:var(--h-field)">Create a sample team</button><button type="button" class="lc-btn lc-btn--quiet">Pick someone from my team</button></div>`;
    return `<div class="lc-start"><div style="display:grid;gap:var(--s-4)"><h1 class="lc-title">Try Locum on a sample team first</h1>
      <p class="lc-body lc-quiet" style="margin:0;max-width:46ch">Locum picks stand-ins from a team’s history, and this site doesn’t have much yet. The sample is a separate project with seven people and 90 days of work. Your own projects stay as they are, and you can remove the sample in one click.</p>${action}</div>${right}</div>`;
  }

  function askField(state = 'rest') {
    const help = { rest: 'Opens Rovo chat with the Locum agent', pending: 'Opening Rovo chat…', error: 'Rovo isn’t turned on for this site. An admin can turn it on in Atlassian Administration.' }[state];
    return `<div class="lc-field" data-state="${state}"><label class="lc-field__label" for="ask-${state}">Ask Locum</label>
      <div class="lc-field__box ${state === 'focus' ? 'is-focus' : ''}">${I('ask')}<input id="ask-${state}" placeholder="Who covers Anna this week?" ${state === 'filled' || state === 'pending' ? 'value="What is due for Anna before Friday?"' : ''}><button type="button" class="lc-btn lc-btn--compact ${state === 'pending' ? '' : 'lc-btn--primary'}" ${state === 'pending' ? 'aria-busy="true"' : ''}>Ask in Rovo</button></div>
      <div class="lc-field__help">${help || ''}</div></div>`;
  }

  /* ---------- the live core: cover map, catches, replies ---------- */
  const cover = S.coverMap();
  const topic = (id) => S.topics.find(t => t.id === id);
  const back = (p) => (p.away || p.later).back;
  const topicSign = { component: 'component', space: 'page', label: 'tag', approvals: 'approve' };
  const span = (a, b) => a === b ? S.dayName(a) : `${S.DAYS[a]} to ${S.dayName(b)}`;

  // The reply Locum posts in the thread. Plain text: Jira renders it as a comment by the app user «Locum».
  function replyLines(c) {
    const a = P.anna; const t = topic(c.topic); const who = cover[c.topic]; const w = who !== 'hold' ? P[who] : null;
    const first = `${a.short} is out of office and back on ${back(a)}.`;
    if (c.did === 'assigned') return [first, `${w.name} covers ${t.label} for her, so this issue is now assigned to him.`];
    if (c.did === 'watcher') return [first, `${w.name} covers ${t.label} for her and is now watching this issue, so your question has reached him.`];
    if (c.did === 'approver') return [first, `${w.name} approves refunds for her while she is away and is now the approver on this request.`];
    return [first, `Only she has worked on ${t.label}, so this waits for her. If it can’t wait, ${P[cover.refunds].name} covers Refunds and can help.`];
  }
  const didText = (c) => { const w = cover[c.topic] !== 'hold' ? P[cover[c.topic]] : null;
    return { assigned: `Assigned it to ${w && w.short} and replied in the thread`, watcher: `Added ${w && w.short} as a watcher and replied in the thread`, approver: `Made ${w && w.short} the approver and replied in the thread`, held: 'Kept it for Anna and replied in the thread' }[c.did]; };
  // full: the slip with its reasons (gallery, detail). compact: the switchboard feed.
  function catchSlip(c, { state = '', arriving = false, compact = false } = {}) {
    const id = cover[c.topic]; const t = topic(c.topic);
    const to = id === 'hold' ? `<span class="lc-person">${avatar(P.anna, '24')}<span>Held for Anna</span></span>` : `<span class="lc-person">${avatar(P[id], '24')}<span><b>${esc(P[id].name)}</b> <span class="lc-quiet">covers ${esc(t.label)}</span></span></span>`;
    const undone = state === 'undone';
    const open = `<button type="button" class="lc-btn lc-btn--compact">Open ${esc(c.item.key.startsWith('Q1') ? 'page' : c.item.key)}</button>`;
    const foot = undone ? `<span class="lc-small lc-quiet" style="margin-right:auto">Undone at 12:06: reply deleted, ${id === 'hold' ? 'nothing else changed' : esc(P[id].short) + ' no longer has it'}.</span><button type="button" class="lc-btn lc-btn--compact">Redo</button>`
      : `<span class="lc-small lc-quiet" style="margin-right:auto">${didText(c)}</span><button type="button" class="lc-btn lc-btn--compact lc-btn--quiet" data-undo-catch="${c.id}">${I('back')}Undo</button>${open}`;
    const fields = compact
      ? [['Item', itemLine(c.item.key, c.item.title)], ['From', esc(c.from)], [id === 'hold' ? 'Now' : 'Went to', to], ['In the thread', `<span class="lc-reply-text">${replyLines(c).map(esc).join(' ')}</span>`]]
      : [['Item', itemLine(c.item.key, c.item.title)], ['From', esc(c.from)], [id === 'hold' ? 'Now' : 'Went to', to],
         ['Why', `<span class="lc-facts">${S.coverFacts(t, id).map(fact).join('')}</span>`],
         ['In the thread', `<blockquote class="lc-slip__quote lc-reply-quote">${replyLines(c).map(esc).join(' ')}</blockquote>`]];
    return `<div class="lc-catch" data-catch="${c.id}" ${compact ? 'data-compact' : ''}>${slip({ kind: c.label, time: `${c.time}, ${c.ago}`, state: undone ? 'held' : arriving ? 'arriving' : (id === 'hold' ? 'held' : ''), fields, foot })}</div>`;
  }
  // How the reply looks inside Jira: a plain comment by the app.
  function threadReply(c, { where = 'Jira' } = {}) {
    return `<article class="lc-thread" aria-label="Comment by Locum in ${where}">
      <div class="lc-thread__prev"><span class="lc-avatar lc-avatar--24" style="--hue:${c.from.startsWith('Chlo') ? 80 : c.from.startsWith('Dmi') ? 200 : c.from.startsWith('Olga') ? 60 : 110}" aria-hidden="true">${c.from.split(' ').map(w => w[0]).join('').slice(0, 2)}</span><div><div class="lc-small"><b>${esc(c.from.replace(/«.*»/, '').trim())}</b> <span class="lc-quiet">${c.time}</span></div><p class="lc-small" style="margin:2px 0 0">${c.kind === 'approval' ? 'Requested approval from <b>Anna Lindqvist</b>.' : c.kind === 'assigned' ? 'Assigned this issue to <b>Anna Lindqvist</b>.' : `<span class="lc-thread__mention">@Anna Lindqvist</span> ${esc(c.item.title)}`}</p></div></div>
      <div class="lc-thread__reply"><img src="../brand/locum-icon.svg" alt="" width="24" height="24"><div><div class="lc-small"><b>Locum</b> <span class="lc-quiet">${c.time}, a few seconds later</span></div>${replyLines(c).map(l => `<p class="lc-small" style="margin:4px 0 0">${esc(l)}</p>`).join('')}</div></div></article>`;
  }

  /* the in/out board: home. Four working weeks, who is out when, gaps in cover */
  function ioBoard() {
    const picks = S.plan(); const gaps = S.gaps(cover);
    const head = `<div class="lc-io__row lc-io__head"><span></span><span></span><div class="lc-io__days lc-io__weeks">${S.WEEKS.map(([w, i]) => `<span class="lc-label lc-quiet" style="grid-column:${i + 1} / span 5">Week of ${w}</span>`).join('')}</div><span></span></div>
      <div class="lc-io__row lc-io__head"><span class="lc-label lc-quiet">Person</span><span class="lc-label lc-quiet">In or out</span><div class="lc-io__days">${S.DAY_LETTERS.map((d, i) => `<span class="lc-io__letter" ${i === S.TODAY ? 'data-today' : ''} title="${S.dayName(i)}">${S.HOLIDAYS[i] ? '' : d}</span>`).join('')}</div><span></span></div>`;
    const row = (id) => {
      const p = P[id]; const keys = S.TEAM.includes(id) && id !== 'anna' ? S.tasks.filter(t => picks[t.key] === id).map(t => t.key) : [];
      const load = S.loadOf(id, keys); const outNow = S.isAway(p);
      let cells = '';
      for (let i = 0; i < S.DAYS.length; i++) {
        const hol = S.HOLIDAYS[i]; const d = i < 10 ? dayParts(load, i) : { ownH: 0, inH: 0 };
        cells += `<span class="lc-io__cell" style="grid-column:${i + 1}" ${hol ? `data-holiday title="${hol}"` : ''} ${i === S.TODAY ? 'data-today' : ''}>${hol || S.outOn(id, i) ? '' : `<i style="height:${Math.min(100, d.ownH + d.inH)}%"></i>`}</span>`;
      }
      const spans = S.spans(id).map(s => {
        const covers = id === 'anna' ? [...new Set(Object.values(cover).filter(x => x !== 'hold'))] : [];
        return `<button type="button" class="lc-io__span" style="grid-column:${s.from + 1} / ${s.to + 2}" ${s.from > S.TODAY ? 'data-planned' : ''} aria-label="${esc(p.name)} out ${span(s.from, s.to)}, ${s.why.toLowerCase()}"><span class="lc-io__spantext"><span class="lc-io__spanword">${s.why}</span><span class="lc-io__back">back ${s.back}</span></span>${covers.length ? `<span class="lc-io__covers">${covers.map(c => avatar(P[c], '24')).join('')}<span class="lc-small">${covers.length} people cover ${Object.values(cover).filter(x => x !== 'hold').length} topics</span></span>` : ''}</button>`;
      }).join('');
      const gapMarks = id === 'anna' ? gaps.map(g => `<span class="lc-io__gap" style="grid-column:${g.from + 1} / ${g.to + 2}" title="${esc(g.topic.label)} has no cover ${span(g.from, g.to)}">${esc(g.topic.label.split(' ').pop().replace(/^./, c => c.toUpperCase()))}</span>`).join('') : '';
      const later = !outNow && p.later ? `<span class="lc-small lc-quiet">Out ${span(p.later.from, p.later.to).replace(/ (Dec|Jan)$/, ' $1')}</span>` : '';
      return `<div class="lc-io__row" data-person="${id}">
        <span class="lc-person">${avatar(p, '', outNow)}<span class="lc-person__text"><span class="lc-person__name">${esc(p.name)}</span><span class="lc-person__role">${esc(p.role)}</span></span></span>
        <span class="lc-io__mag"><button type="button" class="lc-inout lc-inout--btn" data-state="${outNow ? 'out' : 'in'}" aria-label="${outNow ? `${p.short} is out. Change` : `Mark ${p.short} out`}"><span class="lc-inout__slot" aria-hidden="true"><span class="lc-inout__mag"></span></span><span class="lc-inout__word">${outNow ? 'Out' : 'In'}</span></button>${later}</span>
        <div class="lc-io__days">${cells}${spans}${gapMarks}</div>
        <span>${outNow ? `<button type="button" class="lc-btn lc-btn--compact lc-btn--quiet">Cover map</button>` : ''}</span></div>`;
    };
    const gapList = gaps.length ? `<div class="lc-gaps" role="region" aria-label="Gaps in cover">
      <div class="lc-gaps__head">${I('week')}<b>${gaps.length === 1 ? 'One topic has' : gaps.length + ' topics have'} no cover on some days</b><span class="lc-small lc-quiet">Fix these before the day comes, or Locum holds those items for Anna</span></div>
      ${gaps.map(g => `<div class="lc-gaps__line"><span><b>${esc(g.topic.label)}</b> while Anna is out: ${esc(P[g.id].name)}, who covers it, is out too ${span(g.from, g.to)}.</span><button type="button" class="lc-btn lc-btn--compact">Choose another cover</button></div>`).join('')}</div>` : '';
    return `<div class="lc-screen"><div class="lc-screenhead"><div><h1 class="lc-title">Payments team</h1><p class="lc-small lc-quiet" style="margin:4px 0 0">Who is in and out over the next four weeks, and how full each day is with work due. Slide someone’s magnet to mark them out. Wine marks days when a topic of someone who is out has no cover.</p></div><div class="lc-askslot">${askField()}</div></div>
      ${gapList}<div class="lc-io" role="table" aria-label="In and out board">${head}${S.BOARD.map(row).join('')}</div></div>`;
  }

  /* Mark out: dates, the cover map, the policy, the approvals deputy, then before you go */
  function markOut() {
    const a = P.anna; const tr = S.trackRecord; const gaps = S.gaps(cover);
    const line = (t) => {
      const id = cover[t.id]; const g = gaps.find(x => x.topic.id === t.id);
      const trig = id === 'hold' ? `<button type="button" class="lc-picker__trigger" data-keep aria-haspopup="listbox" aria-expanded="false"><span class="lc-option__keep" aria-hidden="true">${I('held')}</span><span class="lc-picker__who"><span class="lc-picker__for">Hold for</span><span class="lc-picker__name">Anna, it waits for her</span></span><span class="lc-picker__chev">${I('chevron')}</span></button>`
        : `<button type="button" class="lc-picker__trigger" aria-haspopup="listbox" aria-expanded="false">${avatar(P[id], '40')}<span class="lc-picker__who"><span class="lc-picker__for">${t.kind === 'approvals' ? 'Deputy' : 'Covered by'}</span><span class="lc-picker__name">${esc(P[id].name)}</span><span class="lc-weekline__say" ${g ? 'data-over' : ''}>${g ? `Out ${span(g.from, g.to)}` : 'In all the time Anna is out'}</span></span><span class="lc-picker__chev">${I('chevron')}</span></button>`;
      return `<div class="lc-cover__row" ${g ? 'data-gap' : ''}>
        <div class="lc-cover__topic"><span class="lc-cover__sign">${I(topicSign[t.kind])}</span><div><div class="lc-strong">${esc(t.label)}</div><div class="lc-small lc-quiet">${esc(t.where)}, ${t.kind === 'approvals' ? `${t.volume} approvals in 90 days` : `${t.volume} of her items in 90 days`}</div></div></div>
        <div class="lc-cover__why"><span class="lc-facts">${S.coverFacts(t, id).map(fact).join('')}</span></div>
        <div class="lc-picker">${trig}</div></div>`;
    };
    return `<section class="lc-dialog lc-markout" role="dialog" aria-labelledby="mo-title">
      <header class="lc-dialog__head">${avatar(a, '40')}<div><h2 class="lc-title" id="mo-title">Mark Anna out</h2><div class="lc-dialog__sub"><span>Everything that arrives for her goes to the colleague who knows that topic, with a reply in the thread</span></div></div>
        <span class="lc-inout lc-inout--lg" data-state="out"><span class="lc-inout__slot" aria-hidden="true"><span class="lc-inout__mag"></span></span><span class="lc-inout__word">Out</span></span></header>
      <div class="lc-markout__body">
        <div class="lc-markout__when">
          <div class="lc-field"><label class="lc-field__label" for="mo-from">Out from</label><div class="lc-field__box">${I('due')}<input id="mo-from" value="Mon 14 Dec 2026"></div></div>
          <div class="lc-field"><label class="lc-field__label" for="mo-back">Back on</label><div class="lc-field__box">${I('due')}<input id="mo-back" value="Wed 6 Jan 2027"></div></div>
          <div class="lc-field"><span class="lc-field__label">Why</span><div class="lc-seg" role="radiogroup" aria-label="Why">${['Vacation', 'Sick', 'Conference', 'Other'].map((w, i) => `<button type="button" role="radio" class="lc-seg__opt" aria-checked="${i === 0}">${w}</button>`).join('')}</div></div>
        </div>
        <div class="lc-cover">
          <div class="lc-cover__head"><span class="lc-heading">Who covers what</span><span class="lc-small lc-quiet">Topics come from what reached Anna in the last 90 days. On this site the cover Locum picks was the person who finished the work in <b>${tr.hits} of ${tr.cases}</b> past reassignments.</span></div>
          ${S.topics.map(line).join('')}
        </div>
        <div class="lc-policy" role="radiogroup" aria-label="What Locum does with each catch">
          <span class="lc-heading">What Locum does when something arrives</span>
          <button type="button" role="radio" aria-checked="true" class="lc-policy__opt"><span class="lc-policy__mark"></span><span><b>Reply and pass it on</b><span class="lc-small lc-quiet">Assignments move to the cover. Mentions add the cover as a watcher, Anna stays on them.</span></span></button>
          <button type="button" role="radio" aria-checked="false" class="lc-policy__opt"><span class="lc-policy__mark"></span><span><b>Reply only</b><span class="lc-small lc-quiet">Nothing changes hands. The thread says who covers, and the item waits on Anna’s pad.</span></span></button>
          <label class="lc-tick"><input type="checkbox" checked> Tell the sender again when Anna is back</label>
        </div>
        <div class="lc-before">${I('arrived', 'lc-icon--20')}<div><b>Before you go</b><p class="lc-small lc-quiet" style="margin:2px 0 0">Anna has ${S.tasks.length} open issues. Hand them off now, or leave them with her and let Locum catch whatever moves on them.</p></div><button type="button" class="lc-btn">Hand off her open issues</button></div>
      </div>
      <footer class="lc-dialog__foot"><div class="lc-dialog__actions"><span class="lc-dialog__consequence" ${gaps.length ? 'data-over' : ''}>From Mon 14 Dec, new work for Anna goes to ${new Set(Object.values(cover).filter(x => x !== 'hold')).size} people. ${gaps.length ? `${gaps.length} topics have no cover on some days.` : ''}</span>
        <span style="display:flex;gap:var(--s-2)"><button type="button" class="lc-btn lc-btn--quiet">Cancel</button><button type="button" class="lc-btn lc-btn--primary">Mark Anna out, back 6 Jan</button></span></div></footer></section>`;
  }

  /* the live switchboard */
  const board = { shown: [...S.catches].reverse(), undone: new Set() };
  function holes() {
    const by = {}; board.shown.forEach(c => { const id = cover[c.topic]; (by[id] = by[id] || []).push(c); });
    return Object.entries(by).map(([id, cs]) => `<div class="lc-hole"><div class="lc-hole__who">${avatar(id === 'hold' ? P.anna : P[id], '24')}<span class="lc-small"><b>${id === 'hold' ? 'Held for Anna' : esc(P[id].name)}</b><br><span class="lc-quiet">${cs.length === 1 ? '1 catch' : cs.length + ' catches'} today</span></span></div>
      <div class="lc-hole__slot">${cs.map((c, i) => `<span class="lc-hole__slip" style="--i:${i}">${esc(c.item.key.startsWith('Q1') ? 'Roadmap page' : c.item.key)}</span>`).join('')}</div></div>`).join('');
  }
  function switchboard({ empty = false } = {}) {
    const desks = S.BOARD.filter(id => S.isAway(P[id]));
    const status = `<div class="lc-switch__desks">${desks.map(id => `<span class="lc-inout" data-state="out"><span class="lc-inout__slot" aria-hidden="true"><span class="lc-inout__mag"></span></span><span><span class="lc-inout__word">${esc(P[id].short)}</span> <span class="lc-quiet">back ${back(P[id])}</span></span></span>`).join('')}</div>`;
    const feed = empty ? `<div class="lc-switch__empty">${slip({ kind: 'Nothing caught yet', fields: [['Try it', `Mention <b>@Anna Lindqvist</b> in any PAY issue, or assign one to her. The catch lands here within seconds, and the reply appears in that issue.`]] })}</div>`
      : board.shown.map(c => catchSlip(c, { compact: true, state: board.undone.has(c.id) ? 'undone' : '' })).join('');
    return `<div class="lc-screen"><div class="lc-screenhead"><div><h1 class="lc-title">Switchboard</h1><p class="lc-small lc-quiet" style="margin:4px 0 0">Everything that arrives for someone who is out, as it arrives. Each catch can be undone.</p></div>${status}</div>
      <div class="lc-switch" ${empty ? 'data-empty' : ''}><div class="lc-switch__feed" ${empty ? '' : 'id="sw-feed"'} aria-live="polite">${feed}</div>${empty ? '' : `<aside class="lc-switch__holes"><span class="lc-heading">Where today’s catches went</span><div id="sw-holes">${holes()}</div></aside>`}</div></div>`;
  }
  document.addEventListener('click', (e) => {
    const u = e.target.closest('[data-undo-catch]'); if (u) { board.undone.add(u.dataset.undoCatch); const el = u.closest('.lc-catch'); const c = board.shown.find(x => x.id === u.dataset.undoCatch); el.outerHTML = catchSlip(c, { state: 'undone', compact: el.hasAttribute('data-compact') }); return; }
    if (e.target.closest('#sw-simulate')) {
      if (board.shown.some(c => c.id === S.incoming.id)) return;
      board.shown.unshift(S.incoming);
      const feed = document.getElementById('sw-feed'); const holder = document.createElement('div'); holder.innerHTML = catchSlip(S.incoming, { arriving: true, compact: true });
      feed.prepend(holder.firstElementChild); document.getElementById('sw-holes').innerHTML = holes();
      const th = document.getElementById('s-thread-live'); if (th) th.innerHTML = threadReply(S.incoming);
    }
  });

  /* ---------- static galleries ---------- */
  function buttonsGallery() {
    const st = [['Rest', ''], ['Hover', 'is-hover'], ['Focus', 'is-focus'], ['Pressed', 'is-active'], ['Disabled', 'disabled'], ['Pending', 'busy']];
    const one = (cls, label, s) => s === 'disabled' ? `<button class="lc-btn ${cls}" disabled>${label}</button>` : s === 'busy' ? `<button class="lc-btn ${cls}" aria-busy="true">${label === 'Hand off 8 issues' ? 'Handing off 8…' : label}</button>` : `<button class="lc-btn ${cls} ${s}">${label}</button>`;
    const kinds = [['lc-btn--primary', 'Hand off 8 issues'], ['', 'Export CSV'], ['lc-btn--quiet', 'Cancel'], ['lc-btn--retry lc-btn--compact', 'Retry']];
    return `<div class="kit-grid kit-grid--states"><span></span>${st.map(([l]) => `<span class="lc-label lc-quiet">${l}</span>`).join('')}
      ${kinds.map(([c, l]) => `<span class="lc-small lc-quiet">${c ? c.split(' ')[0].replace('lc-btn--', '') : 'secondary'}</span>${st.map(([, s]) => `<span>${one(c, l, s)}</span>`).join('')}`).join('')}</div>`;
  }

  function render() {
    const put = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
    put('k-buttons', buttonsGallery());
    put('k-links', `<span class="kit-row"><button class="lc-link" type="button">Refunds: how retries work</button><button class="lc-link is-hover" type="button">Hovered link</button><button class="lc-link lc-link--quiet" type="button">Quiet link</button></span>`);
    put('k-ticks', `<span class="kit-row"><label class="lc-tick"><input type="checkbox"> Not included</label><label class="lc-tick"><input type="checkbox" checked> Included</label><label class="lc-tick"><input type="checkbox" checked disabled> Locked while handing off</label></span>
      <span class="kit-row" style="margin-top:var(--s-3)"><span class="lc-box">Done</span><span class="lc-box" data-on data-tone="checked">Handed off and checked</span><span class="lc-box" data-on>In progress</span><span class="lc-box" data-on data-tone="needs">Needs you</span></span>`);
    put('k-ask', ['rest', 'focus', 'filled', 'pending', 'error'].map(s => `<div><div class="lc-label lc-quiet kit-statelabel">${s[0].toUpperCase() + s.slice(1)}</div>${askField(s)}</div>`).join(''));
    put('k-people', `<span class="kit-row">${person(P.ben)}${person(P.chloe, '40')}<span class="lc-person">${avatar(P.lena, '', true)}<span class="lc-person__text"><span class="lc-person__name">Lena Fischer</span><span class="lc-person__role">Sick leave, back Mon 21 Dec</span></span></span></span>
      <span class="kit-row" style="margin-top:var(--s-4)">${inout(P.ben)}${inout(P.anna)}${inout(P.lena)}</span>`);
    put('k-facts', `<div class="lc-facts">${dueFact(task('PAY-131'))}${dueFact(task('PAY-151'))}${S.facts(task('PAY-142'), 'ben').map(fact).join('')}${S.facts(task('PAY-88'), 'keep').map(fact).join('')}<button type="button" class="lc-fact is-hover" data-kind="similar">${I('similar')}<span>Hovered: opens the 5 issues</span></button></div>`);
    const L = (own, inc) => ({ own: own.concat(new Array(10 - own.length).fill(0)), incoming: inc.concat(new Array(10 - inc.length).fill(0)) });
    const weeks = [['Room every day', L([0.5, 1, 0, 0.5, 1], [0, 0, 0, 0, 0])], ['Busy midweek', L([0.5, 1, 1.5, 1, 0.5], [0, 0, 0, 0, 0])], ['With incoming work', L([0.5, 1, 1, 0.5, 0], [0, 0.5, 0.5, 1, 0])], ['Over a full day', L([1, 1.5, 1, 1, 0.5], [0.5, 1.5, 0.5, 0, 0])]];
    put('k-weeks', `<div class="kit-weeks">${weeks.map(([l, w]) => `<div><div class="lc-label lc-quiet kit-statelabel">${l}</div>${weekline(w)}</div>`).join('')}</div>
      <div style="margin-top:var(--s-5);max-width:560px">${dayLabels()}${week(weeks[3][1], { full: true, offDays: [8, 9] })}</div>`);
    const t = task('PAY-142');
    put('k-picker', `<div class="kit-pickers"><div><div class="lc-label lc-quiet kit-statelabel">Locum’s pick</div><div class="lc-picker">${trigger(t, 'ben')}</div></div>
      <div><div class="lc-label lc-quiet kit-statelabel">Hover</div><div class="lc-picker">${trigger(t, 'marco').replace('lc-picker__trigger', 'lc-picker__trigger is-hover')}</div></div>
      <div><div class="lc-label lc-quiet kit-statelabel">Nobody, keep with Anna</div><div class="lc-picker">${trigger(task('PAY-88'), 'keep')}</div></div>
      <div><div class="lc-label lc-quiet kit-statelabel">Open</div><div class="lc-picker">${trigger(t, 'ben').replace('aria-expanded="false"', 'aria-expanded="true"')}</div>${menu(t, 'ben', { stat: true })}</div></div>`);
    const states = [['Proposed by Locum', 'PAY-142', 'proposed'], ['Changed by you', 'PAY-151', 'changed', 'ben'], ['Locum suggests keeping it with Anna', 'PAY-88', 'keep'], ['Left out of this handoff', 'PAY-174', 'off'], ['Handing off', 'PAY-170', 'passing'], ['Handed off and checked', 'PAY-131', 'passed'], ['Didn’t reach Jira, retry', 'PAY-117', 'dropped']];
    const savedPicks = { ...plan.picks };
    put('k-rows', `<div class="lc-dialog kit-rowsframe"><div class="lc-rows">${states.map(([label, key, st, pid]) => `<div class="kit-rowlabel lc-label lc-quiet">${label}</div>${row(task(key), { state: st, pid })}`).join('')}</div></div>`);
    Object.assign(plan.picks, savedPicks);
    put('k-slips', `<div class="kit-slips"><div><div class="lc-label lc-quiet kit-statelabel">Before: the handoff note in the issue</div>${handoffNote()}</div>
      <div style="display:grid;gap:var(--s-5);align-content:start"><div><div class="lc-label lc-quiet kit-statelabel">During: caught and passed to the cover</div>${catchSlip(S.catches[0])}</div><div><div class="lc-label lc-quiet kit-statelabel">During: undone from the switchboard</div>${catchSlip(S.catches[3], { state: 'undone' })}</div></div>
      <div style="display:grid;gap:var(--s-5);align-content:start"><div><div class="lc-label lc-quiet kit-statelabel">After: the return briefing, needs you</div>${briefSlip(S.briefing[1])}</div><div><div class="lc-label lc-quiet kit-statelabel">After: done while away</div>${briefSlip(S.briefing[0])}</div></div></div>`);
    put('s-home', ioBoard());
    put('s-markout', markOut());
    put('s-switch', switchboard());
    put('s-switch-empty', switchboard({ empty: true }));
    put('s-threads', `<div class="lc-threads">${[S.catches[0], S.catches[3], S.catches[2], S.catches[1]].map(c => `<div><div class="lc-label lc-quiet kit-statelabel">${{ assigned: 'Assignment, moved to the cover', watcher: 'Mention, cover added as watcher', approver: 'Approval, deputy made approver', held: 'Mention held for Anna (Confluence)' }[c.did]}</div>${threadReply(c, { where: c.where === 'confluence' ? 'Confluence' : 'Jira' })}</div>`).join('')}</div>`);
    put('s-handoff', dialog());
    put('s-result', resultScreen());
    put('s-panel', `<div class="kit-issue"><div class="kit-issue__jira"><span class="lc-small lc-quiet">Payments / PAY-142</span><h2 class="lc-heading" style="font-size:20px">Refund webhook retries stop after the third attempt</h2><p class="lc-small lc-quiet">${esc(t.desc)}</p></div><div class="kit-issue__panel"><div class="kit-issue__ph"><img src="../brand/locum-mark.svg" alt="" width="14" height="19"><span class="lc-strong lc-small">Anna is out until Wed 6 Jan. Ben covers this.</span></div>${caughtNote()}</div><div id="s-thread-live">${threadReply(S.catches[3])}</div></div>`);
    put('s-panel-handed', `<div class="kit-issue"><div class="kit-issue__panel" style="border:0;padding:0"><div class="kit-issue__ph"><img src="../brand/locum-mark.svg" alt="" width="14" height="19"><span class="lc-strong lc-small">Anna is out until 6 Jan. Ben has this now.</span></div>${handoffNote()}</div></div>`);
    put('s-brief', briefingScreen());
    put('s-empty', startArea('rest'));
    put('s-empty-pending', startArea('pending'));
  }

  render();
  document.getElementById('theme')?.addEventListener('click', (e) => {
    const root = document.documentElement; const dark = root.getAttribute('data-theme') !== 'dark';
    root.setAttribute('data-theme', dark ? 'dark' : 'light'); e.currentTarget.setAttribute('aria-pressed', String(dark)); e.currentTarget.textContent = dark ? 'Light theme' : 'Dark theme';
  });
  window.LocumKit = { plan, choose, go };
})();
