---
name: julkaisu-tarkistus
description: Tarkistaa, että Kohtaamo on valmis julkaistavaksi (testit, salaisuudet, tietokanta, demoasetukset) ja kirjoittaa muutoslistan. Käynnistetään komennolla /julkaisu-tarkistus.
disable-model-invocation: true
---

# Julkaisua edeltävä tarkistus

Käy läpi jokainen kohta, aja komennot itse ja raportoi lopuksi taulukkona: kohta · ✅/❌ · todiste (komento ja sen tulos lyhyesti).

1. **Testit**: aja `npm test`. Tarkista paluukoodi ja `# fail 0`.
2. **Selainkoodi**: aja `node --check public/app.js`.
3. **Ei salaisuuksia tai henkilötietoja commitoitavana**:
   - `git status --short` ja `git diff --cached --name-only` – ei `.env*`, `*.db*`, `uploads/`-kuvia, `node_modules/`.
   - `git grep -nIE "(api[_-]?key|secret|password)\s*[:=]\s*['\"][^'\"]{8,}"` – ei kovakoodattuja avaimia.
4. **Riippuvuudet**: `npm audit --omit=dev` – raportoi korkeat ja kriittiset.
5. **Render-asetukset** (`render.yaml`):
   - `NODE_ENV=production`
   - Jos sovellus on menossa oikeille käyttäjille: `SEED_DEMO` on `"false"` ja pysyvä levy (`disk`, `DB_FILE`, `UPLOAD_DIR`) on käytössä. Jos ei, kerro selvästi, että data katoaa uudelleenkäynnistyksessä.
6. **Tietoturva**: jos edellisen julkaisun jälkeen on muutettu kirjautumista, istuntoja, latauksia, sijaintia tai viestejä (`git diff <edellinen tagi tai origin/main>..HEAD -- server.js`), käynnistä `security-reviewer`-aliagentti.
7. **Muutoslista**: kirjoita suomeksi, selkokielellä, mitä käyttäjälle näkyvää on muuttunut edellisestä julkaisusta (`git log --oneline origin/main..HEAD` tai viimeisimmät commitit).

Älä pushaa, julkaise tai muuta asetuksia tämän tarkistuksen aikana – kerro vain tulos ja seuraava askel.
