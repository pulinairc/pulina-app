// The mini window: draws what the main window sends and asks it to act. It holds no chat state itself.
import { BRAND } from './brand.js';
import { startLang, t } from './i18n.js';

const { emitTo, listen } = window.__TAURI__.event;
const { invoke } = window.__TAURI__.core;
const { getCurrentWindow } = window.__TAURI__.window;
const { LogicalSize } = window.__TAURI__.dpi;

const WIDTH = { list: 340, highlight: 300, pill: 220 };
const MAX_HEIGHT = 560;
const ICONS = {
  pin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5M9 10.8V4h6v6.8l3 3.2H6z"/></svg>',
  close:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
};

startLang(BRAND.lang ?? 'en');
const root = document.getElementById('mini');
let st = null;
let hlAt = 0;
let hlSkipped = -1;
let sized = '';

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
  const av = h('span', 'av', c.private ? c.name.slice(0, 1).toUpperCase() : '#');
  if (c.color) {
    av.style.background = c.color;
    av.style.color = 'var(--bg)';
  }
  return av;
}

function count(c) {
  return h('span', `cnt${c.mention ? ' me' : ''}`, String(c.count));
}

function line(key, l, cls = '') {
  const row = h('button', `l${l.me ? ' me' : ''}${cls ? ` ${cls}` : ''}`);
  row.type = 'button';
  const nick = h('span', 'n', l.action ? `* ${l.nick}` : l.nick);
  nick.style.color = l.color;
  row.append(h('span', 't', l.at), nick, h('span', 'x', l.text));
  row.addEventListener('click', (e) => {
    e.stopPropagation();
    act({ do: 'open', key, id: l.id });
  });
  return row;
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
  const row = button('ch', '', onClick);
  row.replaceChildren(avatar(c), h('span', 'name', c.name), h('span', 'grow'), count(c));
  return row;
}

function drawList() {
  const forYou = st.highlights.length;
  const extra = forYou ? [h('span', 'for-you', t('{n} for you', { n: forYou }))] : [];
  const body = h('div', 'body');
  for (const c of st.channels) {
    body.append(
      channelHead(c, () => act({ do: 'view', key: c.key })),
      ...c.lines.map((l) => line(c.key, l)),
    );
  }
  root.replaceChildren(...[head(h('span', 'title', t('{n} unread', { n: st.total })), extra), summary(), body].filter(Boolean));
  return 'list';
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
  return 'list';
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
  return 'highlight';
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
  return 'pill';
}

function draw() {
  if (!st) {
    return;
  }
  if (st.highlights.length !== hlSkipped) {
    hlSkipped = -1;
  }
  let kind;
  if (st.open) {
    kind = drawOpen();
  } else if (st.highlights.length && hlSkipped < 0) {
    kind = drawHighlight();
  } else if (st.channels.length) {
    kind = drawList();
  } else {
    kind = drawPill();
  }
  fit(kind);
}

/** The window follows its content, as minitokens grows and shrinks. */
function fit(kind) {
  const width = WIDTH[kind];
  root.style.width = `${width}px`;
  const height = kind === 'pill' ? 40 : Math.min(MAX_HEIGHT, Math.ceil(root.scrollHeight));
  const size = `${width}x${height}`;
  if (size === sized) {
    return;
  }
  sized = size;
  getCurrentWindow()
    .setSize(new LogicalSize(width, height))
    .catch(() => {});
}

// A click on empty space brings the main window forward.
document.addEventListener('click', () => act({ do: 'main' }));

listen('mini-state', (e) => {
  st = e.payload;
  draw();
}).then(() => act({ do: 'ready' }));
