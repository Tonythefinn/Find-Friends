# Kohtaamo (Find-Friends)

Sovellus, joka tuo ihmisiä yhteen: swipe-selaus, lähellä olevat, tykkäykset, matchit ja chat. Omistaja kommunikoi suomeksi – vastaa suomeksi ja selkokielellä (omistaja ei ole ohjelmoija).

## Tekniikka
- Node.js ≥ 22.13, Express 4, tietokanta Noden sisäänrakennettu `node:sqlite` (ei natiiveja riippuvuuksia, ei ORM:ää)
- Selainpuoli: `public/` – tavallinen HTML/CSS/JS, **ei frameworkia eikä build-vaihetta**. Pidä se näin.
- Käyttöliittymän tekstit ovat **suomeksi**.
- Julkaisu: Render (`render.yaml`). Ilmaisessa paketissa ei pysyvää levyä.

## Komennot
- `npm test` – rajapintatestit (`node:test`, ~1 s). Aja aina muutosten jälkeen.
- `npm start` – palvelin portissa 3000 (`PORT`).
- `node --check public/app.js` – selainkoodin syntaksitarkistus (sille ei ole testejä).

## Rakenne
- `server.js` – `createApp()`: kaikki reitit, istunnot, swipe/match, chat, SSE (`/api/events`)
- `db.js` – skeema · `seed.js` – demokäyttäjät (`is_demo = 1`, ei salasanaa)
- `test/api.test.js` – testit käynnistävät oman palvelimen väliaikaisella tietokannalla

## Säännöt
- **Älä koskaan commitoi** `kohtaamo.db*`, `uploads/`-kuvia, `.env`-tiedostoja tai `node_modules/`.
- Ikäraja 18+ tarkistetaan palvelimella – älä poista.
- Sijainti näytetään muille vain pyöristettynä etäisyytenä, ei koordinaatteina.
- Kaikki käyttäjän syöttämä teksti escapetaan selaimessa (`esc()`), SQL vain parametreilla.
- Uusi ominaisuus → lisää testi `test/api.test.js`:ään.
- Demoprofiilit eivät saa näyttää oikeilta ihmisiltä tuotannossa (`SEED_DEMO=false`).
- Commitit ja push suoraan `main`-haaraan ovat omistajan hyväksymä käytäntö tässä repossa.
