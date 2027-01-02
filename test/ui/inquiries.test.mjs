import test from 'node:test';
import assert from 'node:assert/strict';

import { UiApiError } from '../../src/api/client.ts';
import { mountApp } from '../../src/app.ts';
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

  dispatch(type, event = {}) {
    for (const handler of this.listeners.get(type) ?? []) handler(event);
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
  setProperty() {}

  removeProperty() {}
}

function findElement(root, predicate) {
  if (predicate(root)) return root;
  for (const child of root.children ?? []) {
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return null;
}

function findElements(root, predicate, result = []) {
  if (predicate(root)) result.push(root);
  for (const child of root.children ?? []) findElements(child, predicate, result);
  return result;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

async function openCheckout(t, { mode = 'inquiry', createInquiry = async () => inquiryOutcome() } = {}) {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const storage = {
    values: new Map(),
    getItem(key) { return this.values.get(key) ?? null; },
    setItem(key, value) { this.values.set(key, value); },
    removeItem(key) { this.values.delete(key); },
  };
  globalThis.window = {
    innerHeight: 800,
    sessionStorage: storage,
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = {
    documentElement: { style: new FakeStyle() },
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
  const calls = { checkoutMode: 0, inquiries: [], orders: 0 };
  const api = {
    getCatalog: async () => ({ products: [product], language: 'ru' }),
    getCart: async () => cart,
    addToCart: async () => cart,
    getCheckoutMode: async () => {
      calls.checkoutMode += 1;
      return { mode };
    },
    createInquiry: async (input) => {
      calls.inquiries.push(input);
      return createInquiry(input);
    },
    createOrder: async () => {
      calls.orders += 1;
      throw new Error('Order endpoint must not be used by inquiry checkout.');
    },
  };
  const root = new FakeElement('main');
  const stop = mountApp({ root, api, locale: 'ru' });
  t.after(() => {
    stop();
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  });

  await tick();
  findElement(root, (node) => node.className?.includes('product-card')).click();
  findElement(root, (node) => node.dataset?.orderButton === 'true').click();
  await tick();
  const dialog = findElement(root, (node) => node.className?.includes('added-dialog'));
  dialog.children[1].children[1].click();
  await tick();
  findElement(root, (node) => node.className?.includes('checkout-entry')).click();
  await tick();

  return { api, calls, root, storage };
}

function inquiryOutcome(overrides = {}) {
  return {
    inquiry_id: 'inquiry-1',
    status: 'open',
    items: [{
      product_id: 'product-1',
      name: 'Dress',
      attributes: {},
      quantity: 1,
      unit_price_kzt: 100,
      line_total_kzt: 100,
    }],
    total_kzt: 100,
    submission_id: 'submission-1',
    replayed: false,
    publication: {
      publication_state: 'delivered',
      customer_control_state: 'delivered',
      administrator_notifications: {
        attempted: 1,
        delivered: 1,
        failed: 0,
        unknown: 0,
        skipped: 0,
      },
    },
    ...overrides,
  };
}

function submitInquiry(root) {
  const form = findElement(root, (node) => node.className?.includes('checkout-form'));
  form.dispatch('submit', { preventDefault() {} });
}

test('inquiry mode is fetched before checkout and omits standard order fields', async (t) => {
  const app = await openCheckout(t);

  assert.equal(app.calls.checkoutMode, 1);
  assert.match(app.root.textContent, new RegExp(messages.ru.inquiryDisclosure, 'u'));
  assert.match(app.root.textContent, new RegExp(messages.ru.inquiryRelayDisclosure, 'u'));
  assert.equal(
    findElements(app.root, (node) => ['input', 'textarea', 'select', 'fieldset'].includes(node.tagName)).length,
    0,
  );
  assert.equal(findElement(app.root, (node) => node.className?.includes('checkout-submit')).textContent, messages.ru.submitInquiry);
});

test('inquiry retry reuses its submission ID and confirms a saved but unpublished inquiry', async (t) => {
  let attempts = 0;
  const app = await openCheckout(t, {
    createInquiry: async (input) => {
      attempts += 1;
      if (attempts === 1) throw new Error('temporary connection failure');
      return inquiryOutcome({
        submission_id: input.submission_id,
        publication: {
          publication_state: 'failed',
          customer_control_state: 'delivered',
          administrator_notifications: {
            attempted: 1,
            delivered: 0,
            failed: 1,
            unknown: 0,
            skipped: 0,
          },
        },
      });
    },
  });

  submitInquiry(app.root);
  await tick();
  const firstSubmissionId = app.calls.inquiries[0].submission_id;
  assert.match(app.root.textContent, new RegExp(messages.ru.inquiryUncertain, 'u'));
  assert.equal(app.storage.getItem('micromoda.pending-inquiry.submission-id'), firstSubmissionId);

  submitInquiry(app.root);
  await tick();
  assert.equal(app.calls.inquiries[1].submission_id, firstSubmissionId);
  assert.equal(app.calls.orders, 0);
  assert.match(app.root.textContent, new RegExp(messages.ru.inquirySavedControl, 'u'));
  assert.match(app.root.textContent, new RegExp(messages.ru.inquiryAdminDelayed, 'u'));
  assert.equal(app.storage.getItem('micromoda.pending-inquiry.submission-id'), null);
});

test('active inquiry errors keep the customer in inquiry checkout without creating an order', async (t) => {
  const app = await openCheckout(t, {
    createInquiry: async () => {
      throw new UiApiError({ code: 'ACTIVE_INQUIRY', description: 'Active inquiry exists.' });
    },
  });

  submitInquiry(app.root);
  await tick();

  assert.match(app.root.textContent, new RegExp(messages.ru.activeInquiry, 'u'));
  assert.equal(app.calls.orders, 0);
  assert.equal(findElement(app.root, (node) => node.className?.includes('checkout-submit')) !== null, true);
});

test('order mode continues to render the existing phone and fulfilment fields', async (t) => {
  const app = await openCheckout(t, { mode: 'order' });

  const controls = findElements(
    app.root,
    (node) => ['input', 'textarea'].includes(node.tagName),
  );
  assert.ok(controls.some((node) => node.name === 'phone'));
  assert.ok(controls.some((node) => node.name === 'phoneConsentConfirmed'));
  assert.equal(findElement(app.root, (node) => node.className?.includes('inquiry-disclosure')), null);
});
