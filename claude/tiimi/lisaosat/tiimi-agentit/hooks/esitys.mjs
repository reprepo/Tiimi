// Tuotettu tiedostosta yhteinen/esitys.mjs, ei muokata käsin. Päivitys: node tyokalut/lisaosan-esitys.mjs
// Tiimin tila tekstinä: samat sanat tilarivillä, näkymässä "tiimi katso", johtajan seurannassa ja agenttilistan lisäosassa.
// Lisäosalla on tästä kopio. Muutoksen jälkeen: node tyokalut/lisaosan-esitys.mjs
export const MERKKI = { toissa: '●', tausta: '◐', odottaa: '○', tarvitsee: '!', kaatunut: '✗', kaynnistyy: '…', suljettu: '-', valmis: '✓', keskeytynyt: '✗' }
export const NIMI = { toissa: 'töissä', tausta: 'taustatyö', odottaa: 'odottaa', tarvitsee: 'odottaa sinua', kaatunut: 'kaatunut', kaynnistyy: 'käynnistyy', suljettu: 'suljettu', valmis: 'valmis', keskeytynyt: 'keskeytynyt' }
const VARI = { toissa: 32, tarvitsee: 33, kaatunut: 31, keskeytynyt: 31 }

// NO_COLOR poistaa vain värit: lihavointi, himmennys ja valitun rivin käänteiset värit jäävät.
export const vari = (koodi, teksti) => koodi && !(koodi >= 30 && process.env.NO_COLOR) ? `\x1b[${koodi}m${teksti}\x1b[0m` : teksti
export const tilanVari = tila => VARI[tila] ?? 0

