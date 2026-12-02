import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

function installFakeBrowser(initialHash = '#/practice?time=30') {
  const hashListeners = new Set();
  const view = {
    attrs: new Map(),
    children: [],
    scrollTop: 0,
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
    },
    removeAttribute(k) {
      this.attrs.delete(k);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
    },
  };

  let hash = initialHash;
  const win = {
    location: {
      get hash() {
        return hash;
      },
      set hash(value) {
        const next = value.startsWith('#') ? value : `#${value}`;
        if (next === hash) return;
        hash = next;
        for (const fn of [...hashListeners]) fn();
      },
    },
    history: {
      replaceState(_state, _title, url) {
        hash = url.startsWith('#') ? url : `#${url}`;
      },
    },
    addEventListener(type, fn) {
      if (type === 'hashchange') hashListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'hashchange') hashListeners.delete(fn);
    },
    scrollTo() {},
  };

  const doc = {
    getElementById(id) {
      return id === 'view' ? view : null;
    },
  };

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = win;
  globalThis.document = doc;

  return {
    view,
    restore() {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
    },
  };
}

describe('router cleanup lifecycle', () => {
  test('runs registered cleanup on same-hash navigate, replace, refreshRoute, and route change', async () => {
    const env = installFakeBrowser('#/practice?time=30');
    try {
      const { route, navigate, refreshRoute, startRouter, onRouteCleanup } = await import('../web/router.js');
      let activeListeners = 0;
      let cleanupsRun = 0;

      route('/practice', async () => {
        activeListeners += 1;
        onRouteCleanup(() => {
          activeListeners -= 1;
          cleanupsRun += 1;
        });
        return { tag: 'practice' };
      });
      route('/other', async () => ({ tag: 'other' }));

      startRouter();
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(activeListeners, 1);

      // Same-hash navigate (e.g. Tab restart in Free Practice) must clean up the previous view.
      navigate('/practice?time=30');
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(activeListeners, 1, 'same-hash navigate must not stack listeners');
      assert.equal(cleanupsRun, 1);

      // replace: true must also clean up.
      navigate('/practice?time=30', { replace: true });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(activeListeners, 1);
      assert.equal(cleanupsRun, 2);

      // refreshRoute must also clean up.
      await refreshRoute();
      assert.equal(activeListeners, 1);
      assert.equal(cleanupsRun, 3);

      // Navigating to another route tears down the active listener completely.
      navigate('/other');
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(activeListeners, 0);
      assert.equal(cleanupsRun, 4);

      // Overlapping async navigations must immediately clean up the stale render
      // instead of leaking a second listener onto the page.
      let asyncActive = 0;
      route('/async-race', async ({ onCleanup }) => {
        await new Promise((r) => setTimeout(r, 15));
        asyncActive += 1;
        onCleanup(() => {
          asyncActive -= 1;
        });
        return { tag: 'async-race' };
      });
      navigate('/async-race');
      navigate('/async-race');
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(asyncActive, 1, 'stale async render must be cleaned up immediately');
    } finally {
      env.restore();
    }
  });
});
