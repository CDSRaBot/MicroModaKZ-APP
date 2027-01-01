import test from 'node:test';
import assert from 'node:assert/strict';

import { observeLazyImages } from '../../src/ui/lazy-images.ts';

test('lazy image observer assigns URLs only as images enter the prefetch margin', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let observerCallback;
  let options;
  const observed = [];
  let disconnected = false;
  const listeners = new Map();
  const fakeWindow = {
    innerHeight: 800,
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
  class ObserverDouble {
    constructor(callback, observerOptions) {
      observerCallback = callback;
      options = observerOptions;
    }
    observe(image) { observed.push(image); }
    unobserve(image) { observed.splice(observed.indexOf(image), 1); }
    disconnect() { disconnected = true; observed.length = 0; }
  }
  const image = {
    dataset: { src: 'https://images.example/item.jpg' },
    src: '',
    removeAttribute(name) {
      if (name === 'data-src') delete this.dataset.src;
    },
  };
  const stop = observeLazyImages({
    querySelectorAll: () => [image],
  }, ObserverDouble);

  assert.equal(image.src, '');
  assert.equal(options.rootMargin, '1600px 0px');
  assert.equal(observed.length, 1);
  fakeWindow.innerHeight = 600;
  listeners.get('resize')();
  assert.equal(options.rootMargin, '1200px 0px');
  assert.equal(observed.length, 1);
  observerCallback([{ isIntersecting: true, target: image }], {
    unobserve(target) { observed.splice(observed.indexOf(target), 1); },
  });
  assert.equal(image.src, 'https://images.example/item.jpg');
  assert.equal(image.dataset.src, undefined);
  assert.equal(observed.length, 0);
  stop();
  assert.equal(disconnected, true);
  assert.equal(listeners.has('resize'), false);
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else delete globalThis.window;
});

test('fallback loader defers distant images and loads them after scrolling nearby', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousObserver = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver');
  const listeners = new Map();
  const fakeWindow = {
    innerHeight: 800,
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
  Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value: undefined });

  const near = {
    dataset: { src: 'https://images.example/near.jpg' },
    src: '',
    top: 900,
    getBoundingClientRect() { return { top: this.top }; },
    removeAttribute(name) { if (name === 'data-src') delete this.dataset.src; },
  };
  const distant = {
    dataset: { src: 'https://images.example/distant.jpg' },
    src: '',
    top: 2500,
    getBoundingClientRect() { return { top: this.top }; },
    removeAttribute(name) { if (name === 'data-src') delete this.dataset.src; },
  };

  try {
    const stop = observeLazyImages({ querySelectorAll: () => [near, distant] });
    assert.equal(near.src, 'https://images.example/near.jpg');
    assert.equal(distant.src, '');
    distant.top = 2300;
    listeners.get('scroll')();
    assert.equal(distant.src, 'https://images.example/distant.jpg');
    stop();
    assert.equal(listeners.has('scroll'), false);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
    if (previousObserver) Object.defineProperty(globalThis, 'IntersectionObserver', previousObserver);
    else delete globalThis.IntersectionObserver;
  }
});
