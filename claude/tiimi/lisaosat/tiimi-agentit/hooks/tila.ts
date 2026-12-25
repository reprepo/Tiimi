// Puhtaat apufunktiot: mitä riveillä lukee ja mistä ilmoitetaan.
import type { AgentinTila, Agentti, Tiimi } from '../types'

export const MERKKI: Record<AgentinTila, string> = {
  toissa: '●', tausta: '◐', odottaa: '○', tarvitsee: '!', kaatunut: '✗', kaynnistyy: '…', suljettu: '-', valmis: '✓', keskeytynyt: '✗',
}
export const NIMI: Record<AgentinTila, string> = {
  toissa: 'töissä', tausta: 'taustatyö', odottaa: 'odottaa', tarvitsee: 'odottaa sinua', kaatunut: 'kaatunut',
  kaynnistyy: 'käynnistyy', suljettu: 'suljettu', valmis: 'valmis', keskeytynyt: 'keskeytynyt',
}
export const VARI: Partial<Record<AgentinTila, 'success' | 'warning' | 'error'>> = {
  toissa: 'success', tarvitsee: 'warning', kaatunut: 'error', keskeytynyt: 'error',
}

// Leveys terminaalin sarakkeina kuten tiedostossa yhteinen/esitys.mjs: emoji ja itämaiset merkit vievät kaksi.
const LEVEA = /\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\u{20000}-\u{3fffd}]/u
const merkinLeveys = (m: string) => (m < '\u0300' ? 1 : /^[\p{Mn}\p{Me}\u200d]/u.test(m) && m !== '\ufe0f' ? 0 : LEVEA.test(m) ? 2 : 1)
export const sarakkeita = (teksti: string) => [...teksti].reduce((n, m) => n + merkinLeveys(m), 0)
export const lyhenna = (teksti: string, leveys: number) => {
  if (sarakkeita(teksti) <= leveys) return teksti
  let ulos = '', tilaa = leveys - 1
  for (const m of teksti) {
    if ((tilaa -= merkinLeveys(m)) < 0) break
    ulos += m
  }
  return leveys > 0 ? `${ulos}…` : ''
}

