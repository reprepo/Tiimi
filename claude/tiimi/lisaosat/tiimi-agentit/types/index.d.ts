export type AgentinTila = 'toissa' | 'tausta' | 'odottaa' | 'tarvitsee' | 'kaatunut' | 'kaynnistyy' | 'suljettu' | 'valmis' | 'keskeytynyt'
export type Raporttitieto = { id: string; aika: number; otsikko: string; pitka: boolean } | null
export type Aliagentti = {
  id: string; kuvaus: string; tyyppi: string; syvyys: number; tila: AgentinTila; aika: number
  toiminta: string; toimintaAika: number; raportti: Raporttitieto
}
export type Agentti = {
  nimi: string; sid: string; ikkuna: boolean; tila: AgentinTila; syy: string; alkoi: number; yritys?: string; ehkaTaustalla?: string; taustatyo?: string
  toiminta: string; toimintaAika: number; raportti: Raporttitieto; alit: Aliagentti[]
}
export type Paatos = { id: string; kuka: string; kysymys: string }
/** Komennon "tiimi agentit --json" vastaus. */
export type Tiimi = { aika: number; kaynnissa: boolean; lopetettu: boolean; agentit: Agentti[]; paatokset: Paatos[] }
export type Raportti = { id: string; aika: number; laji: string; kenelle: string; teksti: string }
export type Vaihe = { aika: number; laji: string; teksti: string }
/** Komennon "agentit.mjs lue" vastaus. */
export type Loki = { raportit: Raportti[]; vaiheet: Vaihe[] }
export type Valinta = { nimi: string; sid: string; ali: string | null; kuvaus: string }
export type Nakyma = { valinta: Valinta | null; valilehti: 'raportit' | 'vaiheet'; raportti: string | null; loki: Loki | null; virhe: string | null; ilmoitus: string | null }

declare module 'claude-code' {
  interface PluginState {
    'tiimi-agentit': {
      tiimi: Tiimi | null
      auki: boolean
      vaihtuu: boolean
      vanhentunut: boolean
      uudet: string[]
      nakyma: Nakyma
    }
  }
}
