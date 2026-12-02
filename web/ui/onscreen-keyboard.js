/**
 * Shared on-screen keyboard and the show/hide preference.
 *
 * Default is visible. The choice is stored on this device so Practice and
 * Learn keep the same setting.
 */

import { h } from '../dom.js';
import { KEYBOARD_ROWS, describeChar, keyInfo } from '../core/keyboard.js';

export const KEYBOARD_VISIBLE_KEY = 'typebreak-keyboard-visible';
export const PRESSED_FLASH_MS = 90;
export const WRONG_FLASH_MS = 180;

function resolveKey(ch) {
  if (typeof ch !== 'string' || ch.length === 0) return null;
  return keyInfo(ch)?.key ?? ch.toLowerCase();
}

export function isKeyboardVisible() {
  try {
    const raw = localStorage.getItem(KEYBOARD_VISIBLE_KEY);
    if (raw === null) return true;
    return raw !== '0';
  } catch {
    return true;
  }
}

export function setKeyboardVisible(visible) {
  try {
    localStorage.setItem(KEYBOARD_VISIBLE_KEY, visible ? '1' : '0');
  } catch {
    /* private browsing — keep the in-memory choice only */
  }
}

const ONSCREEN_ROWS = KEYBOARD_ROWS.filter((row) => row.id !== 'numbers');

export function createOnscreenKeyboard() {
  const keyEls = new Map();
  const board = h(
    'div.keyboard',
    { 'aria-hidden': 'true' },
    ONSCREEN_ROWS.map((row) =>
      h(
        'div.kb-row',
        null,
        row.keys.map((ch) => {
          const finger = describeChar(ch).finger;
          const el = h(
            `div.key${ch === ' ' ? '.space' : ''}${finger ? `.finger-${finger.toLowerCase()}` : ''}`,
            null,
            ch === ' ' ? 'space' : ch,
          );
          keyEls.set(ch, el);
          return el;
        }),
      ),
    ),
  );

  const wrap = h('div.keyboard-reveal', null, board);
  const toggle = buildToggle();
  let wrongTimer = null;
  const pressedTimers = new Map();

  function apply(visible) {
    wrap.classList.toggle('is-off', !visible);
    wrap.setAttribute('aria-hidden', visible ? 'false' : 'true');
    toggle.setAttribute('aria-checked', String(visible));
    toggle.classList.toggle('is-on', visible);
  }

  function clearPressed() {
    for (const timer of pressedTimers.values()) clearTimeout(timer);
    pressedTimers.clear();
    for (const el of keyEls.values()) el.classList.remove('pressed');
  }

  function clearWrong() {
    if (wrongTimer) {
      clearTimeout(wrongTimer);
      wrongTimer = null;
    }
    board.classList.remove('is-wrong');
    for (const el of keyEls.values()) el.classList.remove('wrong');
  }

  function flashWrong(pressed = null) {
    clearPressed();
    clearWrong();
    // Force a reflow so consecutive misses restart the vibration cleanly.
    void board.offsetWidth;
    board.classList.add('is-wrong');
    const key = resolveKey(pressed);
    const el = key ? keyEls.get(key) : null;
    if (el) el.classList.add('wrong');
    wrongTimer = setTimeout(clearWrong, WRONG_FLASH_MS);
  }

  function paint(segments = [], pressed = null, { correct = true } = {}) {
    for (const el of keyEls.values()) el.classList.remove('active');
    const target = segments.find((segment) => segment.state === 'current');
    if (target) {
      const key = resolveKey(String(target.text[0]));
      const active = key ? keyEls.get(key) : null;
      if (active) active.classList.add('active');
    }
    if (!pressed) {
      clearPressed();
      clearWrong();
      return;
    }
    if (correct === false) {
      flashWrong(pressed);
      return;
    }
    clearWrong();
    const key = resolveKey(pressed);
    const el = key ? keyEls.get(key) : null;
    if (el) {
      if (pressedTimers.has(key)) clearTimeout(pressedTimers.get(key));
      el.classList.remove('wrong');
      el.classList.add('pressed');
      const timer = setTimeout(() => {
        el.classList.remove('pressed');
        pressedTimers.delete(key);
      }, PRESSED_FLASH_MS);
      pressedTimers.set(key, timer);
    }
  }

  toggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const next = toggle.getAttribute('aria-checked') !== 'true';
    setKeyboardVisible(next);
    apply(next);
    toggle.blur?.();
  });

  apply(isKeyboardVisible());

  return { wrap, toggle, paint, apply, flashWrong };
}

function buildToggle() {
  return h(
    'button.kb-toggle',
    {
      type: 'button',
      role: 'switch',
      'aria-checked': 'true',
      'aria-label': 'On-screen keyboard',
    },
    h('span.kb-toggle-track', { 'aria-hidden': 'true' }, h('span.kb-toggle-thumb')),
    h('span.kb-toggle-copy', null, 'Keyboard'),
  );
}
