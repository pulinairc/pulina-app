import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { BRAND } from '../ui/brand.js';
import {
  reopensClosed,
  clockTarget,
  maskParts,
  maskWords,
  OFFENSIVE_WORDS,
  reportMail,
  mediaKind,
  directLink,
  inboxSplit,
  defaultShortcuts,
  nickMatches,
  nickQuery,
  botNicks,
  isCommand,
  describeMode,
  byActivity,
  fadeFor,
  modeAction,
  peopleGroups,
  quietFor,
  roleOf,
  colonOpensPicker,
  notifyAdvice,
  popupSpot,
  continues,
  summarize,
  tokenize,
  nickColor,
  dayLabel,
  relativeTime,
  mentions,
  looseMatch,
  npLine,
  messageRoom,
  wordList,
  shortUrl,
  nickHue,
  parseReaction,
  parseAddress,
  quotedText,
  replyTarget,
  boxHeight,
  anchorShift,
  commandMatches,
  personFor,
  glob,
  colorFromRgb,
  clock,
  youtube,
  duration,
  animalFor,
  convertEmoticons,
  colonQuery,
  emojiSearch,
  splitNicks,
  formatWhois,
  comboOf,
  comboMods,
  comboLabel,
  ago,
} from '../ui/lib.js';
import { squircleFill } from '../ui/squircle.js';

const at = (min) => Date.UTC(2026, 10, 7, 10, min);

test('groups lines from one nick within five minutes', () => {
  const a = { kind: 'msg', nick: 'Rolle', ts: at(0) };
  assert.equal(continues(a, { kind: 'msg', nick: 'rolle', ts: at(4) }), true);
  assert.equal(continues(a, { kind: 'msg', nick: 'rolle', ts: at(6) }), false);
  assert.equal(continues(a, { kind: 'msg', nick: 'jaska', ts: at(1) }), false);
  assert.equal(continues(a, { kind: 'join', nick: 'rolle', ts: at(1) }), false);
});

test('summarizes joins and quits', () => {
  const ev = (kind, nick, text = '') => ({ kind, nick, text });
  assert.equal(summarize([ev('join', 'pekka'), ev('quit', 'a'), ev('quit', 'b')]), 'pekka joined, a and b quit');
  assert.equal(summarize(['a', 'b', 'c', 'd'].map((n) => ev('quit', n))), '4 quit');
  assert.equal(
    summarize(
      ['a', 'b', 'c', 'd'].map((n) => ev('quit', n)),
      true,
    ),
    'a, b, c and d quit',
  );
  assert.equal(summarize([ev('nick', 'kaisla', 'Kaisla_')]), 'kaisla is now Kaisla_');
  // A quit with a reason says it; a bare "Quit:" says nothing more.
  assert.equal(
    summarize([ev('quit', 'a', 'Quit: Käytin Lobbya v1.8.3'), ev('quit', 'b', 'Quit: ')]),
    'b quit, a quit (Käytin Lobbya v1.8.3)',
  );
  assert.equal(summarize([ev('part', 'a', 'nukkumaan'), ev('part', 'b')]), 'b left, a left (nukkumaan)');
  // A kick reason that only repeats the kicker's nick is the server's default, not a reason.
  assert.equal(summarize([ev('kick', 'a', 'rolle: flood')]), 'a was kicked by rolle (flood)');
  assert.equal(summarize([ev('kick', 'a', 'rolle: rolle')]), 'a was kicked by rolle');
  assert.equal(summarize([ev('kick', 'a', 'rolle: ')]), 'a was kicked by rolle');
});

test('splits links and mentions', () => {
  const t = tokenize('rolle: see https://example.org/a). ok', 'rolle');
  assert.deepEqual(
    t.map((x) => x.type),
    ['mention', 'text', 'url', 'text'],
  );
  assert.equal(t[2].value, 'https://example.org/a');
  assert.equal(mentions('trolleybus', 'rolle'), false);
  assert.equal(tokenize('\x02bold\x02 \x0304red', '')[0].value, 'bold red');
});

test('highlight words match whole words only', () => {
  const words = ['rolle', 'rollelle', 'rollella', 'rollen'];
  for (const text of ['rolle: hi', 'Rollelle tuli viesti', 'oli rollella eilen', 'tämä on rollen', 'kiitos rolle!']) {
    assert.equal(mentions(text, words), true, text);
  }
  for (const text of ['Anterolle soitti', 'kontrolleri hajosi', 'rolleä', 'ärolle', 'rolle_bot']) {
    assert.equal(mentions(text, words), false, text);
  }
  assert.deepEqual(
    tokenize('moi rollelle ja rollen', words)
      .filter((t) => t.type === 'mention')
      .map((t) => t.value),
    ['rollelle', 'rollen'],
  );
  assert.deepEqual(wordList('rolle, Rollelle  rollen'), ['rolle', 'rollelle', 'rollen']);
});

test('nick colours ignore trailing underscores and avoid purple', () => {
  assert.equal(nickColor('Kaisla_'), nickColor('kaisla'));
  assert.notEqual(nickColor('rolle'), nickColor('frostbyte'));
  const nicks = ['rolle', 'frostbyte', 'puolukkapuuro', 'haamu', 'milla', 'jaska', 'tiina', 'mikko', 'anna', 'pekka'];
  for (const n of nicks) {
    const h = nickHue(n);
    assert.ok(h < 235 || h >= 320, `${n} got purple hue ${h}`);
  }
  assert.ok(new Set(nicks.map(nickColor)).size >= 9);
});

