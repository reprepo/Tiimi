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

export const lyhenna = (teksti: string, leveys: number) => {
  const merkit = [...teksti]
  return merkit.length <= leveys ? teksti : `${merkit.slice(0, Math.max(0, leveys - 1)).join('')}…`
}

export const ika = (nyt: number, aika: number) => {
  if (!aika) return ''
  const min = Math.max(0, Math.floor((nyt - aika) / 60e3))
  return min < 1 ? 'nyt' : min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} pv`
}

/** Huomiota vaativat ensin, muut kokoonpanon järjestyksessä. */
export const jarjesta = (agentit: readonly Agentti[]) => {
  const arvo = (a: Agentti) => (a.tila === 'tarvitsee' ? 0 : a.tila === 'kaatunut' ? 1 : 2)
  return [...agentit].sort((a, b) => arvo(a) - arvo(b))
}

/** Tiivis rivi osina; huomio-osat korostetaan. */
export const yhteenveto = (t: Tiimi, uusia: number): { teksti: string; huomio: boolean }[] => {
  const osat: { teksti: string; huomio: boolean }[] = []
  const maara = (tila: AgentinTila) => t.agentit.filter(a => a.tila === tila)
  const tarvitsee = maara('tarvitsee'), kaatuneet = maara('kaatunut')
  if (tarvitsee.length) osat.push({ teksti: tarvitsee.length > 2 ? `${tarvitsee.length} odottaa sinua` : `${tarvitsee.map(a => a.nimi).join(' ja ')} odottaa sinua`, huomio: true })
  if (kaatuneet.length) osat.push({ teksti: kaatuneet.length > 2 ? `${kaatuneet.length} kaatunut` : `${kaatuneet.map(a => a.nimi).join(' ja ')} kaatunut`, huomio: true })
  if (t.paatokset.length) osat.push({ teksti: t.paatokset.length === 1 ? '1 päätös sinulle' : `${t.paatokset.length} päätöstä sinulle`, huomio: true })
  const toissa = maara('toissa').length, tausta = maara('tausta').length
  const loput = t.agentit.length - toissa - tausta - tarvitsee.length - kaatuneet.length
  const alit = t.agentit.flatMap(a => a.alit).filter(a => a.tila === 'toissa').length
  osat.push({ teksti: `${toissa} töissä`, huomio: false })
  if (tausta) osat.push({ teksti: `${tausta} taustatyö`, huomio: false })
  if (loput) osat.push({ teksti: `${loput} odottaa`, huomio: false })
  if (alit) osat.push({ teksti: alit === 1 ? '1 aliagentti' : `${alit} aliagenttia`, huomio: false })
  if (uusia) osat.push({ teksti: uusia === 1 ? '1 uusi raportti' : `${uusia} uutta raporttia`, huomio: false })
  return osat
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
    if (a.tila === 'tarvitsee') ulos.push({ laji: 'tarvitsee', avain: `t:${a.nimi}:${a.alkoi}`, teksti: `${a.nimi} odottaa sinua: ${a.syy}` })
    if (a.tila === 'kaatunut' && vanha?.tila === 'kaatunut') ulos.push({ laji: 'kaatunut', avain: `k:${a.nimi}:${a.sid}`, teksti: `${a.nimi} on kaatunut. Palauta: /tiimi jatka` })
    if (a.raportti?.pitka) ulos.push({ laji: 'raportti', avain: `r:${a.raportti.id}`, teksti: `${a.nimi}: ${a.raportti.otsikko}`, agentti: a.sid })
    for (const x of a.alit) {
      if (x.tila === 'valmis' && x.raportti) ulos.push({ laji: 'raportti', avain: `r:${x.raportti.id}`, teksti: `${a.nimi} › ${x.kuvaus}: valmis`, agentti: `${a.sid}/${x.id}` })
    }
  }
  for (const p of nyt.paatokset) ulos.push({ laji: 'paatos', avain: `p:${p.id}`, teksti: `Päätös sinulle (${p.kuka}): ${p.kysymys}` })
  return ulos
}
