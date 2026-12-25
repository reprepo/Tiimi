// Tiimin tila tekstinä: samat sanat tilarivillä, näkymässä "tiimi katso" ja johtajan seurannassa.
export const MERKKI = { toissa: '●', tausta: '◐', odottaa: '○', tarvitsee: '!', kaatunut: '✗', kaynnistyy: '…', suljettu: '-', valmis: '✓', keskeytynyt: '✗' }
export const NIMI = { toissa: 'töissä', tausta: 'taustatyö', odottaa: 'odottaa', tarvitsee: 'odottaa sinua', kaatunut: 'kaatunut', kaynnistyy: 'käynnistyy', suljettu: 'suljettu', valmis: 'valmis', keskeytynyt: 'keskeytynyt' }
const VARI = { toissa: 32, tarvitsee: 33, kaatunut: 31, keskeytynyt: 31 }

export const vari = (koodi, teksti) => koodi && !process.env.NO_COLOR ? `\x1b[${koodi}m${teksti}\x1b[0m` : teksti
export const tilanVari = tila => VARI[tila] ?? 0
export const lyhenna = (teksti, leveys) => { const m = [...teksti]; return m.length <= leveys ? teksti : `${m.slice(0, Math.max(0, leveys - 1)).join('')}…` }
/** Osat [teksti, värikoodi] yhdeksi riviksi, joka mahtuu leveyteen. */
export function lyhennaOsat(osat, leveys) {
  let tilaa = leveys, ulos = ''
  for (const [teksti, koodi] of osat) {
    if (tilaa <= 0) break
    const t = lyhenna(teksti, tilaa)
    ulos += vari(koodi, t); tilaa = t === teksti ? tilaa - [...t].length : 0
  }
  return ulos
}
export const ika = (nyt, aika) => {
  if (!aika) return ''
  const min = Math.max(0, Math.floor((nyt - aika) / 60e3))
  return min < 1 ? 'nyt' : min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} pv`
}
export const jarjesta = agentit => { const arvo = a => a.tila === 'tarvitsee' ? 0 : a.tila === 'kaatunut' ? 1 : 2; return [...agentit].sort((a, b) => arvo(a) - arvo(b)) }

/** Tiivis rivi osina [teksti, huomio]. */
export function yhteenveto(t) {
  const joukko = tila => t.agentit.filter(a => a.tila === tila), osat = []
  const huomio = (ketka, sana) => { if (ketka.length) osat.push([`${ketka.length > 2 ? ketka.length : ketka.map(a => a.nimi).join(' ja ')} ${sana}`, true]) }
  huomio(joukko('tarvitsee'), 'odottaa sinua'); huomio(joukko('kaatunut'), 'kaatunut')
  if (t.paatokset.length) osat.push([t.paatokset.length === 1 ? '1 päätös sinulle' : `${t.paatokset.length} päätöstä sinulle`, true])
  const toissa = joukko('toissa').length, tausta = joukko('tausta').length
  const loput = t.agentit.length - toissa - tausta - joukko('tarvitsee').length - joukko('kaatunut').length
  const alit = t.agentit.flatMap(a => a.alit).filter(a => a.tila === 'toissa').length
  osat.push([`${toissa} töissä`, false])
  if (tausta) osat.push([`${tausta} taustatyö`, false])
  if (loput) osat.push([`${loput} odottaa`, false])
  if (alit) osat.push([alit === 1 ? '1 aliagentti' : `${alit} aliagenttia`, false])
  return osat
}

/** Tapahtumat, joista käyttäjälle kerrotaan. Avain pysyy samana, joten samasta ei kerrota kahdesti. */
export function tapahtumat(t) {
  const ulos = []
  for (const a of t.agentit) {
    if (a.tila === 'tarvitsee') ulos.push({ laji: 'tarvitsee', avain: `t:${a.nimi}:${a.alkoi}`, teksti: `${a.nimi} odottaa käyttäjää: ${a.syy}` })
    if (a.tila === 'kaatunut') ulos.push({ laji: 'kaatunut', avain: `k:${a.nimi}:${a.sid}:${a.alkoi}`, teksti: `${a.nimi} on kaatunut` })
    if (a.raportti?.pitka) ulos.push({ laji: 'raportti', avain: `r:${a.raportti.id}`, teksti: `${a.nimi}: ${a.raportti.otsikko}` })
  }
  for (const p of t.paatokset) ulos.push({ laji: 'paatos', avain: `p:${p.id}`, teksti: `uusi kysymys päätösjonossa (${p.kuka}): ${p.kysymys}` })
  return ulos
}