// Leveys terminaalin sarakkeina: emoji ja itämaiset merkit vievät kaksi, yhdistyvät merkit eivät yhtään.
const LEVEA = /\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\u{20000}-\u{3fffd}]/u
export const merkinLeveys = m => m < '\u0300' ? 1 : /^[\p{Mn}\p{Me}\u200d]/u.test(m) && m !== '\ufe0f' ? 0 : LEVEA.test(m) ? 2 : 1
export const sarakkeita = teksti => { let n = 0; for (const m of teksti) n += merkinLeveys(m); return n }
export function lyhenna(teksti, leveys) {
  if (sarakkeita(teksti) <= leveys) return teksti
  let ulos = '', tilaa = leveys - 1
  for (const m of teksti) { if ((tilaa -= merkinLeveys(m)) < 0) break; ulos += m }
  return leveys > 0 ? `${ulos}…` : ''
}
/** Lyhentää tai täyttää tekstin tasan leveyteen. */
export const tayta = (teksti, leveys) => { const t = lyhenna(teksti, leveys); return t + ' '.repeat(Math.max(0, leveys - sarakkeita(t))) }
/** Alarivin näppäinohjeet tärkein ensin: ne, jotka eivät mahdu, jäävät lopusta pois kokonaan. */
export function nappainrivi(ohjeet, leveys) {
  const ulos = ohjeet.filter(Boolean)
  while (ulos.length > 1 && sarakkeita(ulos.join(' · ')) > leveys) ulos.pop()
  return ulos.join(' · ')
}
/** Osat [teksti, värikoodi] yhdeksi riviksi, joka mahtuu leveyteen. */
export function lyhennaOsat(osat, leveys) {
  let tilaa = leveys, ulos = ''
  for (const [teksti, koodi] of osat) {
    if (tilaa <= 0) break
    const t = lyhenna(teksti, tilaa)
    ulos += vari(koodi, t); tilaa = t === teksti ? tilaa - sarakkeita(t) : 0
  }
  return ulos
}
export const ika = (nyt, aika) => {
  if (!aika) return ''
  const min = Math.max(0, Math.floor((nyt - aika) / 60e3))
  return min < 1 ? 'nyt' : min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} pv`
}
export const jarjesta = agentit => { const arvo = a => a.tila === 'tarvitsee' ? 0 : a.tila === 'kaatunut' ? 1 : 2; return [...agentit].sort((a, b) => arvo(a) - arvo(b)) }

/** Kellonaika, ja päivä, jos se ei ole tänään. */
export const kello = (aika, nyt = Date.now()) => {
  if (!aika) return ''
  const d = new Date(aika), klo = d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date(nyt).toDateString() ? klo : `${d.getDate()}.${d.getMonth() + 1}. ${klo}`
}

export const tilanNimi = a => a.syy ? `${NIMI[a.tila]}: ${a.syy}` : NIMI[a.tila]
const LEVEIN_TILA = 26
/** Tila listan sarakkeessa. Pitkä syy katkeaisi siinä, joten se on toiminnan alussa. */
export const listanTila = a => sarakkeita(tilanNimi(a)) > LEVEIN_TILA ? NIMI[a.tila] : tilanNimi(a)
/** Miten kaatuneen tai ruuduttoman saa näkyviin. Jos sen keskustelu on käynnissä taustalla, tiimi jatka ei avaa sitä, ennen kuin käyttäjä on pysäyttänyt taustaistunnon. */
const TAUSTALLA = 'jatkuu taustalla: claude agents'
export const neuvo = (a, palautus = 'tiimi jatka') => a.ehkaTaustalla ? TAUSTALLA : a.taustatyo ? `työskentelee taustalla: claude attach ${a.taustatyo}` : `palauta: ${palautus}`
/** Ilmoitus kaatuneesta. Ohje lisätään vain, jos se auttaa. */
export const kaatumisteksti = (a, ohje = '') => a.ehkaTaustalla ? `${a.nimi} on suljettu, mutta sen keskustelu ${TAUSTALLA}` : `${a.nimi} on kaatunut${ohje}`
/** Mitä agentti tekee. Ensin kerrotaan, miten kaatuneen saa takaisin, ja syy, joka ei mahtunut tilan sarakkeeseen. */
export const toiminta = (a, palautus = 'tiimi jatka') =>
  [a.tila === 'kaatunut' && neuvo(a, palautus), listanTila(a) !== tilanNimi(a) && a.syy, a.toiminta].filter(Boolean).join(' · ')
/** Istuntorivien sarakkeet: pisimmän tekstin mukaan, jotta toiminnalle jää tilaa kapeassakin ikkunassa. */
export const sarakkeet = agentit => ({
  nimi: Math.min(24, Math.max(8, ...agentit.map(a => sarakkeita(a.nimi)))),
  tila: Math.max(8, ...agentit.map(a => sarakkeita(listanTila(a)))),
})

/** Tiivis rivi osina [teksti, huomio]. Jos kaikki ei mahdu leveyteen, nimien tilalla on määrä ja viimeiset osat jäävät pois. */
export function yhteenveto(t, leveys = Infinity, uusia = 0) {
  const mahtuu = o => sarakkeita(o.map(([x]) => x).join(' · ')) <= leveys
  let ulos = osat(t, 2, uusia)
  if (!mahtuu(ulos)) ulos = osat(t, 0, uusia)
  while (ulos.length > 1 && !ulos.at(-1)[1] && !mahtuu(ulos)) ulos.pop() // huomiota vaativat jäävät aina
  return ulos
}
export const aliagentteja = n => n === 1 ? '1 aliagentti' : `${n} aliagenttia`
function osat(t, nimia, uusia) {
  const joukko = tila => t.agentit.filter(a => a.tila === tila), ulos = []
  const maara = (tila, yksi, monta = yksi, huomio = false) => {
    const ketka = joukko(tila), n = ketka.length
    if (n) ulos.push([`${huomio && n <= nimia ? ketka.map(a => a.nimi).join(' ja ') : n} ${n === 1 || (huomio && n <= nimia) ? yksi : monta}`, huomio])
  }
  maara('tarvitsee', 'odottaa sinua', 'odottaa sinua', true); maara('kaatunut', 'kaatunut', 'kaatunutta', true)
  if (t.paatokset.length) ulos.push([t.paatokset.length === 1 ? '1 päätös sinulle' : `${t.paatokset.length} päätöstä sinulle`, true])
  if (!t.lopetettu) ulos.push([`${joukko('toissa').length} töissä`, false])
  maara('tausta', 'taustatyö', 'taustatyötä'); maara('odottaa', 'odottaa'); maara('kaynnistyy', 'käynnistyy'); maara('suljettu', 'suljettu', 'suljettua')
  const alit = t.agentit.flatMap(a => a.alit).filter(a => a.tila === 'toissa').length
  if (alit) ulos.push([aliagentteja(alit), false])
  if (uusia) ulos.push([uusia === 1 ? '1 uusi raportti' : `${uusia} uutta raporttia`, false])
  return ulos
}

/** Tapahtuman avain pysyy samana, kunnes agentti kaatuu tai pysähtyy uudestaan. */
export const AVAIN = { tarvitsee: a => `t:${a.nimi}:${a.alkoi}:${a.yritys ?? ''}`, kaatunut: a => `k:${a.nimi}:${a.sid}:${a.alkoi}:${a.yritys ?? ''}` }
/** Tapahtumat, joista käyttäjälle kerrotaan: suoraan (sinua) tai johtajan kautta (käyttäjää). Avain pysyy samana, joten samasta ei kerrota kahdesti. */
export function tapahtumat(t, ketka = 'käyttäjää') {
  const ulos = []
  for (const a of t.agentit) {
    if (a.tila === 'tarvitsee') ulos.push({ laji: 'tarvitsee', avain: AVAIN.tarvitsee(a), teksti: `${a.nimi} odottaa ${ketka}: ${a.syy}` })
    if (a.tila === 'kaatunut') ulos.push({ laji: 'kaatunut', avain: AVAIN.kaatunut(a), teksti: kaatumisteksti(a) })
    if (a.raportti?.pitka) ulos.push({ laji: 'raportti', avain: `r:${a.raportti.id}`, teksti: `${a.nimi}: ${a.raportti.otsikko}` })
  }
  for (const p of t.paatokset) ulos.push({ laji: 'paatos', avain: `p:${p.id}`, teksti: `uusi kysymys päätösjonossa (${p.kuka}): ${p.kysymys}` })
  return ulos
}
