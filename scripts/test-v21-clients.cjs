const fs = require('fs'),
  assert = require('node:assert/strict'),
  Module = require('module'),
  ts = require('typescript'),
  Y = require('yjs');
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9, esModuleInterop: true } })
      .outputText,
    f,
  );
let now = 0,
  seq = 0,
  timers = new Map(),
  requests = [],
  server = new Y.Doc(),
  rev = 1;
server.getMap('meta').set('tabsVersion', 1);
server.getArray('tabs').push([{ id: 'a', title: 'A' }]);
const realNow = Date.now;
Date.now = () => now;
global.setTimeout = (fn, ms) => {
  const id = ++seq;
  timers.set(id, { fn, at: now + ms });
  return id;
};
global.clearTimeout = id => timers.delete(id);
const disk = new Map();
global.localStorage = {
  getItem: k => disk.get(k) || null,
  setItem: (k, v) => disk.set(k, v),
  removeItem: k => disk.delete(k),
};
const orig = Module._load;
Module._load = function (name) {
  if (name === './panel-types')
    return {
      panelRequest: async (url, method, body) => {
        requests.push({ url, method, body });
        if (method === 'PUT') {
          if (body.update) {
            Y.applyUpdate(server, Buffer.from(body.update, 'base64'));
            rev++;
          }
          return { ok: true };
        }
        return {
          state: Buffer.from(Y.encodeStateAsUpdate(server)).toString('base64'),
          epoch: 1,
          revision: rev,
          comments: [],
          presence: [],
          needsTabUpgrade: false,
        };
      },
    };
  return orig.apply(this, arguments);
};
async function advance(ms) {
  const until = now + ms;
  while (true) {
    const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
    if (!next || next[1].at > until) break;
    now = next[1].at;
    timers.delete(next[0]);
    next[1].fn();
    for (let i = 0; i < 12; i++) await Promise.resolve();
  }
  now = until;
}
(async () => {
  const d = require('../app/document-drafts.ts');
  const bytes = Uint8Array.from([0, 1, 2, 250, 255]);
  assert.deepEqual([...d.from64(d.bytes64(bytes))], [...bytes]);
  const doc = new Y.Doc();
  doc.getText('test').insert(0, 'Hej');
  const copy = new Y.Doc();
  Y.applyUpdate(copy, d.from64(d.bytes64(Y.encodeStateAsUpdate(doc))));
  assert.equal(copy.getText('test').toString(), 'Hej');
  const { pageGap } = require('../app/document-pagination.ts');
  assert.equal(pageGap(80, 80, 1122, 80, 20), 0);
  assert.ok(pageGap(80, 80, 1122, 1030, 25) > 0);
  assert.ok(pageGap(80, 80, 1122, 1150, 20) > 0);
  assert.equal(pageGap(80, 80, 1122, 1226, 20), 0);
  const { pageSettings, pageGeometry } = require('../app/document-page-settings.ts');
  let settings = pageSettings({ top: 0, bottom: 0, header: 'Hej', footer: 'Fot', pageNumbers: true });
  assert.equal(settings.header, 'Hej');
  assert.equal(pageGeometry(settings).contentHeight, 267);
  console.log('PASS V21 clients: Yjs base64 round trip, page boundaries and header/footer geometry');
})()
  .catch(e => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    Date.now = realNow;
  });
