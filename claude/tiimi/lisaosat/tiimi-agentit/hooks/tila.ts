// Mitä riveillä lukee ja mistä ilmoitetaan. Yhteiset tekstit ja leveydet tulevat tuotetusta tiedostosta esitys.mjs, tässä on vain lisäosan oma osuus.
import type { AgentinTila, Agentti, Tiimi } from '../types'
import * as esitys from './esitys.mjs'

export { ika, jarjesta, kello, listanTila, lyhenna, MERKKI, NIMI, sarakkeet, sarakkeita, tilanNimi } from './esitys.mjs'
const { AVAIN } = esitys

export const VARI: Partial<Record<AgentinTila, 'success' | 'warning' | 'error'>> = {
  toissa: 'success', tarvitsee: 'warning', kaatunut: 'error', keskeytynyt: 'error',
}
/** Aliagentit näkyvät listassa vain lukumääränä, jotta lista mahtuu näkyviin ja nuolet valitsevat. Rivit ovat agentin näkymässä. */
export const aliagentteja = ({ alit }: Agentti): string => alit.length ? `${esitys.aliagentteja(alit.length)} · ` : ''
export const toiminta = (a: Agentti): string => esitys.toiminta(a, '/tiimi jatka')

type Osa = { teksti: string; huomio: boolean }
/** Tiivis rivi osina; huomio-osat korostetaan. */
export const yhteenveto = (t: Tiimi, uusia: number, leveys = Infinity): Osa[] =>
  esitys.yhteenveto(t, leveys, uusia).map(([teksti, huomio]: [string, boolean]) => ({ teksti, huomio }))

/** Lukemattomat, joiden rivi on yhä listassa: poistuneen aliagentin raporttia ei voi enää avata. */
export const listassa = (t: Tiimi, avaimet: readonly string[]) => {
  const rivit = new Set(t.agentit.flatMap(a => [a.sid, ...a.alit.map(x => `${a.sid}/${x.id}`)]))
  return avaimet.filter(a => rivit.has(a))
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
    if (a.tila === 'tarvitsee') ulos.push({ laji: 'tarvitsee', avain: AVAIN.tarvitsee(a), teksti: `${a.nimi} odottaa sinua: ${a.syy}` })
    if (a.tila === 'kaatunut' && vanha?.tila === 'kaatunut') ulos.push({ laji: 'kaatunut', avain: AVAIN.kaatunut(a), teksti: a.ehkaTaustalla ? `${a.nimi} on suljettu, mutta sen keskustelu ${esitys.TAUSTALLA}` : `${a.nimi} on kaatunut. Palauta: /tiimi jatka` })
    if (a.raportti?.pitka) ulos.push({ laji: 'raportti', avain: `r:${a.raportti.id}`, teksti: `${a.nimi}: ${a.raportti.otsikko}`, agentti: a.sid })
    for (const x of a.alit) {
      if (x.tila === 'valmis' && x.raportti) ulos.push({ laji: 'raportti', avain: `r:${x.raportti.id}`, teksti: `${a.nimi} › ${x.kuvaus}: valmis`, agentti: `${a.sid}/${x.id}` })
    }
  }
  for (const p of nyt.paatokset) ulos.push({ laji: 'paatos', avain: `p:${p.id}`, teksti: `Päätös sinulle (${p.kuka}): ${p.kysymys}` })
  return ulos
}