export const ika = (nyt: number, aika: number) => {
  if (!aika) return ''
  const min = Math.max(0, Math.floor((nyt - aika) / 60e3))
  return min < 1 ? 'nyt' : min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} pv`
}

/** Lukemattomat, joiden rivi on yhä listassa: poistuneen aliagentin raporttia ei voi enää avata. */
export const listassa = (t: Tiimi, avaimet: readonly string[]) => {
  const rivit = new Set(t.agentit.flatMap(a => [a.sid, ...a.alit.map(x => `${a.sid}/${x.id}`)]))
  return avaimet.filter(a => rivit.has(a))
}

/** Huomiota vaativat ensin, muut kokoonpanon järjestyksessä. */
export const jarjesta = (agentit: readonly Agentti[]) => {
  const arvo = (a: Agentti) => (a.tila === 'tarvitsee' ? 0 : a.tila === 'kaatunut' ? 1 : 2)
  return [...agentit].sort((a, b) => arvo(a) - arvo(b))
}

/** Kellonaika, ja päivä, jos se ei ole tänään. */
export const kello = (aika: number, nyt = Date.now()) => {
  const d = new Date(aika), klo = d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date(nyt).toDateString() ? klo : `${d.getDate()}.${d.getMonth() + 1}. ${klo}`
}

export const tilanNimi = (a: Agentti) => (a.syy ? `${NIMI[a.tila]}: ${a.syy}` : NIMI[a.tila])
/** Mitä agentti tekee. Kaatuneesta kerrotaan ensin, miten sen saa takaisin. */
export const toiminta = (a: Agentti) => (a.tila === 'kaatunut' ? `palauta: /tiimi jatka${a.toiminta ? ` · ${a.toiminta}` : ''}` : a.toiminta)
/** Istuntorivien sarakkeet: pisimmän tekstin mukaan, jotta rivit ovat linjassa ja toiminnalle jää tilaa. */
export const sarakkeet = (agentit: readonly Agentti[]) => ({
  nimi: Math.min(24, Math.max(8, ...agentit.map(a => sarakkeita(a.nimi)))),
  tila: Math.min(26, Math.max(8, ...agentit.map(a => sarakkeita(tilanNimi(a))))),
})

type Osa = { teksti: string; huomio: boolean }
/** Tiivis rivi osina; huomio-osat korostetaan. Jos kaikki ei mahdu leveyteen, nimien tilalla on määrä ja viimeiset osat jäävät pois. */
export const yhteenveto = (t: Tiimi, uusia: number, leveys = Infinity): Osa[] => {
  const mahtuu = (o: Osa[]) => sarakkeita(o.map(x => x.teksti).join(' · ')) <= leveys
  let ulos = osat(t, uusia, 2)
  if (!mahtuu(ulos)) ulos = osat(t, uusia, 0)
  while (ulos.length > 1 && !ulos[ulos.length - 1]!.huomio && !mahtuu(ulos)) ulos.pop() // huomiota vaativat jäävät aina
  return ulos
}
const osat = (t: Tiimi, uusia: number, nimia: number): Osa[] => {
  const ulos: Osa[] = []
  const maara = (tila: AgentinTila, yksi: string, monta = yksi, huomio = false) => {
    const ketka = t.agentit.filter(a => a.tila === tila), n = ketka.length, nimet = huomio && n <= nimia
    if (n) ulos.push({ teksti: `${nimet ? ketka.map(a => a.nimi).join(' ja ') : n} ${nimet || n === 1 ? yksi : monta}`, huomio })
  }
  maara('tarvitsee', 'odottaa sinua', 'odottaa sinua', true)
  maara('kaatunut', 'kaatunut', 'kaatunutta', true)
  if (t.paatokset.length) ulos.push({ teksti: t.paatokset.length === 1 ? '1 päätös sinulle' : `${t.paatokset.length} päätöstä sinulle`, huomio: true })
  if (!t.lopetettu) ulos.push({ teksti: `${t.agentit.filter(a => a.tila === 'toissa').length} töissä`, huomio: false })
  maara('tausta', 'taustatyö', 'taustatyötä')
  maara('odottaa', 'odottaa')
  maara('kaynnistyy', 'käynnistyy')
  maara('suljettu', 'suljettu', 'suljettua')
  const alit = t.agentit.flatMap(a => a.alit).filter(a => a.tila === 'toissa').length
  if (alit) ulos.push({ teksti: alit === 1 ? '1 aliagentti' : `${alit} aliagenttia`, huomio: false })
  if (uusia) ulos.push({ teksti: uusia === 1 ? '1 uusi raportti' : `${uusia} uutta raporttia`, huomio: false })
  return ulos
}

export type Ilmoitus = { laji: 'tarvitsee' | 'kaatunut' | 'paatos' | 'raportti'; avain: string; teksti: string; agentti?: string }

/**
 * Tapahtumat, jotka erottavat uuden tilan edellisestä. Jokaisella on pysyvä avain, joten samasta ei ilmoiteta kahdesti.
 * Kaatuminen ilmoitetaan vasta, kun se näkyy kahdessa peräkkäisessä tilassa: ikkuna aukeaa hetken kokoonpanon jälkeen.
 */
export const tapahtumat = (ennen: Tiimi, nyt: Tiimi): Ilmoitus[] => {
  const ulos: Ilmoitus[] = []
  for (const a of nyt.agentit) {
    const vanha = ennen.agentit.find(b => b.nimi === a.nimi)
    if (a.tila === 'tarvitsee') ulos.push({ laji: 'tarvitsee', avain: `t:${a.nimi}:${a.alkoi}:${a.yritys ?? ''}`, teksti: `${a.nimi} odottaa sinua: ${a.syy}` })
    if (a.tila === 'kaatunut' && vanha?.tila === 'kaatunut') ulos.push({ laji: 'kaatunut', avain: `k:${a.nimi}:${a.sid}:${a.alkoi}:${a.yritys ?? ''}`, teksti: `${a.nimi} on kaatunut. Palauta: /tiimi jatka` })
    if (a.raportti?.pitka) ulos.push({ laji: 'raportti', avain: `r:${a.raportti.id}`, teksti: `${a.nimi}: ${a.raportti.otsikko}`, agentti: a.sid })
    for (const x of a.alit) {
      if (x.tila === 'valmis' && x.raportti) ulos.push({ laji: 'raportti', avain: `r:${x.raportti.id}`, teksti: `${a.nimi} › ${x.kuvaus}: valmis`, agentti: `${a.sid}/${x.id}` })
    }
  }
  for (const p of nyt.paatokset) ulos.push({ laji: 'paatos', avain: `p:${p.id}`, teksti: `Päätös sinulle (${p.kuka}): ${p.kysymys}` })
  return ulos
}
