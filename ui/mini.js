// The mini window: draws what the main window sends and asks it to act. It holds no chat state itself.
import { BRAND } from './brand.js';
import { startLang, t } from './i18n.js';

const { emitTo, listen } = window.__TAURI__.event;
const { invoke } = window.__TAURI__.core;

// The window grows with its content up to this, then the list scrolls.
const MAX_HEIGHT = 560;
const NEAR_END_PX = 4;
const RESIZE_SETTLE_MS = 120;

// Nicks line up in one right-aligned column, as in irssi, as wide as the longest shown up to this.
const NICK_MAX_PX = 96;

const ICONS = {
  pin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5M9 10.8V4h6v6.8l3 3.2H6z"/></svg>',
  close:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  eye: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
  checks:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12.5l4.5 4.5L15 8.5M10.5 15.5l1.5 1.5L22 7"/></svg>',
  check:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  refresh:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  back: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
};

startLang(BRAND.lang ?? 'en');
const root = document.getElementById('mini');
// macOS windows cannot be see-through without private APIs; there the card fills the window.
document.documentElement.classList.toggle('clear', !/Macintosh/.test(navigator.userAgent));
let st = null;
let hlAt = 0;
let hlSkipped = -1;
// Lines per channel beyond the setting, while the window has room for more talk.
let extraLines = 0;
let fitted = '';
let fittedShape = '';
// The list stays at its newest lines until scrolled up.
let stuck = true;
let scrolledTo = 0;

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

