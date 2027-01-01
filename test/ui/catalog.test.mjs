import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { catalogDisplayState } from '../../src/app.ts';
import { catalogColumnCount, isWithinImagePrefetchRange } from '../../src/ui/layout.ts';

const styles = await readFile(new URL('../../src/styles.css', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../../src/app.ts', import.meta.url), 'utf8');

test('catalog handles loading, error, empty, and populated request states', () => {
  assert.equal(catalogDisplayState('loading', 6), 'loading');
  assert.equal(catalogDisplayState('error', 6), 'error');
  assert.equal(catalogDisplayState('success', 0), 'empty');
  assert.equal(catalogDisplayState('success', 6), 'populated');
});

test('catalog adapts to two, three, and four columns by viewport width', () => {
  assert.equal(catalogColumnCount(390), 2);
  assert.equal(catalogColumnCount(800), 3);
  assert.equal(catalogColumnCount(1280), 4);
});

test('catalog cards and detail gallery preserve the 3:4 image frame and two-line title', () => {
  assert.match(styles, /\.product-image-frame\s*{[^}]*aspect-ratio:\s*3\s*\/\s*4/s);
  assert.match(styles, /\.detail-image-frame\s*{[^}]*aspect-ratio:\s*3\s*\/\s*4/s);
  assert.match(styles, /\.detail-title\s*{[^}]*-webkit-line-clamp:\s*2/s);
  assert.match(styles, /@media \(min-width: 640px\)[\s\S]{0,160}grid-template-columns:\s*repeat\(3,/);
  assert.match(styles, /@media \(min-width: 1024px\)[\s\S]{0,160}grid-template-columns:\s*repeat\(4,/);
});

test('product content is assigned as text, never interpreted as markup', () => {
  assert.match(appSource, /node\.textContent\s*=\s*value/);
  assert.doesNotMatch(appSource, /\.innerHTML\s*=/);
});

test('image prefetch includes visible images and two viewports ahead only', () => {
  assert.equal(isWithinImagePrefetchRange(200, 800), true);
  assert.equal(isWithinImagePrefetchRange(2400, 800), true);
  assert.equal(isWithinImagePrefetchRange(2401, 800), false);
  assert.equal(isWithinImagePrefetchRange(-801, 800), false);
});
