/**
 * Smooth gliding caret for typing surfaces.
 *
 * Instead of painting a blocky background box on the active character span
 * (which jumps abruptly and obscures the letter underneath), this positions a
 * slim vertical bar inside the text track and glides it via `translate3d`.
 *
 * Positions are measured using `offsetLeft` / `offsetTop` relative to the
 * track so CSS transforms (like smooth line scrolling on the track) never
 * distort or lag the caret coordinates.
 */

const IDLE_BLINK_DELAY_MS = 520;

/**
 * Compute an element's un-transformed offset inside `track`.
 * Falls back to bounding boxes only if `track` is not an offset ancestor.
 */
export function offsetInTrack(el, track) {
  let x = 0;
  let y = 0;
  let node = el;
  while (node && node !== track) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent;
  }
  if (node === track) {
    return { x, y, width: el.offsetWidth, height: el.offsetHeight };
  }
  const tr = track.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  return { x: er.left - tr.left, y: er.top - tr.top, width: er.width, height: er.height };
}

/**
 * Create a smooth caret controller attached to `track`.
 *
 * @param {HTMLElement} track  Positioned container holding the character spans.
 */
export function createSmoothCaret(track) {
  const el = document.createElement('span');
  el.className = 'typing-caret is-hidden';
  el.setAttribute('aria-hidden', 'true');
  track.appendChild(el);

  let idleTimer = null;
  let errorTimer = null;
  let lastTarget = null;
  let lastAfter = false;

  function markTyping() {
    el.classList.add('is-typing');
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      el.classList.remove('is-typing');
      idleTimer = null;
    }, IDLE_BLINK_DELAY_MS);
  }

  function place(targetSpan, { instant = false, after = false } = {}) {
    lastTarget = targetSpan;
    lastAfter = after;

    if (!targetSpan || !track.isConnected) {
      el.classList.add('is-hidden');
      return null;
    }

    const box = offsetInTrack(targetSpan, track);
    if (!box.height) return null;

    const rawFont = typeof getComputedStyle === 'function' ? Number.parseFloat(getComputedStyle(targetSpan).fontSize) : Number.NaN;
    const fontSize = Number.isFinite(rawFont) && rawFont > 0 ? rawFont : box.height * 0.65;
    const caretHeight = Math.round(Math.max(18, Math.min(box.height * 0.9, fontSize * 1.22)));
    const caretX = Math.max(0, Math.round(after ? box.x + box.width : box.x - 1));
    const caretY = Math.round(box.y + (box.height - caretHeight) / 2);

    if (instant) {
      el.classList.add('no-transition');
    } else {
      markTyping();
    }

    el.classList.remove('is-hidden');
    el.style.height = `${caretHeight}px`;
    el.style.transform = `translate3d(${caretX}px, ${caretY}px, 0)`;

    if (instant) {
      // Flush style so subsequent moves animate smoothly from this spot.
      void el.offsetWidth;
      el.classList.remove('no-transition');
    }

    return box;
  }

  function flashError() {
    el.classList.add('is-error');
    if (errorTimer) clearTimeout(errorTimer);
    errorTimer = setTimeout(() => {
      el.classList.remove('is-error');
      errorTimer = null;
    }, 260);
  }

  function hide() {
    lastTarget = null;
    el.classList.add('is-hidden');
  }

  function refresh() {
    if (lastTarget) place(lastTarget, { instant: true, after: lastAfter });
  }

  function destroy() {
    if (idleTimer) clearTimeout(idleTimer);
    if (errorTimer) clearTimeout(errorTimer);
    el.remove();
  }

  return { el, place, flashError, hide, refresh, destroy };
}