test('Tab cycles every nick that starts with the word', () => {
  const m = ['AnReal', 'AnReali', 'Acamus', 'anna'];
  assert.deepEqual(
    nickMatches('an', m, () => 0, Number.POSITIVE_INFINITY),
    ['anna', 'AnReal', 'AnReali'],
  );
  assert.deepEqual(
    nickMatches('x', m, () => 0),
    [],
  );
});

test('day labels use Finnish date format', () => {
  const now = at(0);
  assert.equal(dayLabel(now, now), 'Today');
  assert.equal(dayLabel(Date.UTC(2026, 0, 5, 12), now), '5.1.2026');
});

test('shortens links for reading', () => {
  assert.equal(shortUrl('https://www.example.org/'), 'example.org');
  assert.equal(shortUrl('https://example.org/a/b'), 'example.org/a/b');
  assert.equal(shortUrl('https://example.org/a-very-long-article-name-that-goes-on'), 'example.org/a-very-long-article-name-th…');
  assert.equal(shortUrl('not a url'), 'not a url');
});

test('reads reactions and replies sent as plain IRC text', () => {
  assert.deepEqual(parseReaction('puolukkapuuro: 😂'), { nick: 'puolukkapuuro', emoji: '😂' });
  assert.deepEqual(parseReaction('rolle, 👍🏽'), { nick: 'rolle', emoji: '👍🏽' });
  assert.equal(parseReaction('rolle: haha 😂'), null);
  assert.equal(parseReaction('rolle: 123'), null);
  assert.deepEqual(parseAddress('frostbyte: no niin'), { nick: 'frostbyte', rest: 'no niin' });
  assert.equal(parseAddress('https://example.org'), null);
  assert.equal(parseAddress('no niin'), null);
  assert.equal(quotedText('frostbyte: no niin'), 'no niin');
  assert.equal(quotedText('no niin'), 'no niin');
});

test('slash menu matches typed commands', () => {
  assert.ok(commandMatches('/').length > 10);
  assert.deepEqual(
    commandMatches('/wh').map((c) => c.name),
    ['whois'],
  );
  assert.equal(commandMatches('/me waves'), null);
  assert.equal(commandMatches('hello'), null);
  assert.deepEqual(commandMatches('/zzz'), []);
});

test('finds the person behind a nick', () => {
  const kaisla = { id: 1, nicks: ['Kaisla'] };
  const jaska = { id: 2, nicks: ['jaska*'] };
  const anna = { id: 3, nicks: ['*!anna@*.example.net'] };
  const people = [kaisla, jaska, anna];
  assert.equal(personFor(people, 'Kaisla_'), kaisla);
  assert.equal(personFor(people, 'kaisla-'), kaisla);
  assert.equal(personFor(people, 'jaska|away'), jaska);
  assert.equal(personFor(people, 'annukka', 'anna@home.example.net'), anna);
  assert.equal(personFor(people, 'annukka', 'anna@elsewhere.org'), null);
  assert.equal(personFor(people, 'mikko'), null);
  assert.ok(glob('Setsu*', 'setsu|away'));
});

test('photo colours keep their hue', () => {
  assert.equal(colorFromRgb(200, 40, 40), 'hsl(0 67% 68%)');
  assert.equal(colorFromRgb(40, 90, 200), 'hsl(221 67% 68%)');
  assert.equal(colorFromRgb(128, 128, 128), 'hsl(0 45% 68%)');
});

test('clock shows seconds', () => {
  assert.equal(clock(new Date(2026, 10, 7, 9, 5, 3).getTime()), '09:05:03');
});

test('finds YouTube videos in links', () => {
  assert.deepEqual(youtube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), { id: 'dQw4w9WgXcQ', portrait: false });
  assert.deepEqual(youtube('https://youtu.be/dQw4w9WgXcQ?si=x'), { id: 'dQw4w9WgXcQ', portrait: false });
  assert.deepEqual(youtube('https://youtube.com/shorts/dQw4w9WgXcQ'), { id: 'dQw4w9WgXcQ', portrait: true });
  assert.equal(youtube('https://www.youtube.com/@channel'), null);
  assert.equal(youtube('https://example.org/watch?v=dQw4w9WgXcQ'), null);
});

test('formats durations', () => {
  assert.equal(duration(83), '1:23');
  assert.equal(duration(NaN), '0:00');
});

test('gives a nick the same animal every time', () => {
  assert.equal(animalFor('Kaisla'), animalFor('kaisla_'));
  assert.ok(animalFor('mikko').length > 0);
});

test('turns standalone emoticons into emoji', () => {
  assert.equal(convertEmoticons('nice :D see you :)'), 'nice 😁 see you 🙂');
  assert.equal(convertEmoticons('https://example.org:D'), 'https://example.org:D');
  assert.equal(convertEmoticons('<3 xD'), '❤️ 😆');
  assert.equal(convertEmoticons(':| :-) ^^ -_- >:( </3'), '😐 🙂 😊 😑 😠 💔');
  assert.equal(convertEmoticons('a:|b'), 'a:|b');
});

test('finds the colon word before the caret', () => {
  assert.equal(colonQuery('hello :joy'), 'joy');
  assert.equal(colonQuery('hello :j'), null);
  assert.equal(colonQuery('10:30'), null);
});

