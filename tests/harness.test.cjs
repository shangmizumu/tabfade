'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Shared = require('../shared.js');

test('blacklist mode runs on HTTP(S) domains not in the list', () => {
  const settings = Shared.normalizeSettings({ mode: 'blacklist', siteList: ['example.com'] });
  assert.equal(Shared.shouldRunForUrl('https://mozilla.org/', settings), true);
  assert.equal(Shared.shouldRunForUrl('https://example.com/', settings), false);
  assert.equal(Shared.shouldRunForUrl('https://docs.example.com/', settings), false);
  assert.equal(Shared.shouldRunForUrl('https://notexample.com/', settings), true);
});

test('whitelist mode runs only on listed domains and fails closed when empty', () => {
  const settings = Shared.normalizeSettings({ mode: 'whitelist', siteList: ['docs.example.com'] });
  assert.equal(Shared.shouldRunForUrl('https://docs.example.com/a', settings), true);
  assert.equal(Shared.shouldRunForUrl('https://example.com/', settings), false);
  assert.equal(Shared.shouldRunForUrl('https://sub.docs.example.com/', settings), true);
  const empty = Shared.normalizeSettings({ mode: 'whitelist', siteList: [] });
  assert.equal(Shared.shouldRunForUrl('https://example.com/', empty), false);
});

test('non-web schemes never run', () => {
  const settings = Shared.normalizeSettings({ mode: 'blacklist', siteList: [] });
  assert.equal(Shared.shouldRunForUrl('about:config', settings), false);
  assert.equal(Shared.shouldRunForUrl('moz-extension://abc/options.html', settings), false);
  assert.equal(Shared.shouldRunForUrl('file:///tmp/page.html', settings), false);
});

test('domain rules accept URLs, wildcards, comments, and remove duplicates', () => {
  const rules = Shared.normalizeDomainRules([
    'https://example.com/path?q=1',
    '*.example.org',
    '# comment',
    'EXAMPLE.COM',
    'bad domain'
  ]);
  assert.deepEqual(rules, ['example.com', 'example.org']);
});

test('easing parser accepts presets and valid cubic-bezier, rejects invalid x coordinates', () => {
  assert.deepEqual(Shared.parseEasing('ease-out'), [0, 0, 0.58, 1]);
  assert.deepEqual(Shared.parseEasing('cubic-bezier(0.22, 1, 0.36, 1)'), [0.22, 1, 0.36, 1]);
  assert.equal(Shared.parseEasing('cubic-bezier(1.2, 0, 0.3, 1)'), null);
  assert.equal(Shared.parseEasing('spring(1, 2, 3)'), null);
});

test('cubic bezier starts at zero, ends at one, and is monotonic for ease-out', () => {
  const points = Shared.parseEasing('ease-out');
  const values = Array.from({ length: 11 }, (_, i) => Shared.cubicBezierAt(i / 10, points));
  assert.ok(Math.abs(values[0]) < 1e-6);
  assert.ok(Math.abs(values[10] - 1) < 1e-6);
  for (let i = 1; i < values.length; i += 1) assert.ok(values[i] >= values[i - 1]);
});

test('settings normalization clamps values and selects a safe animation fallback', () => {
  const normalized = Shared.normalizeSettings({
    durationMs: 9999,
    initialOpacity: 0.1,
    blurPx: -5,
    wipeAngleDeg: 500,
    animation: 'untrusted-value',
    easing: 'not-a-curve',
    normalSampleFps: -20,
    performanceSampleFps: 999
  });
  assert.equal(normalized.durationMs, 1500);
  assert.equal(normalized.initialOpacity, 0.4);
  assert.equal(normalized.blurPx, 0);
  assert.equal(normalized.wipeAngleDeg, 360);
  assert.equal(normalized.animation, 'blur');
  assert.equal(normalized.easing, Shared.DEFAULTS.easing);
  assert.equal(normalized.normalSampleFps, 0);
  assert.equal(normalized.performanceSampleFps, 240);
});

test('animation sampling defaults to following the display refresh rate', () => {
  assert.equal(Shared.DEFAULTS.normalSampleFps, 0);
  assert.equal(Shared.DEFAULTS.performanceSampleFps, 30);
  assert.equal(Shared.normalizeSettings({}).normalSampleFps, 0);
});
