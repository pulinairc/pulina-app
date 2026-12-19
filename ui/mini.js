// The mini window: draws what the main window sends and asks it to act. It holds no chat state itself.
import { BRAND } from './brand.js';
import { startLang, t } from './i18n.js';

const { emitTo, listen } = window.__TAURI__.event;
const { invoke } = window.__TAURI__.core;

// Nicks line up in one right-aligned column, as in irssi, as wide as the longest shown up to this.
const NICK_MAX_PX = 96;

const ICONS = {
  pin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5M9 10.8V4h6v6.8l3 3.2H6z"/></svg>',
  close:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  eye: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
  check:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  back: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
};

startLang(BRAND.lang ?? 'en');
const root = document.getElementById('mini');
let st = null;
let hlAt = 0;
let hlSkipped = -1;

const act = (a) => emitTo('main', 'mini-action', a).catch(() => {});

function h(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) {
    node.className = cls;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function button(cls, label, onClick, html) {
  const b = h('button', cls);
  b.type = 'button';
  if (html) {
    b.innerHTML = html;
    b.setAttribute('aria-label', label);
  } else {
    b.textContent = label;
  }
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

function avatar(c) {
  if (c.photo) {
    const img = h('img', 'av');
    img.src = c.photo;
    img.alt = '';
    return img;
  }
  if (c.animal) {
    const av = h('span', 'av animal', c.animal);
    av.style.background = `linear-gradient(color-mix(in srgb, ${c.color} 45%, white), ${c.color})`;
    return av;
  }
  const av = h('span', 'av', c.private ? c.name.slice(0, 1).toUpperCase() : '#');
  if (c.color) {
    av.style.background = c.color;
    av.style.color = 'var(--bg)';
  }
  return av;
}

function count(c) {
  return c.count ? h('span', `cnt${c.mention ? ' me' : ''}`, String(c.count)) : h('span');
}

function line(key, l, cls = '') {
  const row = h('div', `l${l.me ? ' me' : ''}${cls ? ` ${cls}` : ''}`);
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  const time = h('span', 't');
  time.append(h('span', '', l.at));
  const nick = h('span', 'n');
  nick.append(h('span', '', l.action ? `* ${l.nick}` : l.nick));
  nick.style.color = l.color;
  row.append(time, nick, h('span', 'x', l.text));
  if (l.me) {
    row.append(button('done', t('Mark done'), () => act({ do: 'done', id: l.id }), ICONS.check));
  }
  const open = (e) => {
    e.stopPropagation();
    act({ do: 'open', key, id: l.id });
  };
  row.addEventListener('click', open);
  row.addEventListener('keydown', (e) => e.key === 'Enter' && open(e));
  return row;
}

/** Time and nick columns as wide as their widest entry, so the gap between them stays small. */
function alignColumns() {
  const widest = (sel) => Math.max(0, ...[...root.querySelectorAll(sel)].map((n) => Math.ceil(n.getBoundingClientRect().width)));
  const nickW = Math.min(NICK_MAX_PX, widest('.l .n > span'));
  root.style.setProperty('--time-w', `${widest('.l .t > span')}px`);
  root.style.setProperty('--nick-w', `${nickW}px`);
  for (const n of root.querySelectorAll('.l .n')) {
    n.classList.toggle('cut', n.firstChild.getBoundingClientRect().width > nickW);
  }
}

function head(title, extra, lead) {
  const bar = h('div', 'head');
  bar.dataset.tauriDragRegion = '';
  if (lead) {
    bar.append(lead);
  }
  bar.append(title, ...extra, h('span', 'grow'));
  const pin = button('ib', t('Keep on top'), () => act({ do: 'pin' }), ICONS.pin);
  pin.setAttribute('aria-pressed', String(st.onTop));
  bar.append(
    pin,
    button('ib', t('Close'), () => invoke('mini_toggle'), ICONS.close),
  );
  return bar;
}

function summary() {
  const s = st.summary;
  if (!s || (!s.text && !s.busy && !s.error)) {
    return null;
  }
  const box = button('sum', '', () => act({ do: 'summary' }));
  box.title = t('Write again');
  const text = s.busy ? t('Writing…') : s.error || s.text;
  box.replaceChildren(h('span', 'sum-label', s.label), h('span', `sum-text${s.busy || s.error ? ' dim' : ''}`, text));
  return box;
}

function channelHead(c, onClick) {
  const row = h('div', 'ch');
  const open = button('ch-open', c.name, onClick);
  open.replaceChildren(avatar(c), h('span', 'name', c.name));
  row.append(
    open,
    h('span', 'grow'),
    count(c),
    button('ib', t('Hide'), () => act({ do: 'hide', key: c.key }), ICONS.eye),
    button('ib', c.folded ? t('Expand') : t('Collapse'), () => act({ do: 'fold', key: c.key }), c.folded ? ICONS.plus : ICONS.minus),
  );
  return row;
}

/** Hidden channels stay one click away: each chip shows its channel again. */
function hiddenRow() {
  if (!st.hidden.length) {
    return null;
  }
  const row = h('div', 'hidden-row');
  const label = h('span', 'hidden-label');
  label.innerHTML = ICONS.eyeOff;
  label.setAttribute('aria-label', t('Hidden'));
  row.append(label);
  for (const c of st.hidden) {
    const chip = button(`chip${c.mention && c.count ? ' me' : ''}`, t('Show {name}', { name: c.name }), () =>
      act({ do: 'hide', key: c.key }),
    );
    chip.textContent = c.count ? `${c.name} ${c.count}` : c.name;
    row.append(chip);
  }
  return row;
}

function drawList() {
  const forYou = st.highlights.length;
  const extra = forYou ? [h('span', 'for-you', t('{n} for you', { n: forYou }))] : [];
  const body = h('div', 'body');
  for (const c of st.channels) {
    body.append(
      channelHead(c, () => act({ do: 'view', key: c.key })),
      ...(c.folded ? [] : c.lines.map((l) => line(c.key, l))),
    );
  }
  const hidden = hiddenRow();
  if (hidden) {
    body.append(hidden);
  }
  const title = st.total ? t('{n} unread', { n: st.total }) : st.last ? t('All read · last {time}', { time: st.last }) : t('All read');
  root.replaceChildren(...[head(h('span', 'title', title), extra), summary(), body].filter(Boolean));
}

function drawOpen() {
  const o = st.open;
  const title = h('span', 'name', o.name);
  const back = button('ib', t('Back'), () => act({ do: 'view', key: null }), ICONS.back);
  const body = h('div', 'body');
  let marked = false;
  for (const l of o.lines) {
    if (l.fresh && !marked) {
      marked = true;
      body.append(h('div', 'new', t('New')));
    }
    body.append(line(o.key, l));
  }
  if (o.others.length) {
    const chips = h('div', 'chips');
    for (const c of o.others) {
      chips.append(button(`chip${c.mention ? ' me' : ''}`, `${c.name} ${c.count}`, () => act({ do: 'view', key: c.key })));
    }
    body.append(chips);
  }
  root.replaceChildren(...[head(title, [], back), summary(), body].filter(Boolean));
  root.firstChild.insertBefore(avatar(o), title);
}

function drawHighlight() {
  const all = st.highlights;
  hlAt = Math.min(hlAt, all.length - 1);
  const x = all[hlAt];
  const card = h('div', 'hl');
  const top = h('div', 'ch');
  top.dataset.tauriDragRegion = '';
  top.append(avatar(x), h('span', 'name', x.name), h('span', 'grow'), h('span', 'pos', `${hlAt + 1} / ${all.length}`));
  const acts = h('div', 'acts');
  acts.append(
    button('btn go', t('Open'), () => act({ do: 'open', key: x.key, id: x.line.id })),
    button('btn', t('Mark read'), () => act({ do: 'read', key: x.key })),
    h('span', 'grow'),
    button('btn', t('Next'), next, '›'),
  );
  card.append(top, ...x.before.map((l) => line(x.key, l, 'ctx')), line(x.key, x.line, 'main'), acts);
  root.replaceChildren(card);
}

/** Past the last highlight the list shows, until another highlight arrives. */
function next() {
  hlAt += 1;
  if (hlAt >= st.highlights.length) {
    hlSkipped = st.highlights.length;
    hlAt = 0;
  }
  draw();
}

function drawPill() {
  const pill = h('div', 'pill', st.last ? t('All read · last {time}', { time: st.last }) : t('All read'));
  pill.dataset.tauriDragRegion = '';
  root.replaceChildren(pill);
}

function draw() {
  if (!st) {
    return;
  }
  document.documentElement.classList.toggle('black', st.black);
  if (st.highlights.length !== hlSkipped) {
    hlSkipped = -1;
  }
  // The window keeps one size, since tiling compositors ignore resizes; the layout fills it.
  if (st.open) {
    drawOpen();
  } else if (st.highlights.length && hlSkipped < 0) {
    drawHighlight();
  } else if (st.channels.length || st.hidden.length) {
    drawList();
  } else {
    drawPill();
  }
  alignColumns();
}

// A click on empty space brings the main window forward.
document.addEventListener('click', () => act({ do: 'main' }));

listen('mini-state', (e) => {
  st = e.payload;
  draw();
}).then(() => act({ do: 'ready' }));