test('ranks exact shortcodes first, then usage', () => {
  const data = [
    {
      emojis: [
        ['😂', 'face with tears of joy nauru', 'joy'],
        ['😹', 'cat face with tears of joy', 'joy_cat'],
        ['🙂', 'slightly smiling face hymy', 'slightly_smiling_face'],
      ],
    },
  ];
  assert.deepEqual(
    emojiSearch('joy', data).map((h) => h.id),
    ['joy', 'joy_cat'],
  );
  assert.deepEqual(
    emojiSearch('joy', data, { '😹': 3 }).map((h) => h.id),
    ['joy', 'joy_cat'],
  );
  assert.deepEqual(
    emojiSearch('jo', data, { '😹': 3 }).map((h) => h.id),
    ['joy_cat', 'joy'],
  );
  assert.deepEqual(
    emojiSearch('nauru', data).map((h) => h.id),
    ['joy'],
  );
});

test('picks channel nicks out of text', () => {
  const members = new Map([
    ['kaisla', 'Kaisla'],
    ['mikko', 'mikko'],
  ]);
  assert.deepEqual(splitNicks('ask kaisla, or Mikko', members), [
    { type: 'text', value: 'ask ' },
    { type: 'nick', value: 'kaisla', nick: 'Kaisla' },
    { type: 'text', value: ', or ' },
    { type: 'nick', value: 'Mikko', nick: 'mikko' },
  ]);
  assert.deepEqual(splitNicks('kaislat', members), [{ type: 'text', value: 'kaislat' }]);
});

test('an @ some clients put before a nick is left out', () => {
  const members = new Map([['kaisla', 'Kaisla']]);
  assert.deepEqual(splitNicks('kiitos @kaisla!', members), [
    { type: 'text', value: 'kiitos ' },
    { type: 'nick', value: 'kaisla', nick: 'Kaisla' },
    { type: 'text', value: '!' },
  ]);
  assert.deepEqual(splitNicks('@kaisla', members), [{ type: 'nick', value: 'kaisla', nick: 'Kaisla' }]);
  assert.deepEqual(splitNicks('mail@kaisla', members), [{ type: 'text', value: 'mail@kaisla' }]);
  assert.deepEqual(parseAddress('@kaisla: moi'), { nick: 'kaisla', rest: 'moi' });
  assert.deepEqual(tokenize('kiitos @rolle', 'rolle'), [
    { type: 'text', value: 'kiitos ' },
    { type: 'mention', value: 'rolle' },
  ]);
});

test('formats whois for a tooltip', () => {
  const w = {
    nick: 'kaisla',
    found: true,
    user: 'ka',
    host: 'example.net',
    realname: 'Kaisla Example',
    channels: '#rust',
    idle_secs: 300,
    server: 'irc.example.net',
    server_info: '',
    account: '',
    away: '',
    secure: false,
    oper: false,
  };
  assert.equal(formatWhois(w), 'kaisla (Kaisla Example)\nka@example.net\nOn #rust\nVia irc.example.net\nIdle 5 min');
  assert.equal(formatWhois({ nick: 'x', found: false }), 'x is not online');
});

test('reads key presses as shortcut combos', () => {
  const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
  assert.equal(comboOf(key('Enter', { ctrlKey: true }), false), 'Mod+Enter');
  assert.equal(comboOf(key('Enter', { metaKey: true }), true), 'Mod+Enter');
  assert.equal(comboOf(key('Enter', { ctrlKey: true }), true), 'Ctrl+Enter');
  assert.equal(comboOf(key('a', { altKey: true }), false), 'Alt+A');
  assert.equal(comboOf(key('å', { altKey: true, code: 'KeyA' }), true), 'Alt+A');
  assert.equal(comboOf(key('Shift', { shiftKey: true }), false), null);
  assert.equal(comboMods('Alt+3'), 'Alt');
  assert.equal(comboLabel('Mod+Enter', true), 'Cmd+Enter');
  assert.equal(comboLabel('Alt+ArrowLeft', false), 'Alt+←');
  // + is named so it never reads as the separator, with or without Shift, as = or as +.
  assert.equal(comboOf(key('+', { metaKey: true }), true), 'Mod+Plus');
  assert.equal(comboOf(key('=', { metaKey: true }), true), 'Mod+Plus');
  assert.equal(comboOf(key('+', { ctrlKey: true, shiftKey: true }), false), 'Mod+Plus');
  assert.equal(comboOf(key('-', { ctrlKey: true }), false), 'Mod+-');
  assert.equal(comboOf(key('0', { metaKey: true, code: 'Digit0' }), true), 'Mod+0');
  assert.equal(comboLabel('Mod+Plus', true), 'Cmd++');
  assert.equal(comboLabel('Mod+-', false), 'Ctrl+-');
});

test('ago says how long since', () => {
  const now = at(30);
  assert.equal(ago(now - 20_000, now), 'just now');
  assert.equal(ago(at(25), now), '5 min ago');
  assert.equal(ago(now - 90 * 60_000, now), '1 h 30 min ago');
  assert.equal(ago(now - 3 * 86_400_000, now), '3 d ago');
});

test('a colon opens the picker only at the start of a word', () => {
  assert.equal(colonOpensPicker(':', 1), true);
  assert.equal(colonOpensPicker('hi :', 4), true);
  assert.equal(colonOpensPicker('hi\n:', 4), true);
  assert.equal(colonOpensPicker('hi:', 3), false);
  assert.equal(colonOpensPicker(':D', 2), false);
  assert.equal(colonOpensPicker('', 0), false);
  // The caret, not the end of the text, decides.
  assert.equal(colonOpensPicker('a : b', 3), true);
});

