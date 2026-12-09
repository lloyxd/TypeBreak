import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  decideLessonComplete,
  nextLessonId,
  remainingSeconds,
  pickResumeLesson,
  shuffleExercises,
  pickRandomExercise,
  createLessonRun,
  MIN_EXERCISES_PER_LESSON,
  REDO_WINDOW_MS,
  PROMPT_DELAY_MS,
  REDO_SECONDS,
} from '../web/core/lesson-flow.js';

describe('lesson complete timing', () => {
  test('the overlay waits two seconds, then counts five', () => {
    assert.equal(PROMPT_DELAY_MS, 2000);
    assert.equal(REDO_SECONDS, 5);
    assert.equal(REDO_WINDOW_MS, 5000);
  });
});

describe('decideLessonComplete', () => {
  test('waits while the window is still open', () => {
    assert.equal(decideLessonComplete({ elapsedMs: 0 }), 'wait');
    assert.equal(decideLessonComplete({ elapsedMs: REDO_WINDOW_MS - 1 }), 'wait');
  });

  test('advances when the window elapses with no answer', () => {
    assert.equal(decideLessonComplete({ elapsedMs: REDO_WINDOW_MS }), 'next');
  });

  test('restarts when tab is pressed, even at the last millisecond', () => {
    assert.equal(decideLessonComplete({ tabPressed: true, elapsedMs: REDO_WINDOW_MS }), 'restart');
  });

  test('space skips to the next lesson immediately', () => {
    assert.equal(decideLessonComplete({ spacePressed: true, elapsedMs: 0 }), 'next-lesson');
  });
});

describe('nextLessonId', () => {
  const lessons = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  test('returns the following lesson in library order', () => {
    assert.equal(nextLessonId(lessons, 'a'), 'b');
    assert.equal(nextLessonId(lessons, 'b'), 'c');
  });

  test('wraps from the last lesson to the first', () => {
    assert.equal(nextLessonId(lessons, 'c'), 'a');
  });

  test('falls back to the first lesson when the current id is unknown', () => {
    assert.equal(nextLessonId(lessons, 'missing'), 'a');
  });

  test('returns null for an empty library', () => {
    assert.equal(nextLessonId([], 'a'), null);
  });
});

describe('remainingSeconds', () => {
  test('rounds up so the prompt never shows zero early', () => {
    assert.equal(remainingSeconds(0), 5);
    assert.equal(remainingSeconds(100), 5);
    assert.equal(remainingSeconds(REDO_WINDOW_MS - 1), 1);
    assert.equal(remainingSeconds(REDO_WINDOW_MS), 0);
  });
});

describe('pickResumeLesson', () => {
  const lessons = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];

  test('starts the first lesson when nothing is recorded', () => {
    const pick = pickResumeLesson(lessons, []);
    assert.equal(pick.action, 'start');
    assert.equal(pick.lesson.id, 'a');
  });

  test('continues the most recently practised unfinished lesson', () => {
    const pick = pickResumeLesson(lessons, [
      { lessonId: 'a', attempts: 2, passed: true, lastPractisedAt: '2026-01-01T00:00:00Z' },
      { lessonId: 'b', attempts: 1, passed: false, lastPractisedAt: '2026-01-02T00:00:00Z' },
    ]);
    assert.equal(pick.action, 'continue');
    assert.equal(pick.lesson.id, 'b');
  });

  test('starts the next unpassed lesson after the last one was cleared', () => {
    const pick = pickResumeLesson(lessons, [
      { lessonId: 'a', attempts: 1, passed: true, lastPractisedAt: '2026-01-03T00:00:00Z' },
    ]);
    assert.equal(pick.action, 'start');
    assert.equal(pick.lesson.id, 'b');
  });

  test('continues the last lesson when the whole library is passed', () => {
    const pick = pickResumeLesson(lessons, [
      { lessonId: 'a', attempts: 1, passed: true, lastPractisedAt: '2026-01-01T00:00:00Z' },
      { lessonId: 'b', attempts: 1, passed: true, lastPractisedAt: '2026-01-02T00:00:00Z' },
      { lessonId: 'c', attempts: 1, passed: true, lastPractisedAt: '2026-01-03T00:00:00Z' },
    ]);
    assert.equal(pick.action, 'continue');
    assert.equal(pick.lesson.id, 'c');
  });
});

describe('randomized lesson exercise runs', () => {
  const sampleExercises = Array.from({ length: 8 }, (_, i) => ({
    id: `L-TEST-E${i + 1}`,
    text: `exercise ${i + 1}`,
  }));

  test('minimum exercises per lesson threshold is at least 6', () => {
    assert.ok(MIN_EXERCISES_PER_LESSON >= 6);
  });

  test('shuffleExercises returns a full permutation without mutating input', () => {
    const originalIds = sampleExercises.map((e) => e.id);
    let seed = 1;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const shuffled = shuffleExercises(sampleExercises, { random: rng });
    assert.deepEqual(sampleExercises.map((e) => e.id), originalIds, 'input array must not be mutated');
    assert.equal(shuffled.length, sampleExercises.length);
    assert.deepEqual(shuffled.map((e) => e.id).sort(), [...originalIds].sort());
    assert.notDeepEqual(shuffled.map((e) => e.id), originalIds, 'shuffled order should differ from sequential');
  });

  test('shuffleExercises avoids repeating avoidFirstId in slot 0', () => {
    // Force a deterministic RNG that always picks 0, which would leave E1 first without the guard.
    const shuffled = shuffleExercises(sampleExercises, {
      random: () => 0,
      avoidFirstId: sampleExercises[0].id,
    });
    assert.notEqual(shuffled[0].id, sampleExercises[0].id);
    assert.equal(new Set(shuffled.map((e) => e.id)).size, sampleExercises.length);
  });

  test('pickRandomExercise prefers unseen exercises and avoids the current one', () => {
    const picked = pickRandomExercise(sampleExercises, {
      excludeIds: ['L-TEST-E1', 'L-TEST-E2', 'L-TEST-E3', 'L-TEST-E4', 'L-TEST-E5', 'L-TEST-E6', 'L-TEST-E7'],
      avoidId: 'L-TEST-E1',
      random: () => 0.5,
    });
    assert.equal(picked.id, 'L-TEST-E8');

    // When all exercises have been seen, it still avoids repeating the current one.
    const fallback = pickRandomExercise(sampleExercises, {
      excludeIds: sampleExercises.map((e) => e.id),
      avoidId: 'L-TEST-E1',
      random: () => 0,
    });
    assert.notEqual(fallback.id, 'L-TEST-E1');
  });

  test('createLessonRun respects an explicit startExerciseId and shuffles the rest', () => {
    const run = createLessonRun(sampleExercises, {
      startExerciseId: 'L-TEST-E5',
      random: () => 0.3,
    });
    assert.equal(run.index, 0);
    assert.equal(run.queue[0], 'L-TEST-E5');
    assert.equal(run.queue.length, sampleExercises.length);
    assert.equal(new Set(run.queue).size, sampleExercises.length);
  });

  test('createLessonRun on redo avoids immediately repeating the last exercise', () => {
    for (const last of sampleExercises) {
      const run = createLessonRun(sampleExercises, { avoidFirstId: last.id, random: () => 0 });
      assert.notEqual(run.queue[0], last.id);
      assert.equal(run.queue.length, sampleExercises.length);
    }
  });
});
