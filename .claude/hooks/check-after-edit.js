#!/usr/bin/env node
// PostToolUse: tarkistaa muokatun tiedoston heti.
//  - public/*.js  → syntaksitarkistus (node --check)
//  - palvelinkoodi tai testit → npm test
// Virheen sattuessa palauttaa koodin 2, jolloin Claude näkee virheen ja korjaa sen.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

let raw = '';
process.stdin.on('data', (c) => (raw += c)).on('end', () => {
  let file = '';
  try { file = JSON.parse(raw).tool_input?.file_path || ''; } catch { process.exit(0); }
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const rel = path.relative(root, path.resolve(root, file)).split(path.sep).join('/');
  if (rel.startsWith('..')) process.exit(0);

  const fail = (title, out) => {
    console.error(`${title}\n${out.split('\n').slice(-40).join('\n')}`);
    process.exit(2);
  };

  if (/^public\/.*\.js$/.test(rel)) {
    const r = spawnSync(process.execPath, ['--check', path.join(root, rel)], { encoding: 'utf8' });
    if (r.status !== 0) fail(`Syntaksivirhe tiedostossa ${rel}:`, r.stderr);
    process.exit(0);
  }

  if (/^(server|db|seed)\.js$/.test(rel) || /^test\/.*\.js$/.test(rel)) {
    const r = spawnSync('npm', ['test', '--silent'], { cwd: root, encoding: 'utf8', timeout: 120000 });
    if (r.status !== 0) fail(`Testit epäonnistuivat muutoksen ${rel} jälkeen:`, (r.stdout || '') + (r.stderr || ''));
  }
  process.exit(0);
});