test('popups sit above their anchor, inside the page', () => {
  const page = { left: 0, top: 0, right: 400, bottom: 800 };
  // Room above: right edges line up.
  assert.deepEqual(popupSpot({ left: 300, right: 380, top: 700, bottom: 740 }, page, 340, 400, 8), { left: 40, top: 292 });
  // No room above: below instead.
  assert.deepEqual(popupSpot({ left: 300, right: 380, top: 60, bottom: 100 }, page, 340, 400, 8), { left: 40, top: 108 });
  // Near the left edge: pushed in by the gap.
  assert.deepEqual(popupSpot({ left: 0, right: 40, top: 700, bottom: 740 }, page, 340, 400, 8), { left: 8, top: 292 });
  // Neither above nor below fits: kept inside the bottom, never above the top.
  assert.deepEqual(popupSpot({ left: 300, right: 380, top: 200, bottom: 240 }, { ...page, bottom: 500 }, 340, 400, 8), {
    left: 40,
    top: 92,
  });
  assert.deepEqual(popupSpot({ left: 300, right: 380, top: 100, bottom: 140 }, { ...page, bottom: 300 }, 340, 400, 8), {
    left: 40,
    top: 8,
  });
  // Wider than the page: starts at the gap.
  assert.deepEqual(popupSpot({ left: 0, right: 300, top: 700, bottom: 740 }, { ...page, right: 300 }, 340, 400, 8), { left: 8, top: 292 });
});

test('notification advice follows what macOS reports', () => {
  assert.equal(notifyAdvice(null), null);
  assert.equal(notifyAdvice({ state: 'allowed', banners: true, badge: true }), null);
  assert.equal(notifyAdvice({ state: 'ask', banners: false, badge: false }).action, 'Allow notifications');
  assert.equal(notifyAdvice({ state: 'denied', banners: false, badge: false }).action, 'Open System Settings');
  assert.match(notifyAdvice({ state: 'allowed', banners: false, badge: true }).text, /but banners is off/);
  assert.match(notifyAdvice({ state: 'allowed', banners: true, badge: false }).text, /but the Dock badge is off/);
  assert.match(notifyAdvice({ state: 'allowed', banners: false, badge: false }).text, /banners and the Dock badge are off/);
});

// Each icon is drawn three times: the window and Settings, the macOS Dock, the iPhone home screen.
test('every app icon exists for each platform', () => {
  const pngs = (dir) =>
    readdirSync(new URL(`../${dir}`, import.meta.url))
      .filter((f) => f.endsWith('.png'))
      .map((f) => f.slice(0, -4))
      .sort();
  const names = BRAND.icons.map(([name]) => name).sort();
  const bundled = readFileSync(new URL('../src-tauri/icons/default.txt', import.meta.url), 'utf8').trim();
  assert.equal(BRAND.icons[0][0], bundled);
  assert.deepEqual(pngs('ui/icons'), names);
  assert.deepEqual(pngs('ui/icons/mac'), names);
  assert.deepEqual(pngs('src-tauri/icons/ios'), names);
});

test('people sort by when they last spoke, ops first', () => {
  const now = Date.UTC(2026, 10, 9, 18);
  const dayStart = Date.UTC(2026, 10, 9);
  const spoke = { veera: now - 2 * 60e3, otso: now - 3600e3, lumi: now - 90 * 60e3, iida: now - 4 * 86400e3 };
  const modes = new Map([
    ['otso', '@'],
    ['kaisla', '@+'],
    ['jaska', '+'],
  ]);
  const groups = peopleGroups(['iida', 'jaska', 'kaisla', 'lumi', 'otso', 'pekka', 'veera'], modes, (n) => spoke[n], now, dayStart);
  assert.deepEqual(
    groups.map((g) => [g.id, g.people.map((p) => p.nick)]),
    [
      ['ops', ['otso', 'kaisla']],
      ['now', ['veera']],
      ['today', ['lumi']],
      ['away', ['iida', 'jaska', 'pekka']],
    ],
  );
  const muted = peopleGroups(
    ['iida', 'otso', 'veera'],
    modes,
    (n) => spoke[n],
    now,
    dayStart,
    (n) => n !== 'iida',
  );
  assert.deepEqual(
    muted.map((g) => [g.id, g.people.map((p) => p.nick)]),
    [
      ['away', ['iida']],
      ['muted', ['veera', 'otso']],
    ],
  );
  assert.deepEqual(
    byActivity(['b', 'A', 'c'], () => 0),
    ['A', 'b', 'c'],
  );
});

test('quiet people fade and say for how long', () => {
  const now = 1_000_000_000_000;
  assert.equal(quietFor(0, now), '');
  assert.equal(quietFor(now - 20e3, now), 'now');
  assert.equal(quietFor(now - 14 * 60e3, now), '14 min');
  assert.equal(quietFor(now - 3 * 3600e3, now), '3h');
  assert.equal(quietFor(now - 4 * 86400e3, now), '4d');
  assert.equal(quietFor(now - 45 * 86400e3, now), '1mo');
  assert.equal(quietFor(now - 800 * 86400e3, now), '2y');
  assert.equal(fadeFor(now - 60e3, now), 1);
  assert.ok(fadeFor(now - 5 * 3600e3, now) < fadeFor(now - 2 * 3600e3, now));
  assert.equal(fadeFor(0, now), fadeFor(now - 30 * 86400e3, now));
});

