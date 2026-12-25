// The last screenful of the channel, kept on the device, so the start light has a chat to shine on
// before the server answers.
import { originalOf } from './squircle.js';

const LAST_CHAT_KEY = 'lobby.lastChat';
const ROWS_KEPT = 14;
const LEFT_OUT = 'video, audio, iframe, canvas, .summary';

export function keepLastChat(col, key) {
  const page = document.createElement('div');
  page.append(...[...col.children].slice(-ROWS_KEPT).map((row) => row.cloneNode(true)));
  for (const node of page.querySelectorAll(LEFT_OUT)) {
    node.remove();
  }
  for (const img of page.querySelectorAll('.av.photo.cut img')) {
    img.src = originalOf(img.src);
    img.parentElement.classList.remove('cut');
  }
  forgetLastChat();
  try {
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ key, html: page.innerHTML }));
  } catch {
    // No room or no storage: the next start shows an empty beam.
  }
}

export function forgetLastChat() {
  try {
    localStorage.removeItem(LAST_CHAT_KEY);
  } catch {
    // Nothing was kept.
  }
}

/** The kept chat as a still picture: nothing in it can be pressed. Null when there is none. */
export function lastChat() {
  try {
    const { key, html } = JSON.parse(localStorage.getItem(LAST_CHAT_KEY));
    const node = document.createElement('div');
    node.className = 'last-chat';
    node.inert = true;
    node.dataset.key = key;
    node.innerHTML = html;
    return node;
  } catch {
    return null;
  }
}
