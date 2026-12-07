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
import {
  generatePracticeText,
  parsePracticeSeconds,
  countdownState,
  PRACTICE_DURATIONS,
} from '../core/words.js';
import { createOnscreenKeyboard } from '../ui/onscreen-keyboard.js';
import { createSmoothCaret, offsetInTrack } from '../ui/smooth-caret.js';

export function freePracticePage({ query, onCleanup = onRouteCleanup }) {
  const seconds = parsePracticeSeconds(query.get('time'));
  const wordCount = Math.max(100, Math.ceil(seconds * 4));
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
  const totalMs = seconds * 1000;
  const state = {
    payload,
    segments: payload.segments,
    stats: { wpm: 0, accuracy: 100, errors: 0, elapsedMs: 0 },
    finished: false,
    startedAt: null,
    remainingMs: totalMs,
    rafId: 0,
    lastWpmPaintAt: 0,
    lastSecondsShown: seconds,
    position: 0,
    scrollLine: 0,
    linePitch: 0,
    firstLineTop: 0,
  };

  /* ---------- line-of-sight countdown HUD ---------- */

  const countdownNum = h(
    'span.arena-countdown-num',
    { 'aria-live': 'off' },
    String(seconds),
  );
  const countdownUnit = h('span.arena-countdown-unit', null, 's');
  const countdownEl = h(
    'div.arena-countdown',
    { 'data-phase': 'idle', 'aria-label': `${seconds} seconds remaining` },
    countdownNum,
    countdownUnit,
  );

  const liveMetrics = h('div.arena-metrics', null, '');
  const timerFill = h('div.arena-timer-fill');
  const timerTrack = h(
    'div.arena-timer-track',
    { 'data-phase': 'idle', 'aria-hidden': 'true' },
    timerFill,
  );

  const hud = h(
    'div.arena-hud',
    null,
    h('div.arena-hud-row', null, countdownEl, liveMetrics),
    timerTrack,
  );

  /* ---------- typing viewport, smooth track & gliding caret ---------- */

  const textEl = h('div.typing-text.arena-text', { 'aria-label': 'Target text', 'aria-live': 'off' });
  const trackEl = h('div.arena-track', null, textEl);
  const viewportEl = h('div.arena-viewport', null, trackEl);
  const caret = createSmoothCaret(trackEl);

  const surface = h(
    'div.typing-surface.arena-surface',
    { onClick: () => input.focus() },
    hud,
    viewportEl,
  );

  const capsWarn = h('div.caps-warning', { role: 'status', hidden: true }, 'Caps Lock is on');
  const resultHost = h('div.arena-result');
  const keyboard = createOnscreenKeyboard();

  const restartIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  restartIcon.setAttribute('viewBox', '0 0 24 24');
  restartIcon.setAttribute('fill', 'none');
  restartIcon.setAttribute('stroke', 'currentColor');
  restartIcon.setAttribute('stroke-width', '2');
  restartIcon.setAttribute('stroke-linecap', 'round');
  restartIcon.setAttribute('stroke-linejoin', 'round');
  restartIcon.setAttribute('aria-hidden', 'true');
  const path1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path1.setAttribute('d', 'M3 12a9 9 0 1 0 3-6.7L3 8');
  const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path2.setAttribute('d', 'M3 3v5h5');
  restartIcon.append(path1, path2);

  const restartBtn = h(
    'button.arena-restart',
    {
      type: 'button',
      title: 'Restart test (Tab)',
      'aria-label': 'Restart test',
      onClick: () => restart(),
    },
    restartIcon,
  );

  const input = h('input.hidden-input', {
    type: 'text',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: false,
    'aria-label': 'Type here',
  });

  const charSpans = [];

  function charClass(segmentState, ch) {
    return ch === ' ' ? `ch ${segmentState} is-space` : `ch ${segmentState}`;
  }

  function paintText() {
    clear(textEl);
    charSpans.length = 0;
    let wordEl = null;
    for (const segment of state.segments) {
      for (const ch of segment.text) {
        const span = h('span', { class: charClass(segment.state, ch) }, ch === ' ' ? '\u00a0' : ch);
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
            span.className = charClass(segment.state, ch);
            span.textContent = ch === ' ' ? '\u00a0' : ch;
          }
        }
        index += 1;
      }
    }
  }

  function measureLineGeometry() {
    if (!charSpans.length || !trackEl.isConnected) return;
    const first = offsetInTrack(charSpans[0], trackEl);
    state.firstLineTop = first.y;
    let pitch = 0;
    for (let i = 1; i < charSpans.length; i += 1) {
      const box = offsetInTrack(charSpans[i], trackEl);
      if (box.y - first.y > 8) {
        pitch = box.y - first.y;
        break;
      }
    }
    if (!pitch) {
      const computed = Number.parseFloat(getComputedStyle(textEl).lineHeight);
      pitch = Number.isFinite(computed) && computed > 0 ? computed : Math.max(36, first.height * 1.65);
    }
    state.linePitch = pitch;
    viewportEl.style.setProperty('--arena-line-pitch', `${pitch}px`);
  }

  function syncCaretAndScroll({ instant = false } = {}) {
    if (state.finished) {
      caret.hide();
      return;
    }
    const clamped = Math.min(state.position, Math.max(0, charSpans.length - 1));
    const active = charSpans[clamped];
    if (!active) return;

    const after = state.position >= charSpans.length;
    const box = caret.place(active, { instant, after });
    if (!box) return;

    if (!state.linePitch) measureLineGeometry();
    if (!state.linePitch) return;

    const lineIndex = Math.max(0, Math.round((box.y - state.firstLineTop) / state.linePitch));
    const targetLine = Math.max(0, lineIndex - 1);

    if (targetLine !== state.scrollLine || instant) {
      state.scrollLine = targetLine;
      if (instant) trackEl.classList.add('no-transition');
      trackEl.style.transform = `translate3d(0, ${-Math.round(targetLine * state.linePitch)}px, 0)`;
      if (instant) {
        void trackEl.offsetWidth;
        trackEl.classList.remove('no-transition');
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

  function renderCountdown(nowMs = performance.now(), { forceMetrics = false } = {}) {
    const info = countdownState({
      remainingMs: state.remainingMs,
      totalMs,
      started: state.startedAt !== null,
      finished: state.finished,
    });

    countdownEl.dataset.phase = info.phase;
    timerTrack.dataset.phase = info.phase;
    timerFill.style.transform = `scaleX(${info.ratio.toFixed(4)})`;

    if (info.secondsLeft !== state.lastSecondsShown) {
      state.lastSecondsShown = info.secondsLeft;
      countdownNum.textContent = String(info.secondsLeft);
      countdownEl.setAttribute('aria-label', `${info.secondsLeft} seconds remaining`);
      if (info.isFinalTen) {
        countdownNum.classList.remove('is-tick');
        void countdownNum.offsetWidth;
        countdownNum.classList.add('is-tick');
      }
    }

    if (state.startedAt && (forceMetrics || nowMs - state.lastWpmPaintAt >= 240)) {
      state.lastWpmPaintAt = nowMs;
      liveMetrics.textContent = `${Math.round(state.stats.wpm)} wpm · ${Math.round(state.stats.accuracy)}%`;
    }
  }

  function frameTimer(nowMs) {
    if (!state.startedAt || state.finished) {
      state.rafId = 0;
      return;
    }
    const elapsed = Date.now() - state.startedAt;
    state.remainingMs = Math.max(0, totalMs - elapsed);
    renderCountdown(nowMs);
    if (state.remainingMs <= 0) {
      finishRun();
      return;
    }
    state.rafId = requestAnimationFrame(frameTimer);
  }

  function startTimerLoop() {
    if (state.rafId) return;
    state.rafId = requestAnimationFrame(frameTimer);
  }

  function setTypingFocus(active) {
    document.body.classList.toggle('is-typing', Boolean(active));
  }

  function sendKey(key) {
    if (state.finished) return;
    if (typeof key !== 'string' || key.length !== 1) return;
    try {
      const before = state.position;
      const result = api.press(key);
      if (!state.startedAt) {
        state.startedAt = Date.now();
        startTimerLoop();
      }
      setTypingFocus(true);
      state.segments = result.segments;
      state.stats = result.stats;
      state.position = result.progress?.position ?? before;
      const start = Math.min(before, state.position);
      const end = Math.max(before, state.position);
      const changed = [];
      for (let i = start; i <= end; i += 1) changed.push(i);
      paintCharacters(changed);
      syncCaretAndScroll();
      renderCountdown(performance.now());
      keyboard.paint(state.segments, key, { correct: result.correct });
      if (result.finished) finishRun();
    } catch (error) {
      toast(error.message);
    }
  }

  async function finishRun() {
    if (state.finished) return;
    state.finished = true;
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
    state.remainingMs = 0;
    setTypingFocus(false);
    caret.hide();
    renderCountdown(performance.now(), { forceMetrics: true });
    try {
      const result = await api.finish();
      const m = result.record.metrics;
      clear(resultHost);
      resultHost.appendChild(
        h(
          'div.arena-score.summary-enter',
          null,
          h('div.arena-score-stat', null, h('div.arena-score-num', null, String(m.wpm)), h('div.arena-score-label', null, 'wpm')),
          h('div.arena-score-stat', null, h('div.arena-score-num', null, `${m.accuracy}%`), h('div.arena-score-label', null, 'acc')),
          h('div.arena-score-stat', null, h('div.arena-score-num.is-sub', null, `${seconds}s`), h('div.arena-score-label', null, 'time')),
          h('p.arena-hint', null, 'press tab to restart'),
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

  const onPointerMove = () => {
    if (document.body.classList.contains('is-typing')) {
      setTypingFocus(false);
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

  const resizeObserver = new ResizeObserver(() => {
    measureLineGeometry();
    syncCaretAndScroll({ instant: true });
  });
  resizeObserver.observe(viewportEl);

  document.addEventListener('keydown', onDocumentKeydown);
  document.addEventListener('keyup', syncCapsLock);
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  const detach = () => {
    document.removeEventListener('keydown', onDocumentKeydown);
    document.removeEventListener('keyup', syncCapsLock);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('beforeunload', detach);
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
    resizeObserver.disconnect();
    caret.destroy();
    setTypingFocus(false);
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
  renderCountdown();

  requestAnimationFrame(() => {
    if (!textEl.isConnected) return;
    measureLineGeometry();
    syncCaretAndScroll({ instant: true });
    input.focus();
  });

  return h(
    'div.arena',
    null,
    durationBar,
    capsWarn,
    surface,
    restartBtn,
    input,
    keyboard.wrap,
    resultHost,
    h('p.arena-footer', null, h('kbd', null, 'tab'), ' · restart'),
  );
}