test('op and voice give to whoever lacks it, else take from all', () => {
  assert.equal(roleOf('@+'), 'op');
  assert.equal(roleOf('%'), 'voice');
  assert.equal(roleOf(''), '');
  const modes = new Map([
    ['a', '+'],
    ['b', '@'],
  ]);
  assert.deepEqual(modeAction(['a', 'b', 'c'], modes, '+'), { give: true, nicks: ['b', 'c'] });
  assert.deepEqual(modeAction(['a'], modes, '+'), { give: false, nicks: ['a'] });
});

test('mode changes read as words', () => {
  assert.equal(describeMode('kaisla', '+vv-o lumi aapo otso'), 'kaisla gave voice to lumi and aapo, took op from otso');
  assert.equal(describeMode('kaisla', '+o rolle'), 'kaisla gave op to rolle');
  assert.equal(describeMode('irc.example', '+nt'), 'irc.example set +n +t');
  assert.equal(describeMode('kaisla', '+bl *!*@x 10'), 'kaisla set +b *!*@x +l 10');
  assert.equal(describeMode('kaisla', '-l+v lumi'), 'kaisla gave voice to lumi, set -l');
});

test('bot commands and bot nicks', () => {
  assert.ok(isCommand('!seen milla'));
  assert.ok(isCommand('.w helsinki'));
  assert.ok(isCommand('!top'));
  assert.ok(!isCommand('...'));
  assert.ok(!isCommand('. ok'));
  assert.ok(!isCommand('! wow'));
  assert.ok(!isCommand('hello !seen'));
  assert.deepEqual([...botNicks('SeenBot, infobot  ')], ['seenbot', 'infobot']);
  assert.equal(botNicks('').size, 0);
});

test('nick suggestions find the word at the caret', () => {
  assert.deepEqual(nickQuery('hi @mi'), { start: 3, at: true, word: 'mi' });
  assert.deepEqual(nickQuery('@'), { start: 0, at: true, word: '' });
  assert.deepEqual(nickQuery('mi'), { start: 0, at: false, word: 'mi' });
  assert.equal(nickQuery('m'), null);
  assert.equal(nickQuery('hi '), null);
  assert.equal(nickQuery('mail@ex'), null);
  const spoke = { milla: 1, mikko: 2 };
  assert.deepEqual(
    nickMatches('mi', ['mikko', 'Milla', 'anna', 'milla'], (n) => spoke[n] ?? 9),
    ['milla', 'mikko', 'Milla'],
  );
});

test('channel shortcuts move to Cmd on a Mac, so Option still types', () => {
  assert.equal(defaultShortcuts('macos').channelNumber, 'Mod');
  assert.equal(defaultShortcuts('macos').prevChannel, 'Mod+ArrowLeft');
  assert.equal(defaultShortcuts('windows').channelNumber, 'Alt');
});

test('mark read and chat scrolling use Alt on Linux', () => {
  assert.equal(defaultShortcuts('linux').markRead, 'Alt+Enter');
  assert.equal(defaultShortcuts('linux').scrollUp, 'Alt+ArrowUp');
  assert.equal(defaultShortcuts('linux').scrollDown, 'Alt+ArrowDown');
  assert.equal(defaultShortcuts('windows').markRead, 'Mod+Enter');
  assert.equal(defaultShortcuts('macos').scrollUp, 'Mod+ArrowUp');
});

test('shelf sorts links into stills, pictures, videos and rows', () => {
  assert.equal(mediaKind('https://youtu.be/aqz-KE-bpKQ'), 'youtube');
  assert.equal(mediaKind('https://example.org/a/cat.JPG?w=2'), 'image');
  assert.equal(mediaKind('https://example.org/clip.mp4'), 'video');
  assert.equal(mediaKind('https://example.org/page'), 'link');
  assert.equal(mediaKind('not a url'), 'link');
});

test('the inbox keeps what is not done and newer than the line read up to', () => {
  const lines = [{ id: 3 }, { id: 9 }, { id: 5 }, { id: 7 }];
  const { fresh, archived } = inboxSplit(lines, 4, new Set([7]));
  assert.deepEqual(
    fresh.map((l) => l.id),
    [9, 5],
  );
  assert.deepEqual(
    archived.map((l) => l.id),
    [7, 3],
  );
});

test('filters highlights loosely by nick, channel and words', () => {
  const l = { nick: 'mustikkasoppa', buffer: '#pulina', net: 'QuakeNet', text: 'rolle: oli halunnu yön olevan viilee' };
  for (const q of ['', 'mustikka', 'pulina', '#pul', 'quakenet', 'viilee', 'yon', 'mstk', 'pulina viilee', 'Mustikka #PULINA']) {
    assert.equal(looseMatch(l, q), true, q);
  }
  for (const q of ['kummitus', '#antisocial', 'pulina kummitus', 'xyz']) {
    assert.equal(looseMatch(l, q), false, q);
  }
});

test('fills in the now playing line', () => {
  const t = { artist: 'Röyksopp', title: 'Running to the Sea', album: 'The Inevitable End' };
  assert.equal(npLine('', t), 'np. Röyksopp - Running to the Sea');
  assert.equal(npLine('♫ {title} / {artist} ({album})', t), '♫ Running to the Sea / Röyksopp (The Inevitable End)');
});

