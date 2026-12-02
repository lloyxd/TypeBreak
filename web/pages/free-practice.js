/**
 * Free Practice — a Monkeytype-style timed drill.
 *
 * Opens from the Practice tab with no lesson selected. Words come from the
 * frozen bank in core/words.js. Scoring still goes through AppService so WPM
 * and accuracy match lesson practice; the attempt is ephemeral and is not
 * stored in progress.
 */

import { h, clear } from '../dom.js';
import { client as api } from '../client.js';
import { navigate, onRouteCleanup } from '../router.js';
import { toast } from './shared.js';
import { generatePracticeText, parsePracticeSeconds, PRACTICE_DURATIONS } from '../core/words.js';
import { createOnscreenKeyboard } from '../ui/onscreen-keyboard.js';

export function freePracticePage({ query, onCleanup = onRouteCleanup }) {
  const seconds = parsePracticeSeconds(query.get('time'));
  const wordCount = Math.max(90, Math.ceil(seconds * 3.5));
  const text = generatePracticeText({ wordCount });
  let payload;
  try {
    payload = api.startFreeSession({ text, mode: 'flow' });
  } catch (error) {
    return h('p.error-box', { role: 'alert' }, error.message);
  }
  return buildFreePracticeView(payload, { seconds, onCleanup });
}

