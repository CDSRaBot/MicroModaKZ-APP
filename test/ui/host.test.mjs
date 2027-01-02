import test from 'node:test';
import assert from 'node:assert/strict';

import { mountApp } from '../../src/app.ts';
import { createServerlessClient } from '../../src/api/serverless.ts';
import { selectLocale, bindTelegramTheme } from '../../src/host/telegram.ts';
import { messages } from '../../src/i18n/messages.ts';

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.className = '';
    this._text = '';
    this.classList = {
      add: (value) => {
        this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), value])].join(' ');
      },
    };
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.children = [...nodes];
  }

  set innerHTML(_value) {
    this.children = [];
    this._text = '';
  }

  get textContent() {
    return this._text + this.children.map((child) => child.textContent ?? '').join('');
  }

  set textContent(value) {
    this.children = [];
    this._text = String(value);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  addEventListener(type, handler) {
    const handlers = this.listeners.get(type) ?? [];
    handlers.push(handler);
    this.listeners.set(type, handlers);
  }

  click() {
    for (const handler of this.listeners.get('click') ?? []) handler();
  }

  querySelector() {
    return null;
  }

  querySelectorAll() {
    return [];
  }

  showModal() {}

  close() {}
}

class FakeStyle {
  properties = new Map();

  setProperty(name, value) {
    this.properties.set(name, value);
  }

  removeProperty(name) {
    const previous = this.properties.get(name) ?? '';
    this.properties.delete(name);
    return previous;
  }

  getPropertyValue(name) {
    return this.properties.get(name) ?? '';
  }
}