test('counts the room left in a message, in bytes, per line', () => {
  // 510 less ":rolle!" + a 10-byte ident + "@" + a 63-byte host + " PRIVMSG #pulina :" is 411, capped at 400.
  // Before a join shows our address the longest one is assumed, with 16 bytes spare as in core.
  const unknown = 510 - (1 + 5 + 1 + 10 + 1 + 63 + 9 + 7 + 2) - 16;
  assert.equal(messageRoom('', 'rolle', '#pulina'), unknown);
  assert.equal(messageRoom('moi', 'rolle', '#pulina'), unknown - 3);
  assert.equal(messageRoom('ääkköset', 'rolle', '#pulina'), unknown - 11);
  assert.equal(messageRoom('a\nbbbb', 'rolle', '#pulina'), unknown - 4);
  assert.equal(messageRoom('/me waves', 'rolle', '#pulina'), unknown - 5 - 9);
  assert.equal(messageRoom('/join #x', 'rolle', '#pulina'), null);
  // The 413-byte line that was split at 400 fits once the real address is known.
  const known = 510 - ':rolle!~rolle@a.example.net PRIVMSG #pulina :'.length - 16;
  assert.equal(messageRoom('', 'rolle', '#pulina', '~rolle@a.example.net'), known);
  assert.ok(messageRoom('x'.repeat(413), 'rolle', '#pulina', '~rolle@a.example.net') >= 0);
});

test('offensive words show as dots, whole words only', () => {
  assert.equal(maskWords('Fuck this, vittu!', OFFENSIVE_WORDS), '••• this, •••!');
  assert.equal(maskWords('Scunthorpe and shitake', OFFENSIVE_WORDS), 'Scunthorpe and shitake');
  assert.equal(maskWords('ihan PASKAA', OFFENSIVE_WORDS), 'ihan •••');
  assert.equal(maskWords('hello', []), 'hello');
});

test('filter words match whole words in any letters', () => {
  assert.ok(mentions('Big SPOILER ahead', ['spoiler']));
  assert.ok(!mentions('spoilers ahead', ['spoiler']));
  assert.ok(!mentions('anything', []));
});

test('a report opens mail with the message and the note', () => {
  const line = { net: 'IRCnet', buffer: '#pulina', nick: 'kummitus', ts: new Date(2026, 10, 9, 8, 5).getTime(), text: '\x02hei\x02 & moi' };
  const url = reportMail('lobby@example.org', line, '  spam ');
  assert.ok(url.startsWith('mailto:lobby@example.org?subject='));
  const q = new URLSearchParams(url.split('?')[1]);
  assert.equal(q.get('subject'), 'Report: #pulina kummitus');
  assert.equal(
    q.get('body'),
    ['Network: IRCnet', 'Channel: #pulina', 'Nick: kummitus', 'Sent: 9.11.2026 08:05', 'Message: hei & moi', 'Note: spam'].join('\n'),
  );
  assert.ok(!new URLSearchParams(reportMail('a@b.c', line).split('?')[1]).get('body').includes('Note'));
});

test('Dropbox share links point at the file itself', () => {
  const share = 'https://www.dropbox.com/scl/fi/abc/kuva.jpg?rlkey=x&st=y&e=1&dl=0';
  assert.equal(directLink(share), 'https://www.dropbox.com/scl/fi/abc/kuva.jpg?rlkey=x&st=y&e=1&raw=1');
  assert.equal(directLink('https://www.dropbox.com/s/abc/kuva.png'), 'https://www.dropbox.com/s/abc/kuva.png?raw=1');
  assert.equal(directLink('https://example.org/kuva.jpg?dl=0'), 'https://example.org/kuva.jpg?dl=0');
  assert.equal(mediaKind(share), 'image');
});

test('replyTarget picks the line said to the replier', () => {
  const said = (to, ts) => ({ line: { ts }, to });
  const toScaha = said('scaha', 1000);
  const toNaaq = said('naaqquli', 2000);
  // rolle answered Scaha, then talked to naaqquli: "rolle: juu" from Scaha answers the first.
  assert.equal(replyTarget(toNaaq, toScaha, 3000, 60000), toScaha);
  // Their latest line was for the replier or for everyone: that one.
  assert.equal(replyTarget(said('scaha', 2000), toScaha, 3000, 60000).line.ts, 2000);
  assert.equal(replyTarget(said(undefined, 2000), toScaha, 3000, 60000).line.ts, 2000);
  // Nothing said to the replier, or too long ago: the latest line.
  assert.equal(replyTarget(toNaaq, undefined, 3000, 60000), toNaaq);
  assert.equal(replyTarget(toNaaq, toScaha, 100000, 60000), toNaaq);
  assert.equal(replyTarget(undefined, undefined, 3000, 60000), undefined);
});

test('boxHeight keeps the message box at its exact natural height', () => {
  // 16.48px text: one line is 23.896px, so the box is 43.896px, never the rounded 44.
  assert.equal(boxHeight(44, 23.896, 20), 43.896);
  assert.equal(boxHeight(116, 23.896, 20), 4 * 23.896 + 20);
  assert.equal(boxHeight(10, 23.896, 20), 43.896);
});

test('anchorShift leaves sub-pixel drift alone', () => {
  // Rounding half a pixel either way moved the whole chat by one pixel.
  assert.equal(anchorShift(0.5), 0);
  assert.equal(anchorShift(-0.75), 0);
  assert.equal(anchorShift(12.4), 12);
  assert.equal(anchorShift(-3.6), -4);
});

test('maskParts splits out the masked words and keeps the rest', () => {
  assert.deepEqual(maskParts('ihan paska juttu', ['paska']), [
    ['ihan ', false],
    ['paska', true],
    [' juttu', false],
  ]);
  assert.deepEqual(maskParts('paska', ['paska']), [['paska', true]]);
  assert.deepEqual(maskParts('paskanen', ['paska']), [['paskanen', false]]);
  assert.deepEqual(maskParts('mitään', []), [['mitään', false]]);
});