/** The message, with the words that name you marked as in the app. */
function text(l) {
  const x = h('span', 'x');
  if (!l.words) {
    x.textContent = l.text;
    return x;
  }
  for (const [word, value] of l.words) {
    x.append(word ? h('span', 'mention', value) : value);
  }
  return x;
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
  row.append(time, nick, text(l));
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

// A closed summary stays closed until a new one is written.
let closedSummary = null;

function summary() {
  const s = st.summary;
  if (!s || (!s.text && !s.busy && !s.error) || (!s.busy && s.text && s.text === closedSummary)) {
    return null;
  }
  const box = h('div', 'sum');
  const top = h('div', 'sum-top');
  const again = button('ib', t('Write again'), () => act({ do: 'summary' }), ICONS.refresh);
  again.disabled = s.busy;
  const close = button(
    'ib',
    t('Close'),
    () => {
      closedSummary = s.text;
      draw();
    },
    ICONS.close,
  );
  top.append(h('span', 'sum-label', s.label), h('span', 'grow'), again, close);
  const text = s.busy ? t('Writing…') : s.error || s.text;
  box.append(top, h('div', `sum-text fades${s.busy || s.error ? ' dim' : ''}`, text));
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

/** The last row: chips on the left, the mark read tick at the right while something is unread. */
function foot(unread, key, chips) {
  if (!unread && !chips) {
    return null;
  }
  const bar = h('div', 'foot');
  bar.dataset.tauriDragRegion = '';
  bar.append(chips || h('span', 'grow'));
  if (unread) {
    bar.append(button('ib', t('Mark read'), () => act({ do: 'read', key }), ICONS.checks));
  }
  return bar;
}

/** Hidden channels stay one click away: each chip shows its channel again. */
function hiddenRow() {
  if (!st.hidden.length) {
    return null;
  }
  const row = h('div', 'hidden-row');
  for (const c of st.hidden) {
    const chip = button('chip', t('Show {name}', { name: c.name }), () => act({ do: 'hide', key: c.key }));
    chip.textContent = c.name;
    if (c.highlights) {
      chip.append(h('span', 'cnt me', String(c.highlights)));
    }
    row.append(chip);
  }
  return row;
}

function drawList() {
  const forYou = st.highlights.length;
  const extra = forYou ? [h('span', 'for-you', t('{n} for you', { n: forYou }))] : [];
  const body = h('div', 'body fades');
  for (const c of st.channels) {
    body.append(
      channelHead(c, () => act({ do: 'view', key: c.key })),
      ...(c.folded ? [] : c.lines.slice(-(st.perChannel + extraLines)).map((l) => line(c.key, l))),
    );
  }
  const title = st.total ? t('{n} unread', { n: st.total }) : st.last ? t('All read · last {time}', { time: st.last }) : t('All read');
  root.replaceChildren(...[head(h('span', 'title', title), extra), summary(), body, foot(st.total, null, hiddenRow())].filter(Boolean));
  alignColumns();
}

function drawOpen() {
  const o = st.open;
  const title = h('span', 'name', o.name);
  const back = button('ib', t('Back'), () => act({ do: 'view', key: null }), ICONS.back);
  const body = h('div', 'body fades');
  let marked = false;
  for (const l of o.lines) {
    if (l.fresh && !marked) {
      marked = true;
      body.append(h('div', 'new', t('New')));
    }
    body.append(line(o.key, l));
  }
  let chips = null;
  if (o.others.length) {
    chips = h('div', 'chips');
    for (const c of o.others) {
      chips.append(button(`chip${c.mention ? ' me' : ''}`, `${c.name} ${c.count}`, () => act({ do: 'view', key: c.key })));
    }
  }
  root.replaceChildren(...[head(title, [], back), summary(), body, foot(o.count, o.key, chips)].filter(Boolean));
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
  root.classList.add('alert');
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

// A broken state shows its error instead of an empty window.
function showFailure(text) {
  root.replaceChildren(h('pre', 'failed', text));
}

window.addEventListener('error', (e) => showFailure(String(e.error?.stack || e.message)));

function draw() {
  if (!st) {
    return;
  }
  if (st.failed) {
    return showFailure(st.failed);
  }
  document.documentElement.classList.toggle('black', st.black);
  root.classList.remove('alert');
  if (st.highlights.length !== hlSkipped) {
    hlSkipped = -1;
  }
  if (st.open) {
    drawOpen();
  } else if (st.highlights.length && hlSkipped < 0) {
    drawHighlight();
  } else if (st.channels.length || st.hidden.length) {
    fillList();
  } else {
    drawPill();
  }
  alignColumns();
  keepScroll();
  fitWindow();
}

/** The list shows the set lines per channel, and more of the talk while the window has room left. */
function fillList() {
  const most = Math.max(0, ...st.channels.map((c) => c.lines.length)) - st.perChannel;
  const room = () => window.innerHeight - parseFloat(getComputedStyle(document.body).paddingTop) * 2;
  const overflows = () => {
    const body = root.querySelector('.body');
    return body.scrollHeight > body.clientHeight + 1 || root.getBoundingClientRect().height > room() + 1;
  };
  const tight = () => root.getBoundingClientRect().height >= room() - 1;
  extraLines = 0;
  drawList();
  while (extraLines < most && !overflows() && !tight()) {
    extraLines += 1;
    drawList();
  }
  if (extraLines > 0 && overflows()) {
    extraLines -= 1;
    drawList();
  }
}

/** Faded top and bottom edges where there is more to scroll to. */
function fade(el) {
  el.classList.toggle('fade-top', el.scrollTop > NEAR_END_PX);
  el.classList.toggle('fade-bottom', el.scrollTop + el.clientHeight < el.scrollHeight - NEAR_END_PX);
}

function keepScroll() {
  const body = root.querySelector('.body');
  if (body) {
    body.scrollTop = stuck ? body.scrollHeight : scrolledTo;
    body.addEventListener('scroll', () => {
      stuck = body.scrollTop + body.clientHeight >= body.scrollHeight - NEAR_END_PX;
      scrolledTo = body.scrollTop;
      fade(body);
    });
  }
  for (const el of root.querySelectorAll('.fades')) {
    fade(el);
    if (!el.classList.contains('body')) {
      el.addEventListener('scroll', () => fade(el));
    }
  }
}

/** What changes the window's height on purpose: the view, its sections and the summary, not new lines. */
function layout() {
  return JSON.stringify([
    root.className,
    [...root.children].map((c) => c.className),
    st.open?.key,
    st.channels.map((c) => c.key + c.folded),
    st.hidden.length,
    st.summary?.text,
    st.summary?.busy,
    hlAt,
  ]);
}

/** The window takes the height the content needs, so it never shows empty space. */
function fitWindow() {
  const scroller = root.querySelector('.body, .hl');
  const hiddenPart = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
  const room = parseFloat(getComputedStyle(document.body).paddingTop) * 2;
  const height = Math.ceil(Math.min(MAX_HEIGHT, root.getBoundingClientRect().height + hiddenPart) + room);
  const width = window.innerWidth;
  const size = `${width}x${height}`;
  if (size === fitted) {
    return;
  }
  // New talk in the same layout scrolls inside the window, so the tick does not move under the pointer.
  const shape = layout();
  if (shape === fittedShape && height > window.innerHeight) {
    return;
  }
  fittedShape = shape;
  fitted = size;
  invoke('mini_fit', { width, height }).catch(() => {});
}

// A window made taller by hand fills with more talk.
let resizeTimer = 0;

window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(draw, RESIZE_SETTLE_MS);
  const body = root.querySelector('.body');
  if (body && stuck) {
    body.scrollTop = body.scrollHeight;
  }
  for (const el of root.querySelectorAll('.fades')) {
    fade(el);
  }
});

// A click on empty space brings the main window forward.
document.addEventListener('click', () => act({ do: 'main' }));

listen('mini-state', (e) => {
  st = e.payload;
  draw();
}).then(() => act({ do: 'ready' }));
