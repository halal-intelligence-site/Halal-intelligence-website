const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const api = require('../assets/main.js');
const fixture = () => api.normalizeRecord({name: 'Synthetic Body', country: 'India',
  accs: ['Authority A', 'Authority B'], scopes: ['Food', 'Cosmetics'], status: 'Suspended',
  evidence: 'https://authority.example/record/1', lastVerified: '2026-12-25',
  reviewStatus: 'approved', reviewedBy: 'Local test reviewer'});

class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.events = {}; this.value = ''; }
  set textContent(value) { this.children = []; this.text = String(value); }
  get textContent() { return (this.text || '') + this.children.map(x => x.textContent).join(''); }
  set innerHTML(value) { throw new Error('Untrusted HTML insertion'); }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren() { this.children = []; this.text = ''; }
  setAttribute(key, value) { this.attrs[key] = value; }
  addEventListener(type, listener) { this.events[type] = listener; }
}
function documentFixture() {
  const selectors = ['filter-country', 'filter-body', 'filter-status', 'filter-scope',
    'filter-query', 'results', 'directory-message', 'review-notice', 'retry-loading'];
  const elements = Object.fromEntries(selectors.map(id => ['#' + id, new Element(id)]));
  return {elements, querySelector: id => elements[id], createElement: tag => new Element(tag),
    createTextNode: content => { const n = new Element('#text'); n.textContent = content; return n; }};
}

test('reads the importer arrays and legacy singular fields', () => {
  assert.deepEqual(fixture().accs, ['Authority A', 'Authority B']);
  const legacy = api.normalizeRecord({accreditation_body: 'A', scope: 'Food'});
  assert.deepEqual(legacy.accs, ['A']); assert.deepEqual(legacy.scopes, ['Food']);
  assert.equal(legacy.status, 'Unknown');
});
test('country filter excludes unknown and different countries', () => {
  const a = fixture(), unknown = {...a, country: ''}, b = {...a, country: 'Indonesia'};
  assert.deepEqual(api.filterRecords([a, unknown, b], {country: 'india'}), [a]);
});
test('filters every authority and scope and preserves suspended status', () => {
  const a = fixture();
  assert.equal(api.filterRecords([a], {body: 'Authority B', scope: 'Cosmetics', status: 'Suspended'}).length, 1);
  assert.equal(api.filterRecords([a], {status: 'Accredited'}).length, 0);
  assert.equal(api.filterRecords([a], {query: 'synthetic body'}).length, 1);
});
test('review gate requires evidence and explicit review metadata', () => {
  assert.equal(api.isReviewedRecord(fixture()), true);
  for (const patch of [{reviewStatus: undefined}, {reviewedBy: ''}, {evidence: 'javascript:alert(1)'},
    {lastVerified: '2026-02-30'}, {country: ''}, {scopes: []}, {accs: []}]) {
    assert.equal(api.isReviewedRecord({...fixture(), ...patch}), false);
  }
});
test('URL and calendar checks reject executable links and invalid dates', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd',
    'https://user:password@example.com/']) assert.equal(api.safeUrl(url), '');
  assert.equal(api.validDate('2024-02-29'), true);
  assert.equal(api.validDate('2026-02-29'), false);
});
test('dataset failures remain distinct from a valid empty list', async () => {
  await assert.rejects(api.loadDataset(async () => ({ok: false, status: 503})), /503/);
  await assert.rejects(api.loadDataset(async () => ({ok: true, json: async () => ({error: 'bad'})})), /invalid/);
  await assert.rejects(api.loadDataset(async () => ({ok: true, json: async () => {throw new SyntaxError('bad JSON');}})), /JSON/);
  assert.deepEqual(await api.loadDataset(async () => ({ok: true, json: async () => []})), []);
});
test('renders imported strings as text and provides authority evidence links', () => {
  const doc = documentFixture(), r = {...fixture(), name: '<img src=x onerror=alert(1)>'};
  api.renderList([r], doc.elements['#results'], doc);
  assert.match(doc.elements['#results'].textContent, /<img src=x onerror=alert\(1\)>/);
  assert.match(doc.elements['#results'].textContent, /Authority A, Authority B/);
  assert.match(doc.elements['#results'].textContent, /Food, Cosmetics/);
  const links = doc.elements['#results'].children[0].children.flatMap(x => x.children).filter(x => x.tagName === 'a');
  assert.equal(links[0].href, fixture().evidence);
  assert.equal(links[0].rel, 'noopener noreferrer');
});
test('initialization shows a persistent error and retry recovers', async () => {
  const doc = documentFixture(); let attempts = 0;
  await api.init(doc, async () => ++attempts === 1 ? {ok: false, status: 503} :
    {ok: true, json: async () => [fixture()]});
  assert.equal(doc.elements['#directory-message'].attrs.role, 'alert');
  assert.equal(doc.elements['#retry-loading'].hidden, false);
  await doc.elements['#retry-loading'].events.click();
  assert.equal(doc.elements['#directory-message'].attrs.role, 'status');
  assert.equal(doc.elements['#retry-loading'].hidden, true);
  assert.match(doc.elements['#directory-message'].textContent, /1 reviewed record/);
  doc.elements['#filter-query'].value = 'no matching body';
  doc.elements['#filter-query'].events.input();
  assert.match(doc.elements['#directory-message'].textContent, /No reviewed records match/);
});
test('current unreviewed parser outputs cannot become accredited HCB results', async () => {
  const rows = JSON.parse(fs.readFileSync(require.resolve('../data/index.json'), 'utf8'));
  assert.equal(rows.filter(api.isReviewedRecord).length, 0);
  const doc = documentFixture();
  await api.init(doc, async () => ({ok: true, json: async () => rows}));
  assert.equal(doc.elements['#results'].children.length, 0);
  assert.match(doc.elements['#directory-message'].textContent, /No reviewed HCB records/);
  assert.match(doc.elements['#review-notice'].textContent, /does not establish non-recognition/);
});
