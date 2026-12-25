// Runs before the page draws. The lamp shows only when a chat was shown here before, so a
// chat is what loads next; anything else (a first start, the welcome) never shows it at all.
try {
  if (localStorage.getItem('lobby.chatShown')) {
    document.documentElement.classList.add('splash-on');
  }
} catch {
  // No storage: no lamp.
}

// WebKitGTK 2.54 deadlocks its page process when a backdrop-filter layer appears mid-frame,
// freezing the chat for good. Linux draws glass without the blur.
if (/Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) {
  document.documentElement.classList.add('gtk');
}

// Known before the first frame, so the page is zoomed once and the lamp never changes size.
// An iPad calls itself a Mac, but no Mac has a touch screen.
if (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
  document.documentElement.classList.add('ios');
}
