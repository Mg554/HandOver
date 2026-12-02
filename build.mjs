// build.mjs — zero-dependency bundler.
// Concatenates the src/ modules (stripping ESM import/export syntax) and inlines
// them, plus the stylesheet, into a single deployable HandOver.html at the repo root.
//
// No IIFE wrapper on purpose: inline HTML handlers reference top-level bindings,
// so the bundle must keep classic-script (global) scope.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, 'src');

// Load order matters: later files depend on earlier ones.
const ORDER = ['i18n.js', 'core.js', 'dom.js', 'store.js', 'ui.js', 'main.js'];

function stripModule(code){
  return code
    .replace(/^\s*import\b[^\n]*$/gm, '')          // drop `import ... from '...'`
    .replace(/^\s*export\s*\{[^}]*\}\s*;?\s*$/gm, '') // drop `export { a, b }`
    .replace(/^\s*export\s+/gm, '');               // drop leading `export `
}

// Parallel tests may read while another build runs; rename only complete files.
function writeAtomic(path, contents){
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, contents);
  renameSync(tmp, path);
}

export function build(){
  const template = readFileSync(join(SRC, 'index.html'), 'utf8');
  const styles = readFileSync(join(SRC, 'styles.css'), 'utf8');
  const script = ORDER
    .map(f => `// ===== src/${f} =====\n` + stripModule(readFileSync(join(SRC, f), 'utf8')))
    .join('\n\n');

  if (/<\/script/i.test(script)) throw new Error('bundle contains a literal </script>');

  const out = template
    .replace('/*__STYLES__*/', () => styles)
    .replace('/*__SCRIPT__*/', () => script);

  writeAtomic(join(ROOT, 'HandOver.html'), out);
  mkdirSync(join(ROOT, 'www'), { recursive: true });
  writeAtomic(join(ROOT, 'www', 'index.html'), out);
  return out;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain){
  const out = build();
  console.log('Built HandOver.html —', out.length, 'bytes');
}