test('imgur picture pages show as pictures', () => {
  assert.equal(directLink('https://imgur.com/63pca7j'), 'https://i.imgur.com/63pca7j.jpeg');
  assert.equal(mediaKind('https://imgur.com/63pca7j'), 'image');
  assert.equal(mediaKind('https://imgur.com/a/Xy12abc'), 'link');
  assert.equal(directLink('https://imgur.com/upload'), 'https://imgur.com/upload');
});

test('a closed window comes back for new talk or my own join, not for parts and quits', () => {
  assert.equal(reopensClosed({ id: 11, kind: 'msg' }, 10), true);
  assert.equal(reopensClosed({ id: 11, kind: 'action' }, 10), true);
  assert.equal(reopensClosed({ id: 11, kind: 'join', own: true }, 10), true);
  assert.equal(reopensClosed({ id: 11, kind: 'join' }, 10), false);
  assert.equal(reopensClosed({ id: 11, kind: 'part', own: true }, 10), false);
  assert.equal(reopensClosed({ id: 9, kind: 'msg' }, 10), false);
  assert.equal(reopensClosed({ kind: 'msg' }, 10), true);
});

test('summary text splits into paragraphs, links and you', async () => {
  const { summaryParts } = await import('../ui/lib.js');
  assert.deepEqual(summaryParts('**You** were asked [a bit before four](12).\n\nThe rest:  sauna.'), [
    [
      { type: 'you', value: 'You' },
      { type: 'text', value: ' were asked ' },
      { type: 'link', value: 'a bit before four', n: 12 },
      { type: 'text', value: '.' },
    ],
    [{ type: 'text', value: 'The rest: sauna.' }],
  ]);
});

test('a summary drops message numbers written outside a link', async () => {
  const { summaryParts } = await import('../ui/lib.js');
  assert.deepEqual(summaryParts('Scaha_ [50] and sumu [53, 54] asked [in the evening](56) [56].'), [
    [
      { type: 'text', value: 'Scaha_ and sumu asked ' },
      { type: 'link', value: 'in the evening', n: 56 },
      { type: 'text', value: '.' },
    ],
  ]);
});

test('a summary drops a comma left in front of a full stop', async () => {
  const { summaryParts } = await import('../ui/lib.js');
  assert.deepEqual(summaryParts('Live-USB tai fstab-viilaukset, [12].'), [[{ type: 'text', value: 'Live-USB tai fstab-viilaukset.' }]]);
});

test('a long summary ends after its last whole sentence that fits', async () => {
  const { summaryParts, clipSummary } = await import('../ui/lib.js');
  const paras = summaryParts('One two. Three [four](3) five.\n\nSix seven eight.');
  assert.equal(clipSummary(paras, 100), paras);
  assert.deepEqual(clipSummary(paras, 26), paras.slice(0, 1));
  assert.deepEqual(clipSummary(paras, 12), [[{ type: 'text', value: 'One two.' }]]);
  assert.deepEqual(clipSummary(paras, 5), []);
});

test('summary names are found also when Finnish bends them', async () => {
  const { summaryNicks } = await import('../ui/lib.js');
  const members = new Map([
    ['sumu', 'sumu'],
    ['mikko_', 'mikko_'],
    ['al', 'al'],
  ]);
  assert.deepEqual(summaryNicks('sauna sumulla, mikko_:n vahvistin', members), [
    { type: 'text', value: 'sauna ' },
    { type: 'nick', value: 'sumulla', nick: 'sumu' },
    { type: 'text', value: ', ' },
    { type: 'nick', value: 'mikko_:n', nick: 'mikko_' },
    { type: 'text', value: ' vahvistin' },
  ]);
  assert.deepEqual(summaryNicks('also sumutin', members), [{ type: 'text', value: 'also sumutin' }]);
  assert.deepEqual(summaryNicks('alla', members), [{ type: 'text', value: 'alla' }]);
});

test('reading time counts words at 200 a minute, at least a minute', async () => {
  const { readingSecs } = await import('../ui/lib.js');
  assert.equal(readingSecs(['hi']), 60);
  assert.equal(readingSecs([Array(1200).fill('sana').join(' ')]), 360);
});

test('media holds a decoder only while it stays in view', async (c) => {
  const { lazyMedia, MEDIA_SETTLE_MS } = await import('../ui/lib.js');
  c.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const media = {
    src: '',
    getAttribute: () => media.src || null,
    removeAttribute: () => (media.src = ''),
    pause: () => calls.push('pause'),
    load: () => calls.push('load'),
  };
  const lazy = lazyMedia(media, 'a.mp4', () => calls.push('ready'));
  assert.equal(media.src, '', 'off screen nothing loads');

  lazy.show(true);
  lazy.show(false);
  c.mock.timers.tick(MEDIA_SETTLE_MS);
  assert.equal(media.src, '', 'scrolled straight past nothing loads');

  lazy.show(true);
  c.mock.timers.tick(MEDIA_SETTLE_MS);
  assert.deepEqual([media.src, calls], ['a.mp4', ['ready']]);

  lazy.show(false);
  assert.deepEqual([media.src, calls], ['', ['ready', 'pause', 'load']]);
});

test('a summary grows with the backlog and is never cut at what was asked for', async () => {
  const { summaryChars, clipSummary, summaryParts } = await import('../ui/lib.js');
  assert.deepEqual([summaryChars(20), summaryChars(300), summaryChars(2000)], [800, 1500, 3500]);
  const long = summaryParts(
    Array(8)
      .fill(`${'sana '.repeat(98)}loppu.`)
      .join('\n\n'),
  );
  assert.equal(clipSummary(long), long, 'the last part of the day stays');
});

