import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  generatePracticeText,
  parsePracticeSeconds,
  countdownState,
  PRACTICE_DURATIONS,
  DEFAULT_PRACTICE_SECONDS,
  WORDS,
} from '../web/core/words.js';

describe('generatePracticeText', () => {
  test('joins the requested number of words', () => {
    const text = generatePracticeText({ wordCount: 12, random: () => 0 });
    assert.equal(text.split(' ').length, 12);
  });

  test('only uses the frozen bank', () => {
    const text = generatePracticeText({ wordCount: 40, random: () => 0.5 });
    for (const word of text.split(' ')) {
      assert.equal(WORDS.includes(word), true, word);
    }
  });

  test('refuses an empty drill', () => {
    assert.throws(() => generatePracticeText({ wordCount: 0 }));
  });
});

describe('parsePracticeSeconds', () => {
  test('accepts the advertised durations', () => {
    for (const value of PRACTICE_DURATIONS) {
      assert.equal(parsePracticeSeconds(String(value)), value);
    }
  });

  test('falls back when the query is junk', () => {
    assert.equal(parsePracticeSeconds('99'), DEFAULT_PRACTICE_SECONDS);
    assert.equal(parsePracticeSeconds(null), DEFAULT_PRACTICE_SECONDS);
  });
});

describe('countdownState', () => {
  test('reports idle before typing starts', () => {
    const s = countdownState({ remainingMs: 30000, totalMs: 30000, started: false, finished: false });
    assert.equal(s.phase, 'idle');
    assert.equal(s.secondsLeft, 30);
    assert.equal(s.ratio, 1);
    assert.equal(s.isFinalTen, false);
  });

  test('escalates through running, warning (<=10), urgent (<=5), critical (<=3), and done', () => {
    assert.equal(countdownState({ remainingMs: 11000, totalMs: 30000, started: true }).phase, 'running');
    assert.equal(countdownState({ remainingMs: 10000, totalMs: 30000, started: true }).phase, 'warning');
    assert.equal(countdownState({ remainingMs: 6000, totalMs: 30000, started: true }).phase, 'warning');
    assert.equal(countdownState({ remainingMs: 5000, totalMs: 30000, started: true }).phase, 'urgent');
    assert.equal(countdownState({ remainingMs: 4000, totalMs: 30000, started: true }).phase, 'urgent');
    assert.equal(countdownState({ remainingMs: 3000, totalMs: 30000, started: true }).phase, 'critical');
    assert.equal(countdownState({ remainingMs: 500, totalMs: 30000, started: true }).phase, 'critical');
    assert.equal(countdownState({ remainingMs: 0, totalMs: 30000, started: true }).phase, 'done');
  });

  test('marks isFinalTen only for active ticks from 10 down to 1', () => {
    assert.equal(countdownState({ remainingMs: 10500, totalMs: 30000, started: true }).isFinalTen, false);
    assert.equal(countdownState({ remainingMs: 10000, totalMs: 30000, started: true }).isFinalTen, true);
    assert.equal(countdownState({ remainingMs: 100, totalMs: 30000, started: true }).isFinalTen, true);
    assert.equal(countdownState({ remainingMs: 0, totalMs: 30000, started: true }).isFinalTen, false);
    assert.equal(countdownState({ remainingMs: 5000, totalMs: 30000, started: true, finished: true }).isFinalTen, false);
  });
});
