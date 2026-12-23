// Demokäyttäjät, jotta sovellusta voi kokeilla heti. Ei salasanaa → näillä ei voi kirjautua.
const PEOPLE = [
  ['Aino', 'nainen', 26, 'Kahvi, kirjat ja pitkät kävelyt merenrannalla. Etsin seuraa museokierroksille!', ['kirjat', 'kahvi', 'museot', 'jooga'], 'treffit'],
  ['Mikko', 'mies', 31, 'Ohjelmoija päivisin, kokki iltaisin. Paras ramen Helsingissä? Kerro!', ['ruoanlaitto', 'pelit', 'pyöräily'], 'suhde'],
  ['Emma', 'nainen', 24, 'Juoksen, laulan kuorossa ja rakastan koiria 🐶', ['juoksu', 'musiikki', 'koirat'], 'ystavia'],
  ['Juho', 'mies', 28, 'Kiipeilyä, festareita ja huonoja vitsejä.', ['kiipeily', 'festarit', 'stand up'], 'treffit'],
  ['Sanni', 'nainen', 30, 'Taiteilija ja kasvisruokien ystävä. Etsin jotain aitoa.', ['taide', 'kasvisruoka', 'matkailu'], 'suhde'],
  ['Leo', 'mies', 25, 'Opiskelen arkkitehtuuria. Saunan jälkeen avantoon!', ['arkkitehtuuri', 'sauna', 'valokuvaus'], 'seuraa'],
  ['Iida', 'nainen', 27, 'Lautapelit, scifi ja hyvä viini 🍷', ['lautapelit', 'scifi', 'viini'], 'treffit'],
  ['Alex', 'muu', 29, 'Muusikko ja kahvilan omistaja. Tule moikkaamaan!', ['musiikki', 'kahvi', 'vinyylit'], 'ystavia'],
  ['Ville', 'mies', 34, 'Isä kahdelle kissalle. Retkeily ja kalastus.', ['retkeily', 'kalastus', 'kissat'], 'suhde'],
  ['Noora', 'nainen', 22, 'Tanssija, aina menossa jonnekin ✨', ['tanssi', 'muoti', 'klubit'], 'seuraa'],
  ['Eero', 'mies', 27, 'Jalkapallo, podcastit ja hyvä burgeri.', ['jalkapallo', 'podcastit', 'ruoka'], 'ystavia'],
  ['Kaisa', 'nainen', 33, 'Lääkäri, matkaillut 40 maassa. Seuraavaksi Japani!', ['matkailu', 'japani', 'uinti'], 'suhde'],
  ['Teemu', 'mies', 23, 'Pelaan, striimaan ja skeittaan.', ['pelit', 'skeittaus', 'anime'], 'treffit'],
  ['Laura', 'nainen', 29, 'Joogaopettaja ja kasvien hullu 🌿', ['jooga', 'kasvit', 'meditaatio'], 'treffit'],
  ['Robin', 'muu', 26, 'Valokuvaaja. Etsin uusia ystäviä uudesta kaupungista.', ['valokuvaus', 'leffat', 'kahvi'], 'ystavia'],
  ['Antti', 'mies', 30, 'Insinööri ja amatöörileipuri. Tuon pullaa ekoille treffeille.', ['leivonta', 'tiede', 'hiihto'], 'suhde'],
  ['Veera', 'nainen', 25, 'Kirjoitan runoja ja juon liikaa teetä.', ['runous', 'tee', 'teatteri'], 'treffit'],
  ['Oskari', 'mies', 36, 'Yrittäjä. Purjehdus ja jazz.', ['purjehdus', 'jazz', 'viini'], 'suhde'],
  ['Milla', 'nainen', 28, 'Kissat > koirat. Väittele kanssani 😼', ['kissat', 'leffat', 'pelit'], 'ystavia'],
  ['Joonas', 'mies', 24, 'Crossfit ja proteiinipannarit.', ['crossfit', 'ruoanlaitto', 'musiikki'], 'treffit'],
  ['Elina', 'nainen', 32, 'Graafinen suunnittelija. Design, punk ja pizzat.', ['design', 'punk', 'pizza'], 'seuraa'],
  ['Sami', 'mies', 29, 'Sairaanhoitaja ja lenkkeilijä. Hymyile 🙂', ['juoksu', 'kokkaus', 'koirat'], 'suhde'],
  ['Pinja', 'nainen', 21, 'Opiskelija, vapaaehtoinen eläinsuojelussa.', ['eläimet', 'vapaaehtoistyö', 'kirjat'], 'ystavia'],
  ['Kim', 'muu', 31, 'Drag-taiteilija ja karaoke-kuningas/tar 🎤', ['karaoke', 'drag', 'tanssi'], 'seuraa'],
];
// Kaupunkien keskipisteet, pieni hajonta
const CITIES = [[60.1699, 24.9384], [60.1699, 24.9384], [60.2055, 24.6559], [61.4978, 23.761], [60.4518, 22.2666]];

function seedDemo(db) {
  if (db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_demo = 1').get().c > 0) return;
  const now = new Date();
  const ins = db.prepare(`INSERT INTO users (name, gender, birthdate, bio, interests, looking_for, interested_in, lat, lng, is_demo, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, 'kaikki', ?, ?, 1, datetime('now', ?))`);
  PEOPLE.forEach(([name, gender, age, bio, interests, looking], i) => {
    const [lat, lng] = CITIES[i % CITIES.length];
    const bd = new Date(now.getFullYear() - age, (i * 5) % 12, 1 + ((i * 7) % 27)).toISOString().slice(0, 10);
    // Deterministinen "satunnainen" hajonta ~0–8 km
    const dLat = (((i * 37) % 17) - 8) / 220, dLng = (((i * 53) % 19) - 9) / 120;
    ins.run(name, gender, bd, bio, JSON.stringify(interests), looking, lat + dLat, lng + dLng, i % 3 === 0 ? '-1 minutes' : `-${(i * 13) % 300 + 10} minutes`);
  });
}

module.exports = { seedDemo };
