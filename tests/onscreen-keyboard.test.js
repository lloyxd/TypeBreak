import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  isKeyboardVisible,
  KEYBOARD_VISIBLE_KEY,
  WRONG_FLASH_MS,
  PRESSED_FLASH_MS,
  createOnscreenKeyboard,
} from '../web/ui/onscreen-keyboard.js';

async function withFakeDom(fn) {
  class FakeNode {
    constructor() {
      this.children = [];
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName) {
      super();
      this.tagName = tagName.toUpperCase();
      this._classes = new Set();
      this.attrs = new Map();
      this.style = {};
      this.dataset = {};
      this.listeners = new Map();
      this.offsetWidth = 100;
      this.classList = {
        add: (...names) => names.forEach((n) => this._classes.add(n)),
        remove: (...names) => names.forEach((n) => this._classes.delete(n)),
        contains: (name) => this._classes.has(name),
        toggle: (name, force) => {
          const on = force === undefined ? !this._classes.has(name) : Boolean(force);
          if (on) this._classes.add(name);
          else this._classes.delete(name);
          return on;
        },
      };
    }
    get className() {
      return [...this._classes].join(' ');
    }
    set className(value) {
      this._classes = new Set(String(value).split(/\s+/).filter(Boolean));
    }
    setAttribute(key, value) {
      this.attrs.set(key, String(value));
    }
    getAttribute(key) {
      return this.attrs.get(key) ?? null;
    }
    addEventListener(type, listener) {
      this.listeners.set(type, listener);
    }
    get textContent() {
      return this.children.map((c) => (typeof c.text === 'string' ? c.text : c.textContent)).join('');
    }
  }

  class FakeText extends FakeNode {
    constructor(text) {
      super();
      this.text = text;
    }
  }

  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (tag) => new FakeElement(tag),
    createTextNode: (text) => new FakeText(text),
  };

  try {
    return await fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

function findKey(board, label) {
  for (const row of board.children) {
    for (const keyEl of row.children) {
      if (keyEl.textContent === label) return keyEl;
    }
  }
  return null;
}

describe('on-screen keyboard preference', () => {
  test('defaults to on when nothing has been stored', () => {
    assert.equal(isKeyboardVisible(), true);
  });

  test('the storage key is stable so Practice and Learn share it', () => {
    assert.equal(KEYBOARD_VISIBLE_KEY, 'typebreak-keyboard-visible');
  });
});

describe('on-screen keyboard layout', () => {
  test('omits the number row while keeping letter, punctuation, and space rows', async () => {
    await withFakeDom(() => {
      const kb = createOnscreenKeyboard();
      const board = kb.wrap.children[0];
      assert.equal(board.children.length, 4);
      for (const digit of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']) {
        assert.equal(findKey(board, digit), null, `digit ${digit} should not be rendered`);
      }
      assert.ok(findKey(board, 'q'));
      assert.ok(findKey(board, 'a'));
      assert.ok(findKey(board, 'z'));
      assert.ok(findKey(board, 'space'));
    });
  });
});

describe('on-screen keyboard wrong-key flash feedback', () => {
  test('flashes the board and pressed key red when an incorrect key is pressed, then clears', async () => {
    await withFakeDom(async () => {
      const kb = createOnscreenKeyboard();
      const board = kb.wrap.children[0];
      const segments = [{ state: 'current', text: 'n' }];

      kb.paint(segments, 'x', { correct: false });

      const keyX = findKey(board, 'x');
      const keyN = findKey(board, 'n');
      assert.equal(board.classList.contains('is-wrong'), true);
      assert.equal(keyX.classList.contains('wrong'), true);
      assert.equal(keyX.classList.contains('pressed'), false);
      assert.equal(keyN.classList.contains('active'), true);

      await new Promise((resolve) => setTimeout(resolve, WRONG_FLASH_MS + 40));

      assert.equal(board.classList.contains('is-wrong'), false);
      assert.equal(keyX.classList.contains('wrong'), false);
    });
  });

  test('flashes the keyboard red even for unmapped wrong keys and maps shifted keys', async () => {
    await withFakeDom(async () => {
      const kb = createOnscreenKeyboard();
      const board = kb.wrap.children[0];
      const segments = [{ state: 'current', text: 'a' }];

      kb.paint(segments, '?', { correct: false });
      assert.equal(board.classList.contains('is-wrong'), true);
      assert.equal(findKey(board, '/').classList.contains('wrong'), true);

      kb.paint(segments, '1', { correct: false });
      assert.equal(board.classList.contains('is-wrong'), true);
      assert.equal(findKey(board, '/').classList.contains('wrong'), false);

      // Resetting with no pressed key clears immediately.
      kb.paint(segments);
      assert.equal(board.classList.contains('is-wrong'), false);
    });
  });

  test('keeps correct presses green without triggering the red error flash', async () => {
    await withFakeDom(async () => {
      const kb = createOnscreenKeyboard();
      const board = kb.wrap.children[0];
      const segments = [{ state: 'current', text: 'o' }];

      kb.paint(segments, 'n', { correct: true });

      const keyN = findKey(board, 'n');
      assert.equal(board.classList.contains('is-wrong'), false);
      assert.equal(keyN.classList.contains('pressed'), true);
      assert.equal(keyN.classList.contains('wrong'), false);

      await new Promise((resolve) => setTimeout(resolve, PRESSED_FLASH_MS + 40));
      assert.equal(keyN.classList.contains('pressed'), false);
    });
  });

  test('clears the red wrong-key flash immediately when a subsequent correct key is typed', async () => {
    await withFakeDom(() => {
      const kb = createOnscreenKeyboard();
      const board = kb.wrap.children[0];
      const segments = [{ state: 'current', text: 'o' }];

      kb.paint(segments, 'x', { correct: false });
      assert.equal(board.classList.contains('is-wrong'), true);
      assert.equal(findKey(board, 'x').classList.contains('wrong'), true);

      kb.paint([{ state: 'current', text: 'p' }], 'o', { correct: true });
      assert.equal(board.classList.contains('is-wrong'), false);
      assert.equal(findKey(board, 'x').classList.contains('wrong'), false);
      assert.equal(findKey(board, 'o').classList.contains('pressed'), true);
    });
  });
});
