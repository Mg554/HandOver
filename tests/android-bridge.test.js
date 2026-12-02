// android-bridge.test.js — M1: Capacitor build, native print and JSON export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { build } from '../build.mjs';
import { dict } from '../src/i18n.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadBundle({ native = false } = {}){
  const html = readFileSync(join(ROOT, 'HandOver.html'), 'utf8');
  const match = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(match, 'bundle must contain an inline <script>');

  const els = new Map();
  const prints = [], nativePrints = [], writes = [], shares = [], downloads = [], blobs = [], revoked = [];
  const el = () => ({
    innerHTML: '', textContent: '', value: '', style: {}, files: [], open: false, checked: false,
    click(){}, remove(){}, appendChild(){}, setAttribute(){}, focus(){},
    showModal(){ this.open = true; }, close(){ this.open = false; }
  });
  const get = s => els.has(s) ? els.get(s) : (els.set(s, el()), els.get(s));
  const document = {
    documentElement: el(), querySelector: get, getElementById: get,
    createElement(tag){
      const node = el();
      if (tag === 'a') node.click = () => downloads.push({ href: node.href, download: node.download });
      return node;
    },
    head: el(), body: el()
  };
  const store = new Map();
  const window = { scrollTo(){}, print(){ prints.push('browser'); } };
  window.Capacitor = {
    isNativePlatform: () => native,
    Plugins: {
      Filesystem: { async writeFile(options){ writes.push(options); return { uri: 'content://fake/' + options.path }; } },
      Share: { async share(options){ shares.push(options); return {}; } }
    }
  };
  const sandbox = {
    document, window, Blob,
    URL: { createObjectURL(blob){ blobs.push(blob); return 'blob:fake'; }, revokeObjectURL(uri){ revoked.push(uri); } },
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    setTimeout: () => 0,
    clearTimeout: () => {},
    console
  };
  vm.runInNewContext(match[1], sandbox, { filename: 'HandOver.bundle.js' });
  return {
    sandbox, get, prints, nativePrints, writes, shares, downloads, blobs, revoked,
    run: code => vm.runInContext(code, sandbox)
  };
}

test('M1 build emits identical standalone HTML at root and in www', () => {
  const html = build();
  const root = readFileSync(join(ROOT, 'HandOver.html'), 'utf8');
  const www = readFileSync(join(ROOT, 'www', 'index.html'), 'utf8');
  assert.equal(root, html);
  assert.equal(www, html);
  for (const output of [root, www]){
    assert.doesNotMatch(output, /__SCRIPT__|__STYLES__/);
    assert.doesNotMatch(output, /^\s*import\s/m);
  }
  const ignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  for (const entry of ['www/', 'android/app/build/', 'android/.gradle/', 'android/build/', '*.apk'])
    assert.ok(ignore.split(/\r?\n/).includes(entry), entry);
});

test('M1 pr uses AndroidPrint and retains window.print fallback and page size', () => {
  const ctx = loadBundle();
  ctx.run("pm = 'a5'");
  ctx.sandbox.pr();
  assert.deepEqual(ctx.prints, ['browser']);
  assert.match(ctx.get('pg').textContent, /A5/);
  ctx.sandbox.window.AndroidPrint = { printPage(name){ ctx.nativePrints.push(name); } };
  ctx.run("pm = 'a4'");
  ctx.sandbox.pr();
  assert.deepEqual(ctx.nativePrints, ['Bedside-Handover-A4']);
  assert.deepEqual(ctx.prints, ['browser'], 'native path does not also invoke window.print');
  assert.match(ctx.get('pg').textContent, /A4/);
  assert.equal(ctx.run("S.log[0].k"), 'log.print');
});