function findElement(root, predicate) {
  if (predicate(root)) return root;
  for (const child of root.children) {
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return null;
}

function createButtonControls() {
  const calls = {
    mainDisabled: 0,
    mainEnabled: 0,
    mainProgressShown: 0,
    mainProgressHidden: 0,
    mainRemoved: [],
    backRemoved: [],
  };
  const mainHandlers = new Set();
  const backHandlers = new Set();

  const MainButton = {
    setText() {},
    show() {},
    hide() {},
    enable() { calls.mainEnabled += 1; },
    disable() { calls.mainDisabled += 1; },
    showProgress() { calls.mainProgressShown += 1; },
    hideProgress() { calls.mainProgressHidden += 1; },
    onClick(handler) { mainHandlers.add(handler); },
    offClick(handler) {
      calls.mainRemoved.push(handler);
      mainHandlers.delete(handler);
    },
    click() {
      for (const handler of mainHandlers) handler();
    },
  };
  const BackButton = {
    show() {},
    hide() {},
    onClick(handler) { backHandlers.add(handler); },
    offClick(handler) {
      calls.backRemoved.push(handler);
      backHandlers.delete(handler);
    },
    click() {
      for (const handler of backHandlers) handler();
    },
  };

  return { MainButton, BackButton, calls, mainHandlers, backHandlers };
}

async function createAppHarness({ addToCart = async () => ({ items: [], total_kzt: 0 }) } = {}) {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const style = new FakeStyle();
  globalThis.window = {
    innerHeight: 800,
    sessionStorage: {
      values: new Map(),
      getItem(key) { return this.values.get(key) ?? null; },
      setItem(key, value) { this.values.set(key, value); },
      removeItem(key) { this.values.delete(key); },
    },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = {
    documentElement: { style },
    createElement: (tagName) => new FakeElement(tagName),
    createTextNode: (text) => ({ textContent: text }),
  };

  const product = {
    id: 'product-1',
    name: 'Dress',
    description: 'A dress',
    images: [],
    price_kzt: 100,
    attributes: {},
    availability: 'in_stock',
    available: true,
  };
  const cart = {
    items: [{ product_id: product.id, quantity: 1, unit_price_kzt: 100, line_total_kzt: 100 }],
    total_kzt: 100,
  };
  const api = {
    getCatalog: async () => ({ products: [product], language: 'ru' }),
    getCart: async () => cart,
    addToCart,
  };
  const hostControls = createButtonControls();
  const host = {
    ...hostControls,
    themeParams: {},
    eventHandlers: new Map(),
    onEvent(type, handler) { this.eventHandlers.set(type, handler); },
    offEvent(type, handler) {
      if (this.eventHandlers.get(type) === handler) this.eventHandlers.delete(type);
    },
  };
  const root = new FakeElement('main');
  const stop = mountApp({ root, api, locale: 'ru', host });
  await new Promise((resolve) => setImmediate(resolve));

  return {
    api,
    cart,
    host,
    hostControls,
    product,
    root,
    style,
    restore() {
      stop();
      globalThis.window = originalWindow;
      globalThis.document = originalDocument;
    },
  };
}

test('locale selection supports known Telegram languages and safely falls back to Russian', () => {
  assert.equal(selectLocale('kk-KZ'), 'kk');
  assert.equal(selectLocale('EN-us'), 'en');
  assert.equal(selectLocale('ru'), 'ru');
  assert.equal(selectLocale('fr-FR'), 'ru');
  assert.equal(selectLocale(undefined), 'ru');
});

test('Telegram theme changes update CSS variables and cleanup removes the listener', () => {
  const properties = new FakeStyle();
  const handlers = new Map();
  const removed = [];
  const host = {
    themeParams: { bg_color: '#111111', text_color: '#eeeeee' },
    onEvent(type, handler) { handlers.set(type, handler); },
    offEvent(type, handler) { removed.push([type, handler]); },
  };

  const cleanup = bindTelegramTheme(host, properties);
  assert.equal(properties.getPropertyValue('--tg-theme-bg-color'), '#111111');
  assert.equal(handlers.has('themeChanged'), true);

  host.themeParams = { bg_color: '#ffffff', button_color: '#0088cc' };
  handlers.get('themeChanged')();
  assert.equal(properties.getPropertyValue('--tg-theme-bg-color'), '#ffffff');
  assert.equal(properties.getPropertyValue('--tg-theme-text-color'), '');
  assert.equal(properties.getPropertyValue('--tg-theme-button-color'), '#0088cc');

  cleanup();
  assert.equal(properties.getPropertyValue('--tg-theme-bg-color'), '');
  assert.equal(removed.length, 1);
  assert.equal(removed[0][0], 'themeChanged');
  assert.equal(removed[0][1], handlers.get('themeChanged'));
});

test('Telegram BackButton returns from detail and unregisters the current host handler', async (t) => {
  const app = await createAppHarness();
  t.after(() => app.restore());
  findElement(app.root, (node) => node.className.includes('product-card')).click();

  assert.ok(findElement(app.root, (node) => node.tagName === 'h1' && node.textContent === app.product.name));
  assert.equal(app.hostControls.backHandlers.size, 1);
  app.hostControls.BackButton.click();

  assert.equal(findElement(app.root, (node) => node.className.includes('product-card')) !== null, true);
  assert.equal(app.hostControls.backHandlers.size, 0);
  assert.equal(app.hostControls.calls.backRemoved.length, 1);
});

test('MainButton adds one item with progress and exposes both explicit next actions', async (t) => {
  let resolveAdd;
  const app = await createAppHarness({
    addToCart: () => new Promise((resolve) => { resolveAdd = resolve; }),
  });
  t.after(() => app.restore());
  findElement(app.root, (node) => node.className.includes('product-card')).click();

  app.hostControls.MainButton.click();
  assert.equal(app.hostControls.calls.mainDisabled, 1);
  assert.equal(app.hostControls.calls.mainProgressShown, 1);
  assert.equal(app.hostControls.mainHandlers.size, 1);

  resolveAdd(app.cart);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.hostControls.calls.mainProgressHidden, 1);
  assert.equal(app.hostControls.calls.mainEnabled, 1);
  const dialog = findElement(app.root, (node) => node.className.includes('added-dialog'));
  assert.deepEqual(dialog.children[1].children.map((button) => button.textContent), [
    messages.ru.continue,
    messages.ru.openCart,
  ]);
  dialog.children[1].children[1].click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.hostControls.mainHandlers.size, 0);
  assert.equal(app.hostControls.calls.mainRemoved.length, 2);
});

test('production API client is unavailable without Telegram identity and bridge', () => {
  assert.equal(createServerlessClient(undefined), null);
  assert.equal(createServerlessClient({ Serverless: { call() {} } }), null);
});
