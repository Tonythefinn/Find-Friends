# 💞 Kohtaamo

Sovellus, joka tuo ihmisiä yhteen: selaa profiileja pyyhkäisemällä (Tinder-tyyli), katso ketkä ovat lähelläsi ruudukkona (Grindr-tyyli), saa matcheja ja juttele reaaliajassa.

## Ominaisuudet

- **Kirjautuminen kolmella tavalla:** Google-tili, sähköposti + salasana tai oma käyttäjätunnus + salasana
- **Profiili:** nimi, ikä (vain 18+), sukupuoli, ketä etsit, mitä etsit (ystäviä / treffejä / suhdetta / seuraa), esittely, kiinnostukset, enintään 6 kuvaa
- **Selaa:** korttipakka, jota voi vetää (oikealle = tykkää, vasemmalle = ohita, ylös = supertykkäys) tai käyttää nappeja. Kuvia selataan napauttamalla kortin reunoja.
- **Lähellä:** ruudukko lähimmistä ihmisistä etäisyyksineen, vihreä piste = paikalla nyt
- **Tykkäykset:** näet, kuka on tykännyt sinusta, ja voit tykätä takaisin
- **Matchit ja chat:** kun tykkäys on molemminpuolinen, syntyy match ja voitte viestitellä. Viestit tulevat perille heti (Server-Sent Events).
- **Turvallisuus:** estäminen, ilmoittaminen, matchin poisto ja tilin poisto. Muille näytetään vain likimääräinen etäisyys, ei tarkkaa sijaintia. Salasanat tallennetaan scrypt-tiivisteinä, ja istunnot säilytetään httpOnly-evästeissä.
- **Hakuasetukset:** ikähaarukka ja enimmäisetäisyys. Suodatus toimii molempiin suuntiin, eli näet vain ihmiset, joiden hakuehtoihin itsekin sovit.
- **Demokäyttäjät:** 24 valmista profiilia Helsingin, Espoon, Tampereen ja Turun alueelta, jotta sovellusta voi kokeilla heti. Useimmat tykkäävät takaisin ja vastaavat viesteihin. Ne kytketään pois asetuksella `SEED_DEMO=false`.

## Käynnistys

Tarvitaan Node.js 22.13 tai uudempi. Tietokantana on Noden sisäänrakennettu SQLite, joten erillistä tietokantaa ei tarvitse asentaa.

```bash
npm install
npm start
```

Avaa http://localhost:3000.

Testit (7 kpl):

```bash
npm test
```

## Julkaisu verkkoon (Render)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Tonythefinn/find-friends)

1. Paina yllä olevaa nappia ja kirjaudu Renderiin GitHub-tunnuksillasi (ilmainen).
2. Render lukee asetukset tiedostosta `render.yaml`. Kun se kysyy `GOOGLE_CLIENT_ID`-arvoa, jätä kenttä tyhjäksi, jos Google-kirjautumista ei vielä tarvita.
3. Paina **Apply**. Muutaman minuutin päästä sovellus on osoitteessa tyyliin `https://kohtaamo-xxxx.onrender.com`.
4. Jatkossa jokainen GitHubiin tallennettu muutos julkaistaan automaattisesti.

**Ilmaisen paketin rajoitukset:**
- Sovellus menee lepoon 15 minuutin käyttämättömyyden jälkeen, jolloin ensimmäinen avaus kestää noin minuutin.
- Ilmaisessa paketissa ei ole pysyvää levyä. **Käyttäjät, viestit ja kuvat häviävät aina, kun palvelin käynnistyy uudelleen tai julkaistaan uusi versio.** Paketti sopii siis kokeiluun ja esittelyyn.
- Pysyvä tallennus: vaihda Renderissä paketiksi Starter (noin 7 $/kk) ja ota `render.yaml`-tiedostosta käyttöön `disk`-osio sekä muuttujat `DB_FILE` ja `UPLOAD_DIR` (ohjeet ovat tiedoston kommenteissa).

**Google-kirjautuminen julkaistussa versiossa:** lisää Google Cloud Consolessa Render-osoitteesi kohtaan *Authorized JavaScript origins* ja aseta `GOOGLE_CLIENT_ID` Renderin *Environment*-asetuksiin.

## Google-kirjautumisen käyttöönotto

1. Avaa [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → *Create credentials* → *OAuth client ID* → *Web application*.
2. Lisää kohtaan *Authorized JavaScript origins* osoite `http://localhost:3000` (ja myöhemmin oma verkkotunnuksesi).
3. Käynnistä palvelin client ID:n kanssa:

```bash
GOOGLE_CLIENT_ID=123-abc.apps.googleusercontent.com npm start
```

Kirjautumissivulle ilmestyy silloin "Jatka Googlella" -painike. Palvelin tarkistaa Googlen ID-tokenin. Jos samalla sähköpostilla on jo tili, Google-kirjautuminen yhdistetään siihen.

## Asetukset (ympäristömuuttujat)

| Muuttuja | Oletus | Kuvaus |
|---|---|---|
| `PORT` | `3000` | Portti |
| `GOOGLE_CLIENT_ID` | – | Google OAuth -client ID |
| `DB_FILE` | `./kohtaamo.db` | SQLite-tiedosto |
| `SEED_DEMO` | `true` | `false` = ei demokäyttäjiä |
| `UPLOAD_DIR` | `./uploads` | Ladattujen kuvien kansio |
| `NODE_ENV` | – | `production` = eväste vain HTTPS:n yli, luotetaan välityspalvelimeen |

## Rakenne

```
server.js        REST-rajapinta, istunnot, swipe/match-logiikka, chat, SSE
db.js            SQLite-skeema
seed.js          demokäyttäjät
public/          selainsovellus (HTML + CSS + JS, ei build-vaihetta)
test/            rajapintatestit (node:test)
```

## Ennen julkaisua tuotantoon

- HTTPS ja `NODE_ENV=production`
- Kuvat pilvitallennukseen (S3 tai vastaava) ja kuvien moderointi
- Sähköpostin vahvistus ja salasanan palautus (vaatii sähköpostipalvelun)
- Ilmoitusten käsittelynäkymä ylläpidolle
- Tietosuojaseloste ja käyttöehdot (GDPR: sijainti ja seksuaalinen suuntautuminen ovat arkaluonteisia tietoja)
- Useamman palvelininstanssin tapauksessa SSE-viestit Redis pub/subin kautta
