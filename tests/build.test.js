import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../build.mjs';

test('build produces a single self-contained HTML file', () => {
  const html = build();
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /id="usr"/);
  assert.match(html, /id="m"/);
  assert.match(html, /function news\b/);
  assert.match(html, /function R\b/);
  assert.match(html, /function setUser\b/);
  assert.match(html, /<\/html>\s*$/);
});

test('build leaves no ESM syntax or placeholders behind', () => {
  const html = build();
  assert.doesNotMatch(html, /^\s*export\s/m);
  assert.doesNotMatch(html, /^\s*import\s/m);
  assert.doesNotMatch(html, /__STYLES__|__SCRIPT__/);
});

test('build inlines the stylesheet and script', () => {
  const html = build();
  assert.match(html, /--p:#0b6e8a/);   // style content present
  assert.match(html, /NEWS2 ≈ /);      // script content present
  assert.equal((html.match(/<script>/g) || []).length, 1);
});
