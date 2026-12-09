/**
 * What happens after an exercise finishes.
 *
 * The prompt is delayed so the summary can land, then a short countdown
 * advances by default. Tab restarts the same lesson; Space skips to the next.
 */

export const PROMPT_DELAY_MS = 2000;
export const REDO_SECONDS = 5;
export const REDO_WINDOW_MS = REDO_SECONDS * 1000;
export const MIN_EXERCISES_PER_LESSON = 6;

/**
 * Fisher-Yates shuffle of a lesson's exercises so repeating a lesson presents
 * a fresh combination instead of the same memorised sequence.
 *
 * When `avoidFirstId` is supplied and the lesson has more than one exercise,
 * the first slot is guaranteed not to repeat `avoidFirstId`.
 */
export function shuffleExercises(exercises, { random = Math.random, avoidFirstId = null } = {}) {
  if (!Array.isArray(exercises) || exercises.length === 0) return [];
  const copy = [...exercises];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1)) % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  if (avoidFirstId && copy.length > 1 && copy[0]?.id === avoidFirstId) {
    const swapIdx = 1 + (Math.floor(random() * (copy.length - 1)) % (copy.length - 1));
    const tmp = copy[0];
    copy[0] = copy[swapIdx];
    copy[swapIdx] = tmp;
  }
  return copy;
}

/**
 * Pick one random exercise from a lesson, preferring unseen exercises and
 * avoiding an immediate repeat of `avoidId` when alternatives exist.
 */
export function pickRandomExercise(exercises, { excludeIds = [], avoidId = null, random = Math.random } = {}) {
  if (!Array.isArray(exercises) || exercises.length === 0) return null;
  if (exercises.length === 1) return exercises[0];

  const excluded = new Set(excludeIds ?? []);
  let pool = exercises.filter((ex) => !excluded.has(ex.id) && ex.id !== avoidId);
  if (!pool.length) pool = exercises.filter((ex) => ex.id !== avoidId);
  if (!pool.length) pool = exercises;

  return pool[Math.floor(random() * pool.length) % pool.length];
}

/**
 * Build a randomized run order of exercise IDs for a lesson.
 *
 * If `startExerciseId` is explicitly requested (e.g. from the lesson detail
 * list), it goes first and the remaining exercises are shuffled behind it.
 * Otherwise the entire lesson is shuffled, avoiding `avoidFirstId` on redo.
 */
export function createLessonRun(exercises, { startExerciseId = null, avoidFirstId = null, random = Math.random } = {}) {
  if (!Array.isArray(exercises) || exercises.length === 0) {
    return { queue: [], index: 0 };
  }
  if (startExerciseId && exercises.some((ex) => ex.id === startExerciseId)) {
    const rest = shuffleExercises(
      exercises.filter((ex) => ex.id !== startExerciseId),
      { random },
    );
    return { queue: [startExerciseId, ...rest.map((ex) => ex.id)], index: 0 };
  }
  const shuffled = shuffleExercises(exercises, { random, avoidFirstId });
  return { queue: shuffled.map((ex) => ex.id), index: 0 };
}

export function decideLessonComplete({
  tabPressed = false,
  spacePressed = false,
  elapsedMs = 0,
  windowMs = REDO_WINDOW_MS,
} = {}) {
  if (tabPressed) return 'restart';
  if (spacePressed) return 'next-lesson';
  if (elapsedMs >= windowMs) return 'next';
  return 'wait';
}

export function nextLessonId(lessons, currentId) {
  if (!Array.isArray(lessons) || lessons.length === 0) return null;
  const index = lessons.findIndex((lesson) => lesson.id === currentId);
  if (index < 0) return lessons[0].id;
  return lessons[(index + 1) % lessons.length].id;
}

export function remainingSeconds(elapsedMs, windowMs = REDO_WINDOW_MS) {
  return Math.max(0, Math.ceil((windowMs - elapsedMs) / 1000));
}

/**
 * Lesson the Learn page's big Start/Continue button should open.
 *
 * Fresh device (or an import with no attempts): first library lesson, Start.
 * Otherwise resume the most recently practised lesson that is not passed.
 * If that one is already passed, take the next unpassed lesson in library order.
 */
export function pickResumeLesson(lessons, progressList = []) {
  if (!Array.isArray(lessons) || lessons.length === 0) return null;

  const byId = new Map((progressList ?? []).map((row) => [row.lessonId, row]));
  const practised = (progressList ?? []).filter((row) => (row.attempts ?? 0) > 0);

  if (practised.length === 0) {
    return { lesson: lessons[0], action: 'start' };
  }

  practised.sort((a, b) => stamp(b.lastPractisedAt) - stamp(a.lastPractisedAt));
  const last = practised[0];
  const lastLesson = lessons.find((lesson) => lesson.id === last.lessonId) ?? lessons[0];

  if (!last.passed) {
    return { lesson: lastLesson, action: 'continue' };
  }

  const lastIndex = lessons.findIndex((lesson) => lesson.id === lastLesson.id);
  const rotated = [...lessons.slice(Math.max(0, lastIndex) + 1), ...lessons.slice(0, Math.max(0, lastIndex) + 1)];
  const nextOpen = rotated.find((lesson) => !byId.get(lesson.id)?.passed);
  if (!nextOpen) {
    return { lesson: lastLesson, action: 'continue' };
  }
  const started = (byId.get(nextOpen.id)?.attempts ?? 0) > 0;
  return { lesson: nextOpen, action: started ? 'continue' : 'start' };
}

function stamp(value) {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}