test('M1 native export writes CACHE JSON and shares its file URI', async () => {
  const ctx = loadBundle({ native: true });
  ctx.run("S.pts = [mk({ bed: 'FAKE-M1', name: 'Fake Patient' })]");
  await ctx.sandbox.exp();
  assert.equal(ctx.writes.length, 1);
  assert.match(ctx.writes[0].path, /^handover-backup-\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(ctx.writes[0].directory, 'CACHE');
  assert.equal(ctx.writes[0].encoding, 'utf8');
  assert.equal(JSON.parse(ctx.writes[0].data).pts[0].bed, 'FAKE-M1');
  assert.equal(ctx.shares.length, 1);
  assert.deepEqual(Array.from(ctx.shares[0].files), ['content://fake/' + ctx.writes[0].path]);
  assert.equal(ctx.downloads.length, 0, 'native path does not create a browser download');

  const bad = loadBundle({ native: true });
  bad.sandbox.window.Capacitor.Plugins.Filesystem.writeFile = async () => { throw new Error('fake write failure'); };
  await bad.sandbox.exp();
  assert.equal(bad.get('#toast').textContent, dict.ar['pts.exportNativeBad']);
  assert.equal(bad.shares.length, 0);
});

test('M1 browser export keeps blob download when Capacitor is not native', async () => {
  const ctx = loadBundle({ native: false });
  await ctx.sandbox.exp();
  assert.equal(ctx.downloads.length, 1);
  assert.match(ctx.downloads[0].download, /^handover-backup-.*\.json$/);
  assert.equal(ctx.downloads[0].href, 'blob:fake');
  assert.equal(ctx.blobs.length, 1);
  assert.equal(ctx.blobs[0].type, 'application/json');
  assert.deepEqual(ctx.revoked, ['blob:fake']);
  assert.equal(ctx.writes.length, 0);
  assert.equal(ctx.shares.length, 0);
});

test('M1 native project has Capacitor config, RTL, file sharing and activity bridges', () => {
  const config = JSON.parse(readFileSync(join(ROOT, 'capacitor.config.json'), 'utf8'));
  assert.equal(config.appId, 'com.hospital.bedsidehandover');
  assert.equal(config.appName, 'Bedside Handover');
  assert.equal(config.webDir, 'www');
  assert.equal(config.bundledWebRuntime, false);
  const manifest = readFileSync(join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:supportsRtl="true"/);
  assert.match(manifest, /FileProvider/);
  assert.ok(existsSync(join(ROOT, 'android', 'app', 'src', 'main', 'res', 'xml', 'file_paths.xml')));
  assert.match(readFileSync(join(ROOT, 'android', 'app', 'src', 'main', 'res', 'xml', 'file_paths.xml'), 'utf8'), /<cache-path/);
  const activity = readFileSync(join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'hospital', 'bedsidehandover', 'MainActivity.java'), 'utf8');
  for (const required of ['addJavascriptInterface(new AndroidPrint(), "AndroidPrint")', '@JavascriptInterface', 'printPage', 'PrintManager', 'createPrintDocumentAdapter', 'runOnUiThread', 'FLAG_KEEP_SCREEN_ON', 'OnBackPressedCallback', "dialog[open]", 'canGoBack'])
    assert.ok(activity.includes(required), required);
});

test('M1 preserves frozen code, handler safety, dependency-free src and i18n parity', () => {
  const css = readFileSync(join(ROOT, 'src', 'styles.css'), 'utf8');
  assert.equal(createHash('sha256').update(css).digest('hex').slice(0, 16), '37cfb016cd90a210');
  const ui = readFileSync(join(ROOT, 'src', 'ui.js'), 'utf8');
  const start = ui.indexOf('function linesHTML(');
  const end = ui.indexOf('\n}', start) + 3; // include the newline used by the frozen hash
  assert.equal(createHash('sha256').update(ui.slice(start, end)).digest('hex').slice(0, 16), 'ad262fee69ec88a6');
  const handlers = [...ui.matchAll(/\bon[a-z]+\s*=\s*"[^"]*"/gi)].map(m => m[0]);
  assert.deepEqual(handlers.filter(h => h.includes('${esc(')), []);
  for (const file of readdirSync(join(ROOT, 'src')).filter(f => f.endsWith('.js')))
    assert.doesNotMatch(readFileSync(join(ROOT, 'src', file), 'utf8'), /^\s*import\s+.*['"]@capacitor\//m, file);
  assert.deepEqual(Object.keys(dict.ar).sort(), Object.keys(dict.en).sort());
  assert.ok(dict.ar['pts.exportNativeBad'] && dict.en['pts.exportNativeBad']);

  const payload = '<img src=x onerror=alert(1)>';
  const ctx = loadBundle();
  ctx.run(`S.pts = [mk({ bed: 'FAKE-HANDLER', name: ${JSON.stringify(payload)}, note: ${JSON.stringify(payload)} })]; go('rep', 0)`);
  const renderedHandlers = [...ctx.get('#m').innerHTML.matchAll(/\son[a-z]+="([^"]*)"/g)].map(m => m[1]);
  assert.ok(renderedHandlers.length > 0);
  renderedHandlers.forEach(h => assert.equal(h.includes('<img'), false, h));
});
