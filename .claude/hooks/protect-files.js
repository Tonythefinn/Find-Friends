#!/usr/bin/env node
// PreToolUse: estää suorat muokkaukset tiedostoihin, joita ei pidä käsin muokata.
let raw = '';
process.stdin.on('data', (c) => (raw += c)).on('end', () => {
  let file = '';
  try { file = JSON.parse(raw).tool_input?.file_path || ''; } catch { process.exit(0); }
  const name = file.split(/[\\/]/).pop();
  const rules = [
    [/^\.env(\..*)?$/, 'ympäristömuuttujat ja salaisuudet asetetaan Renderin tai koneen asetuksissa, ei tiedostoon'],
    [/\.db(-shm|-wal)?$/, 'tietokannassa on käyttäjien henkilötietoja – muuta dataa koodin kautta'],
    [/^package-lock\.json$/, 'lukitustiedosto päivitetään vain komennolla npm install'],
  ];
  if (/[\\/]uploads[\\/]/.test(file) && name !== '.gitkeep') {
    console.error(`Estetty: ${file} – uploads/ sisältää käyttäjien lataamia kuvia.`);
    process.exit(2);
  }
  for (const [re, why] of rules) {
    if (re.test(name)) { console.error(`Estetty: ${name} – ${why}.`); process.exit(2); }
  }
  process.exit(0);
});
