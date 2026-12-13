/* Locum icon family: 16px grid, 1.5px stroke, round caps and joins, no fills.
   Each icon is the path data only; lcIcon(name) returns inline SVG markup.
   In React: <svg className="lc-icon" viewBox="0 0 16 16" aria-hidden="true"><path d={LC_ICONS[name]} /></svg> */
(function (global) {
  const LC_ICONS = {
    due: 'M2.5 4.25h11v9.25h-11z M2.5 7h11 M5.5 2.5v3 M10.5 2.5v3',
    similar: 'M5 2.5h8v9.5H5z M3 5v8.5h8',
    page: 'M4 1.75h5.25l3 3v9.5H4z M9.25 1.75v3h3',
    together: 'M6 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z M2.5 13.25c0-2 1.55-3.5 3.5-3.5s3.5 1.5 3.5 3.5 M11 4.5a1.75 1.75 0 1 1 0 3.5 M11.25 9.75c1.35.25 2.25 1.5 2.25 3',
    week: 'M3 13.5v-4 M6.33 13.5v-7 M9.66 13.5v-5 M13 13.5v-9',
    only: 'M8 3a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z M3.5 14c0-2.6 2-4.5 4.5-4.5s4.5 1.9 4.5 4.5',
    ramp: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2z M8 4.75V8l2.25 1.5',
    chevron: 'M4 6l4 4 4-4',
    check: 'M3 8.5l3 3 7-7',
    close: 'M4 4l8 8M12 4l-8 8',
    retry: 'M13 8a5 5 0 1 1-1.46-3.54 M13 2.5V5h-2.5',
    ask: 'M2.5 3.25h11v7.5H8l-3 2.5v-2.5H2.5z',
    external: 'M9 2.5h4.5V7 M13.5 2.5l-6 6 M11.5 9.5v4h-9v-9h4',
    arrived: 'M2.5 9.5h3l1 2h3l1-2h3 M2.5 9.5L4 3.5h8l1.5 6v4h-11z',
    mention: 'M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z M10.5 8v1.25a1.75 1.75 0 0 0 3.5 0V8a6 6 0 1 0-2.4 4.8',
    approve: 'M2.5 13.5h11 M4 11l6.5-6.5 1.5 1.5-6.5 6.5H4z',
    routed: 'M2.5 8h9 M8.5 5l3 3-3 3',
    held: 'M4 7V5a4 4 0 0 1 8 0v2 M3 7h10v6.5H3z',
    search: 'M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z M10.25 10.25l3.25 3.25',
    plus: 'M8 3v10M3 8h10',
    out: 'M3 13.5V2.5h7v11 M10 13.5h3 M7.5 8.25h.01',
    back: 'M13.5 8h-9 M7.5 5l-3 3 3 3',
    component: 'M8 2l5.5 3v6L8 14l-5.5-3V5z M2.5 5L8 8l5.5-3 M8 8v6',
    tag: 'M2.5 2.5h5.25l5.75 5.75-5.25 5.25-5.75-5.75z M5.5 5.5h.01',
    remove:'M3 4.5h10 M6.5 4.5V2.75h3V4.5 M4.5 4.5l.75 9h5.5l.75-9'
  };
  function lcIcon(name, extra = '') {
    return `<svg class="lc-icon ${extra}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${LC_ICONS[name]}"/></svg>`;
  }
  global.LC_ICONS = LC_ICONS;
  global.lcIcon = lcIcon;
})(typeof window !== 'undefined' ? window : globalThis);