function buildFreePracticeView(payload, { seconds, onCleanup }) {
  const state = {
    payload,
    segments: payload.segments,
    stats: { wpm: 0, accuracy: 100, errors: 0, elapsedMs: 0 },
    finished: false,
    startedAt: null,
    remainingMs: seconds * 1000,
    timer: null,
    position: 0,
  };

  const textEl = h('div.typing-text.arena-text', { 'aria-label': 'Target text', 'aria-live': 'off' });
  const surface = h('div.typing-surface.arena-surface', { onClick: () => input.focus() }, textEl);
  const liveWpm = h('div.arena-live', null, '');
  const capsWarn = h('div.caps-warning', { role: 'status', hidden: true }, 'Caps Lock is on');
  const resultHost = h('div.arena-result');
  const keyboard = createOnscreenKeyboard();

  const input = h('input.hidden-input', {
    type: 'text',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: false,
    'aria-label': 'Type here',
  });

  const charSpans = [];

  function paintText() {
    clear(textEl);
    charSpans.length = 0;
    let wordEl = null;
    for (const segment of state.segments) {
      for (const ch of segment.text) {
        const span = h('span', { class: `ch ${segment.state}` }, ch === ' ' ? '\u00a0' : ch);
        charSpans.push(span);
        if (!wordEl) {
          wordEl = h('span.word');
          textEl.appendChild(wordEl);
        }
        wordEl.appendChild(span);
        if (ch === ' ') wordEl = null;
      }
    }
  }

  function paintCharacters(indices) {
    const targets = new Set((indices ?? []).filter((i) => i >= 0));
    if (!targets.size) return;
    let index = 0;
    for (const segment of state.segments) {
      for (const ch of segment.text) {
        if (targets.has(index)) {
          const span = charSpans[index];
          if (span) {
            span.className = `ch ${segment.state}`;
            span.textContent = ch === ' ' ? '\u00a0' : ch;
          }
        }
        index += 1;
      }
    }
  }

  const durationBar = h(
    'div.arena-modes',
    { role: 'tablist', 'aria-label': 'Practice duration' },
    h('span.arena-mode-label', null, 'time'),
    PRACTICE_DURATIONS.map((value) =>
      h(
        `button.arena-chip${value === seconds ? '.is-active' : ''}`,
        {
          type: 'button',
          onClick: () => navigate(`/practice?time=${value}`),
        },
        String(value),
      ),
    ),
    h('span.arena-mode-split', { 'aria-hidden': 'true' }),
    keyboard.toggle,
  );

  function formatRemaining(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return String(total);
  }

  liveWpm.textContent = formatRemaining(state.remainingMs);

  function tickTimer() {
    if (!state.startedAt || state.finished) return;
    const elapsed = Date.now() - state.startedAt;
    state.remainingMs = Math.max(0, seconds * 1000 - elapsed);
    liveWpm.textContent = state.startedAt
      ? `${state.stats.wpm}  ·  ${formatRemaining(state.remainingMs)}`
      : formatRemaining(state.remainingMs);
    if (state.remainingMs <= 0) finishRun();
  }

  function keepCaretVisible() {
    const active = charSpans[state.position];
    if (!active) return;
    const textRect = textEl.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    if (!textRect.height) return;
    const relativeTop = activeRect.top - textRect.top + textEl.scrollTop;
    const lineHeight = activeRect.height || 44;
    if (relativeTop > textEl.scrollTop + textEl.clientHeight - lineHeight * 2) {
      textEl.scrollTop = Math.max(0, relativeTop - lineHeight);
    }
  }

  function sendKey(key) {
    if (state.finished) return;
    if (typeof key !== 'string' || key.length !== 1) return;
    try {
      const before = state.position;
      const result = api.press(key);
      if (!state.startedAt) state.startedAt = Date.now();
      state.segments = result.segments;
      state.stats = result.stats;
      state.position = result.progress?.position ?? before;
      const start = Math.min(before, state.position);
      const end = Math.max(before, state.position);
      const changed = [];
      for (let i = start; i <= end; i += 1) changed.push(i);
      paintCharacters(changed);
      keepCaretVisible();
      keyboard.paint(state.segments, key, { correct: result.correct });
      if (result.finished) finishRun();
    } catch (error) {
      toast(error.message);
    }
  }

  async function finishRun() {
    if (state.finished) return;
    state.finished = true;
    clearInterval(state.timer);
    try {
      const result = await api.finish();
      const m = result.record.metrics;
      clear(resultHost);
      resultHost.appendChild(
        h(
          'div.arena-score',
          null,
          h('div.arena-score-num', null, String(m.wpm)),
          h('div.arena-score-label', null, 'wpm'),
          h('div.arena-score-num', null, `${m.accuracy}%`),
          h('div.arena-score-label', null, 'acc'),
          h('p.arena-hint', null, 'tab to restart'),
        ),
      );
    } catch (error) {
      toast(error.message);
    }
  }

  function restart() {
    navigate(`/practice?time=${seconds}`);
  }

  let lastKeydownKey = null;
  let lastKeydownAt = -Infinity;

  const syncCapsLock = (event) => {
    if (typeof event.getModifierState === 'function') {
      capsWarn.hidden = !event.getModifierState('CapsLock');
    }
  };

  const onDocumentKeydown = (event) => {
    if (!textEl.isConnected) {
      detach();
      return;
    }
    syncCapsLock(event);
    if (event.isComposing || event.keyCode === 229) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' && event.target !== input) return;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Tab') {
      event.preventDefault();
      restart();
      return;
    }
    if (state.finished) return;
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      toast('Backspace is disabled during practice — mistakes are part of the record.', 1600);
      return;
    }
    if (event.key.length === 1) {
      event.preventDefault();
      lastKeydownKey = event.key;
      lastKeydownAt = performance.now();
      sendKey(event.key);
    }
  };

  document.addEventListener('keydown', onDocumentKeydown);
  document.addEventListener('keyup', syncCapsLock);
  const detach = () => {
    document.removeEventListener('keydown', onDocumentKeydown);
    document.removeEventListener('keyup', syncCapsLock);
    window.removeEventListener('beforeunload', detach);
    clearInterval(state.timer);
  };
  onCleanup(detach);
  window.addEventListener('beforeunload', detach, { once: true });

  input.addEventListener('beforeinput', (event) => {
    if (event.inputType === 'insertText' && event.data && event.data.length === 1) {
      if (event.data === lastKeydownKey && performance.now() - lastKeydownAt < 50) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      sendKey(event.data);
    }
  });
  input.addEventListener('input', () => {
    if (input.value) input.value = '';
  });
  input.addEventListener('paste', (event) => {
    event.preventDefault();
    toast('Typing practice is keyboard only — paste is disabled.');
  });

  paintText();
  keyboard.paint(state.segments);
  state.timer = setInterval(tickTimer, 200);
  requestAnimationFrame(() => input.focus());

  return h(
    'div.arena',
    null,
    durationBar,
    liveWpm,
    capsWarn,
    surface,
    input,
    keyboard.wrap,
    resultHost,
    h('p.arena-footer', null, 'tab · restart'),
  );
}
