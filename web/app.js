/**
 * Web app entry point.
 *
 * Boot order matters: the service must be initialised (library fetched, database
 * opened) before any page renders, because pages read progress synchronously.
 * A failure here shows a real message rather than a blank screen.
 */

import { route, setNotFound, startRouter, currentPath, onNavigate } from './router.js';
import { h } from './dom.js';
import { pageHead } from './pages/shared.js';
import { bootService, storageAvailable, storageError } from './core/context.js';
import { createScene } from './ui/scene.js';
import { createEffects } from './ui/effects.js';
import { dashboardPage } from './pages/dashboard.js';
import { lessonsPage, lessonPage } from './pages/lessons.js';
import { practicePage } from './pages/practice.js';
import { progressPage } from './pages/progress.js';
import { adaptivePage } from './pages/adaptive.js';
import { settingsPage } from './pages/settings.js';
import { registerServiceWorker } from './pwa.js';

/** Respect the OS "reduce motion" setting for the scene and the effects. */
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

let effects = null;
let scene = null;

/**
 * The effects layer, created once.
 *
 * The practice page calls this to fire sparkles at the exact character it just
 * typed. It lives at app level rather than in the page because the particle
 * canvas must survive re-renders and sit above every panel.
 */
export function getEffects() {
  return effects;
}

/* ---------------- navigation ---------------- */

function syncPracticeMode(pathname) {
  const pathOnly = pathname.split('?')[0] || '/';
  const isPractice = pathOnly === '/practice';
  document.body.classList.toggle('is-practice', isPractice);
  if (!isPractice) document.body.classList.remove('is-typing');
  scene?.setPaused?.(isPractice);
}

function paintNav(pathname) {
  syncPracticeMode(pathname);
  const nav = document.getElementById('nav');
  if (!nav) return;
  for (const link of nav.querySelectorAll('a')) {
    const target = link.getAttribute('href')?.replace(/^#/, '') ?? '';
    const pathOnly = (pathname.split('?')[0] || '/');
    const active = target === '/' ? pathOnly === '/' : pathOnly === target || pathOnly.startsWith(`${target}/`);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

/** Sidebar summary, refreshed after each navigation so it never goes stale. */
async function refreshSidebar() {
  const { getService } = await import('./core/context.js');
  const service = getService();
  const stats = service.stats();
  const streakEl = document.getElementById('sidebar-streak');
  const accEl = document.getElementById('sidebar-accuracy');
  const saveEl = document.getElementById('sidebar-save');

  if (streakEl) streakEl.textContent = stats.streak.current > 0 ? `🔥 ${stats.streak.current}-day streak` : 'No streak yet';
  if (accEl) accEl.textContent = stats.attempts ? `${stats.accuracy}% accuracy · ${stats.wpm} WPM` : 'No practice yet';
  if (saveEl) {
    saveEl.textContent = storageAvailable() ? 'Saved in this browser' : 'Not saved — storage blocked';
    saveEl.style.color = storageAvailable() ? 'var(--text-faint)' : 'var(--red)';
  }
}

/* ---------------- boot ---------------- */

function fatal(message, error) {
  const view = document.getElementById('view');
  if (!view) return;
  view.replaceChildren(
    pageHead('TypeBreak could not start', null),
    h('div.error-box', { role: 'alert' },
      h('strong', null, message),
      error ? h('p', { style: { margin: '6px 0 0', fontSize: '12.5px' } }, String(error.message ?? error)) : null,
      h('p', { style: { margin: '10px 0 0', fontSize: '12.5px' } },
        'Reload the page to try again. If this keeps happening, check that the lesson library file (data/lessons.json) is reachable.'),
      h('div.btn-row', { style: { marginTop: '12px' } },
        h('button.primary', { onClick: () => window.location.reload() }, 'Reload')),
    ),
  );
}

async function boot() {
  try {
    await bootService();
  } catch (error) {
    console.error(error);
    fatal('The lesson library or local database could not be loaded.', error);
    return;
  }

  // Atmosphere first, so it is painted before any panel appears.
  scene = createScene(document.getElementById('scene'), { reducedMotion });
  effects = createEffects(document.body, { reducedMotion });

  route('/', dashboardPage);
  route('/lessons', lessonsPage);
  route('/lesson/:id', lessonPage);
  route('/practice', practicePage);
  route('/progress', progressPage);
  route('/adaptive', adaptivePage);
  route('/settings', settingsPage);

  setNotFound(() => [
    pageHead('Not found', 'That page does not exist.'),
    h('div.error-box', null, 'Check the address, or use the navigation on the left.'),
  ]);

  paintNav(currentPath());
  onNavigate(({ pathname }) => paintNav(pathname));
  window.addEventListener('hashchange', () => {
    paintNav(currentPath());
    // Pages read progress at render time; the sidebar should follow.
    setTimeout(refreshSidebar, 0);
  });
  window.addEventListener('typebreak:progress-changed', () => {
    setTimeout(refreshSidebar, 0);
  });

  startRouter();
  refreshSidebar();

  if (!storageAvailable()) {
    console.warn('TypeBreak: running without persistent storage', storageError());
  }

  // Save immediately when the page is being hidden, so a refresh mid-session
  // does not lose the last attempt.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      import('./core/context.js').then(({ getService }) => getService().flush());
    }
  });

  registerServiceWorker();
}

/* ---------------- shortcuts ---------------- */

let lastKey = null;
let lastKeyAt = 0;
document.addEventListener('keydown', (event) => {
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLSelectElement ||
    event.target?.isContentEditable
  ) {
    return;
  }
  const activePath = currentPath().split('?')[0] || '/';
  if (activePath === '/practice') return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const now = Date.now();
  if (lastKey === 'g' && now - lastKeyAt < 700) {
    const map = { d: '/', l: '/lessons', t: '/practice', p: '/progress', s: '/settings' };
    if (map[event.key]) {
      window.location.hash = map[event.key];
      lastKey = null;
      return;
    }
  }
  lastKey = event.key;
  lastKeyAt = now;
});

boot();