test('an old default prompt with only its length changed follows the new default', async () => {
  const { promptSetting, OLD_SUMMARY_PROMPT } = await import('../ui/lib.js');
  assert.equal(promptSetting(OLD_SUMMARY_PROMPT), '');
  assert.equal(promptSetting(OLD_SUMMARY_PROMPT.replace('500 characters', '800 characters')), '');
  const own = OLD_SUMMARY_PROMPT.replace('kukkuu', 'huomenta');
  assert.equal(promptSetting(own), own);
  const shorter = OLD_SUMMARY_PROMPT.replace('500 characters', '200 characters');
  assert.equal(promptSetting(shorter), shorter);
});

test('relative times count today, then name the day with the time', () => {
  const now = new Date(2026, 10, 22, 22, 14).getTime();
  const at = (...when) => new Date(2026, 10, ...when).getTime();
  assert.equal(relativeTime(now - 20_000, now), 'just now (22:13)');
  assert.equal(relativeTime(now + 5_000, now), 'just now (22:14)');
  assert.equal(relativeTime(at(22, 22, 9), now), '5 min ago (22:09)');
  assert.equal(relativeTime(at(22, 19, 4), now), '3 h 10 min ago (19:04)');
  assert.equal(relativeTime(at(21, 18, 32, 40), now), 'Yesterday 18:32');
  assert.equal(relativeTime(at(20, 9, 5), now), '20.11.2026 09:05');
  assert.equal(relativeTime(at(21, 23, 58), at(22, 0, 2)), 'Yesterday 23:58');
});

test('yesterday is the calendar day before, also when the clocks change', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'Europe/Helsinki';
  try {
    const afterShortDay = new Date(2026, 2, 30, 0, 30).getTime();
    assert.equal(dayLabel(new Date(2026, 2, 29, 12).getTime(), afterShortDay), 'Yesterday');
    const endOfLongDay = new Date(2026, 9, 25, 23, 30).getTime();
    assert.equal(dayLabel(new Date(2026, 9, 24, 12).getTime(), endOfLongDay), 'Yesterday');
  } finally {
    if (zone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = zone;
    }
  }
});

test('reads a topic summary and keeps only real message numbers', async () => {
  const { parseSummary } = await import('../ui/lib.js');
  const answer = `\`\`\`json
{"overview": "Quiet evening, a long argument at night.",
 "parts": [{"label": "Last night", "topics": [
   {"title": "Dry hands", "from": 2, "to": 5, "people": ["bro", 7], "summary": "Thick cream wins [3].",
    "points": ["Cotton gloves at night", "", {"text": "Ask the pharmacy", "at": 4}, {"text": "Out of range", "at": 50}], "quotes": [3, 3, 99, 4, 5], "heated": true},
   {"title": "", "from": 6, "to": 7},
   {"title": "Backwards", "from": 9, "to": 8, "quotes": "4"}]},
  {"label": "Empty", "topics": []}]}
\`\`\``;
  assert.deepEqual(parseSummary(answer, 10), {
    overview: 'Quiet evening, a long argument at night.',
    parts: [
      {
        label: 'Last night',
        topics: [
          {
            title: 'Dry hands',
            from: 2,
            to: 5,
            people: ['bro'],
            summary: 'Thick cream wins.',
            points: [
              { text: 'Cotton gloves at night', at: null },
              { text: 'Ask the pharmacy', at: 4 },
              { text: 'Out of range', at: null },
            ],
            quotes: [3, 4],
            heated: true,
          },
          { title: 'Backwards', from: 9, to: 9, people: [], summary: '', points: [], quotes: [], heated: false },
        ],
      },
    ],
  });
  assert.equal(parseSummary('Just prose, no topics.', 10), null);
  assert.equal(parseSummary('{"parts": [{"topics": [{"title": "x", "from": 40}]}]}', 10), null);
});

test('a typed time is the last moment of that clock time, today or yesterday', () => {
  const now = new Date(2026, 11, 18, 16, 5).getTime();
  assert.equal(clockTarget('14:32', now), new Date(2026, 11, 18, 14, 32).getTime());
  assert.equal(clockTarget('9.05', now), new Date(2026, 11, 18, 9, 5).getTime());
  assert.equal(clockTarget(' 23:10 ', now), new Date(2026, 11, 17, 23, 10).getTime());
  assert.equal(clockTarget('24:00', now), null);
  assert.equal(clockTarget('12:60', now), null);
  assert.equal(clockTarget('#pulina', now), null);
  assert.equal(clockTarget('1432', now), null);
});

test('chat messages and avatars make no layers of their own', () => {
  const css = readFileSync(new URL('../ui/style.css', import.meta.url), 'utf8');
  const rule = (selector) =>
    css
      .split(`\n${selector} {`)
      .slice(1)
      .map((r) => r.split('}')[0])
      .join();
  assert.doesNotMatch(rule('.text'), /position|overflow:|mask|transform|filter/);
  assert.match(rule('.av.cut'), /\n {2}mask: none/);
});

test('an animal gradient carries its colour and shape', () => {
  const svg = decodeURIComponent(squircleFill('rgb(1, 2, 3)').split('"')[1]);
  assert.match(svg, /stop-color:rgb\(1, 2, 3\)/);
  assert.match(svg, /<path [^>]*d="M50 0C90/);
});
