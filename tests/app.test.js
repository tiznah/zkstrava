import test from 'node:test';
import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { DOMParser } from '@xmldom/xmldom';

// Only the DOM operations used by the import controls are needed for these races.
class Element {
  constructor() {
    this.listeners = new Map();
    this.attributes = new Map();
    this.classes = new Set();
    this.classList = {
      add: (...names) => names.forEach((name) => this.classes.add(name)),
      remove: (...names) => names.forEach((name) => this.classes.delete(name)),
      toggle: (name, active) => active ? this.classes.add(name) : this.classes.delete(name),
    };
    this.textContent = '';
    this.disabled = false;
    this.hidden = false;
  }
  addEventListener(name, handler) {
    const handlers = this.listeners.get(name) || [];
    handlers.push(handler);
    this.listeners.set(name, handlers);
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  replaceChildren(...nodes) { this.textContent = nodes.map((node) => node.textContent).join(''); }
  emit(name, properties = {}) {
    return Promise.all((this.listeners.get(name) || []).map((handler) => handler({ target: this, ...properties })));
  }
}

let appInstance = 0;
async function app(t) {
  const original = new Map(['document', 'fetch', 'DOMParser', 'File'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => {
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const elements = new Map();
  const element = (selector) => {
    if (!elements.has(selector)) elements.set(selector, new Element());
    return elements.get(selector);
  };
  globalThis.document = {
    querySelector: element,
    querySelectorAll: () => [],
    createElement: () => new Element(),
    createTextNode: (textContent) => ({ textContent }),
  };
  globalThis.DOMParser = DOMParser;
  globalThis.File = File;
  let finishSample;
  const pendingSample = new Promise((resolve) => { finishSample = resolve; });
  globalThis.fetch = (url) => {
    assert.equal(url, '/sample-run.tcx');
    return pendingSample;
  };
  await import(`../src/app.js?import-race=${++appInstance}`);
  const sample = await readFile(new URL('../public/sample-run.tcx', import.meta.url), 'utf8');
  return {
    element,
    finishSample: () => finishSample(new Response(sample, { status: 200 })),
  };
}

test('a delayed sample cannot overwrite a subsequently imported run or enable its proof button', async (t) => {
  const { element, finishSample } = await app(t);
  const sampleClick = element('#sample-run').emit('click');
  const actualRun = new File([
    '<TrainingCenterDatabase><Activities><Activity Sport="Running"><Lap><DistanceMeters>3200</DistanceMeters><TotalTimeSeconds>1080</TotalTimeSeconds></Lap></Activity></Activities></TrainingCenterDatabase>',
  ], 'Evening run.tcx', { type: 'application/xml' });
  element('#run-file').files = [actualRun];
  await element('#run-file').emit('change');
  finishSample();
  await sampleClick;

  assert.equal(element('#file-name').textContent, 'Evening run.tcx');
  assert.equal(element('#file-details').textContent, '3.2 km · 18 min · TCX · Only visible here. Origin unverified.');
  assert.equal(element('#run-summary').hidden, false);
  assert.equal(element('#dropzone').hidden, true);
  assert.equal(element('#generate-proof').disabled, true);
  assert.equal(element('#create-status').textContent, 'This run does not reach this goal. Choose a shorter distance.');
});

test('removing a run invalidates a pending sample and keeps the import empty', async (t) => {
  const { element, finishSample } = await app(t);
  const sampleClick = element('#sample-run').emit('click');
  await element('#remove-run').emit('click');
  finishSample();
  await sampleClick;

  assert.equal(element('#file-name').textContent, '');
  assert.equal(element('#file-details').textContent, '');
  assert.equal(element('#run-summary').hidden, true);
  assert.equal(element('#dropzone').hidden, false);
  assert.equal(element('#generate-proof').disabled, true);
  assert.equal(element('#create-status').textContent, 'Import a run to get started.');
});
