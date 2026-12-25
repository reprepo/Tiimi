// Agenttilista: /tiimi-komennon johtajan istunnossa syöttörivin yläpuolella. Tiedot tulevat komennosta "tiimi agentit --json",
// joka vain lukee istuntojen lokeja. Muissa istunnoissa lisäosa ei tee mitään ennen komentoa /agentit.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Agentti, Loki, Nakyma, Tiimi, Valinta } from '../types'
import { MERKKI, NIMI, VARI, aliagentteja, ika, jarjesta, kello, listanTila, listassa, lyhenna, sarakkeet, sarakkeita, tapahtumat, tilanNimi, toiminta, yhteenveto } from './tila'

const PANEELI = 'tiimi-agentti'
const VALI_MS = 5000
const TYHJA: Nakyma = { valinta: null, valilehti: 'raportit', raportti: null, loki: null, virhe: null, ilmoitus: null }

const tiimi = atom({ plugin: 'tiimi-agentit', key: 'tiimi' } as const, null)
const auki = atom({ plugin: 'tiimi-agentit', key: 'auki' } as const, false)
const uudet = atom({ plugin: 'tiimi-agentit', key: 'uudet' } as const, [])
const vaihtuu = atom({ plugin: 'tiimi-agentit', key: 'vaihtuu' } as const, false) // lista on hetken poissa
const vanhentunut = atom({ plugin: 'tiimi-agentit', key: 'vanhentunut' } as const, false) // tilaa ei ole saatu luettua
const nakyma = atom({ plugin: 'tiimi-agentit', key: 'nakyma' } as const, TYHJA)

const virheteksti = (v: unknown) => (v instanceof Error ? v.message : String(v)).replace(/\s+/g, ' ')
const avainOf = (v: Valinta) => (v.ali ? `${v.sid}/${v.ali}` : v.sid)
const tuoreValinta = (v: Valinta, t: Tiimi | null) => ({ ...v, sid: (!v.ali && t?.agentit.find(a => a.nimi === v.nimi)?.sid) || v.sid }) // /clear vaihtaa istunnon tunnisteen

const paneeliAuki = async ($: EngineInterface) => (await $.ui.panes()).some(p => p.id === PANEELI)
const alkuun = ($: EngineInterface) => $.ui.scroll({ in: PANEELI, to: 'start' }).catch(() => undefined) // vieritys on vain mukavuus

let juuri: string | null = null // projektin pääkopio, kun tämä istunto on johtaja
let hakemisto = ''
let ajastin: { cancel: () => void } | null = null
let kesken = false
let kierros = 0
let virheita = 0 // peräkkäisiä epäonnistuneita hakuja
let viimeisinVirhe = ''
let avataan = false // toinen painallus ennen terminaalin luovutusta näyttäisi turhan virheen
let edellinen: Tiimi | null = null
let ilmoitetut: Set<string> | null = null // null = ensimmäinen haku: vanhoista tapahtumista ei ilmoiteta

const tiimiKomento = async ($: EngineInterface, arvot: string[]) => {
  const r = await $.process.run(['tiimi', ...arvot], { cwd: juuri ?? hakemisto, timeoutMs: 20_000 })
  if (r.exitCode !== 0) throw new Error(r.stderr.trim() || `tiimi ${arvot[0]}: paluuarvo ${r.exitCode}`)
  return r.stdout
}

const haeLoki = async ($: EngineInterface) => {
  const { valinta: vanha } = await read($, nakyma)
  if (!vanha) return
  const valinta = tuoreValinta(vanha, await read($, tiimi))
  const paivitaNakyma = (muutos: Partial<Nakyma>) => update($, nakyma, n => (n.valinta && avainOf(n.valinta) === avainOf(vanha) ? { ...n, valinta, ...muutos } : n))
  try {
    const loki = JSON.parse(await tiimiKomento($, ['lue', valinta.sid, ...(valinta.ali ? [valinta.ali] : [])])) as Loki
    await paivitaNakyma({ loki, virhe: null })
  } catch (v) { // edellinen sisältö jää näkyviin
    if ((await read($, nakyma)).virhe !== virheteksti(v)) $.ui.log(virheteksti(v))
    await paivitaNakyma({ virhe: virheteksti(v) })
  }
}

const ilmoita = async ($: EngineInterface, nyt: Tiimi) => {
  const kaikki = tapahtumat(edellinen ?? nyt, nyt)
  edellinen = nyt
  if (!ilmoitetut) {
    ilmoitetut = new Set(kaikki.map(i => i.avain))
    return
  }
  const nahty = ilmoitetut
  const tuoreet = kaikki.filter(i => !nahty.has(i.avain))
  for (const i of tuoreet) nahty.add(i.avain)
  const raportit = tuoreet.filter(i => i.laji === 'raportti')
  for (const i of tuoreet) if (i.laji !== 'raportti') $.ui.toast(lyhenna(i.teksti, 200), { timeoutMs: 12_000 })
  if (raportit.length > 2) $.ui.toast(`${raportit.length} uutta raporttia`, { timeoutMs: 6000 })
  else for (const i of raportit) $.ui.toast(lyhenna(`Raportti: ${i.teksti}`, 200), { timeoutMs: 6000 })
  if (raportit.length) {
    const { valinta } = await read($, nakyma)
    const avoin = valinta && (await paneeliAuki($)) ? avainOf(tuoreValinta(valinta, nyt)) : null
    await update($, uudet, u => [...new Set([...u, ...raportit.map(i => i.agentti ?? '')])].filter(a => a && a !== avoin))
  }
}

// Yksittäinen virhe menee ohi seuraavalla haulla. Kolmannesta alkaen lista kertoo, ettei se ole ajan tasalla.
const paivitaTaiKerro = ($: EngineInterface) => paivita($).catch(async v => {
  // Rivi näkyy keskustelussa: sama virhe kirjataan kerran eikä joka haulla.
  if (viimeisinVirhe !== virheteksti(v)) $.ui.log(viimeisinVirhe = virheteksti(v))
  if (++virheita === 3) await update($, vanhentunut, () => true)
})

const paivita = async ($: EngineInterface) => {
  if (kesken || !juuri) return
  kesken = true
  try {
    const nyt = JSON.parse(await tiimiKomento($, ['agentit', '--json'])) as Tiimi
    await ilmoita($, nyt)
    await update($, tiimi, () => nyt)
    await update($, uudet, u => { const jaljella = listassa(nyt, u); return jaljella.length === u.length ? u : jaljella })
    virheita = 0; viimeisinVirhe = ''
    if (await read($, vanhentunut)) await update($, vanhentunut, () => false)
    if (await paneeliAuki($)) await haeLoki($)
  } finally {
    kesken = false
  }
}

// Käynnistää seurannan, jos tämä istunto on merkitty johtajaksi (tiimi johtaja).
const tarkista = async ($: EngineInterface) => {
  if (ajastin) return
  const r = await $.process.run(['tiimi', 'johtaja', '--onko', await $.session.id()], { cwd: hakemisto, timeoutMs: 10_000 }).catch(() => null)
  if (!r || r.exitCode !== 0 || ajastin) return
  juuri = r.stdout.trim()
  ajastin = $.clock.every(VALI_MS, async () => {
    kierros += 1
    const tarkka = (await read($, auki)) || (await paneeliAuki($))
    if (tarkka || kierros % 2 === 0) await paivitaTaiKerro($)
  })
  await paivitaTaiKerro($)
}

// Näkymä alkaa alusta, ja sen raportti on nyt luettu.
const valitse = async ($: EngineInterface, valinta: Valinta) => {
  await update($, nakyma, () => ({ ...TYHJA, valinta }))
  await update($, uudet, u => u.filter(a => a !== avainOf(valinta)))
}

const avaaNakyma = async ($: EngineInterface, valinta: Valinta) => {
  await valitse($, valinta)
  // Paneeli saa näppäimistön vain syöttöriviltä. Kun lista on hetken piirtämättä, näppäimistö palaa sinne.
  await update($, vaihtuu, () => true)
  try {
    for (const odotus of [80, 200, 500]) { // hitaalla koneella näppäimistö ei ehdi palata heti, ja a menisi syöttöriville
      await $.clock.sleep(odotus)
      await $.ui.open({ id: PANEELI, title: valinta.kuvaus || valinta.nimi, focus: true, closeOnEscape: true, placement: 'full' })
      if ((await $.ui.panes()).find(p => p.id === PANEELI)?.isFocused !== false) break
    }
  } finally {
    await update($, vaihtuu, () => false)
  }
  await haeLoki($)
}

// Agentin näkymästä sen aliagenttiin ja takaisin: paneeli on jo auki.
const vaihdaNakyma = async ($: EngineInterface, valinta: Valinta) => {
  await valitse($, valinta)
  await alkuun($)
  await haeLoki($)
}

const avaaIstunto = async ($: EngineInterface, nimi: string) => {
  // Tulos kerrotaan näkymässä itsessään: se peittää koko ruudun, joten toast jäisi sen alle eikä napista näyttäisi tapahtuvan mitään.
  const kerro = (ilmoitus: string | null) => update($, nakyma, n => ({ ...n, ilmoitus }))
  if (avataan) return
  avataan = true
  try {
    await kerro(null)
    const r = await $.process.run(['tiimi', 'avaa', nimi], { cwd: juuri ?? hakemisto, terminal: true })
    if (r.exitCode !== 0) {
      // Terminaalissa ajetun komennon tuloste ei tule lisäosalle. Sama komento ilman terminaalia kertoo syyn eikä avaa mitään.
      const syy = (await tiimiKomento($, ['avaa', nimi]).then(() => '', virheteksti)).replace(/^tiimi: /, '')
      const tunnettu = syy && !syy.includes('tarvitsee terminaalin')
      return await kerro(`Istuntoa ${nimi} ei voitu avata${tunnettu ? `: ${syy}` : ''}${/siirretty|tiimi jatka|claude a(gents|ttach)/.test(syy) ? '' : ' · palauta: /tiimi jatka'}`)
    }
    // tiimi lopeta <ikkuna> päättää myös katselun: ilman ilmoitusta agentti vain katoaisi listasta.
    const nyt = JSON.parse(await tiimiKomento($, ['agentit', '--json']).catch(() => 'null')) as Tiimi | null
    if (nyt && !nyt.agentit.some(a => a.nimi === nimi)) await kerro(`${nimi} suljettiin`)
  } catch (v) {
    // Claude Code ei anna terminaalia esimerkiksi silloin, kun käynnissä oleva vuoro alkoi toisen istunnon viestistä.
    // Windows Terminalissa istunto avataan silloin uuteen välilehteen, muualla neuvotaan toinen tapa.
    await kerro(`Avataan ${nimi} uuteen välilehteen…`)
    if (await tiimiKomento($, ['avaa', '--valilehti', nimi]).then(() => true, () => false)) return await kerro(`${nimi} avattiin uuteen välilehteen`)
    await kerro(`Claude Code ei anna avata istuntoa juuri nyt. Yritä uudestaan, kun tämä vuoro on päättynyt, tai aja toisessa terminaalissa projektin kansiossa: tiimi avaa ${nimi} (${virheteksti(v).replace(/^.* refused: /, '')})`)
  } finally {
    avataan = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    hakemisto = e.cwd
    if (e.isInteractive) {
      await $.command.register({ name: 'agentit', description: 'Näytä tai piilota tiimin agenttien lista' })
      void tarkista($)
    }
    return next(e)
  })

  // /tiimi merkitsee istunnon johtajaksi Bash-komennolla: lista ilmestyy heti sen jälkeen.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const tulos = await next(e)
    if (!ajastin && /\btiimi\b/.test(String(e.command))) void tarkista($)
    return tulos
  })

  on('command.run', { command: 'agentit' }, async $ => {
    if (!ajastin) {
      try {
        await tiimiKomento($, ['johtaja', await $.session.id()])
      } catch (v) {
        return { text: `Agenttilistaa ei voitu avata: ${virheteksti(v)}`, isTextDisplayOnly: true }
      }
      await tarkista($)
      await update($, auki, () => true)
    } else await update($, auki, a => !a)
    const t = await read($, tiimi)
    const text = !t ? `Tiimin tilaa ei voitu lukea: ${viimeisinVirhe || 'haku on kesken'}. Kokeile: tiimi agentit`
      : !t.agentit.length ? 'Tiimiä ei ole käynnistetty tässä projektissa. Käynnistä se komennolla /tiimi.'
      : (await read($, auki)) ? 'Agenttilista on auki syöttörivin yläpuolella. Siirry siihen: ctrl+x tab. Nuolet tai Tab valitsevat agentin ja Enter avaa sen.' : 'Agenttilista on tiiviinä.'
    return { text, isTextDisplayOnly: true }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const t = await read($, tiimi)
    const isAuki = await read($, auki)
    const uusia = await read($, uudet)
    const isVanhentunut = await read($, vanhentunut)
    if (e.props.hasSurvey || (await read($, vaihtuu)) || !t || t.agentit.length === 0 || (t.lopetettu && !isAuki)) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const leveys = Math.max(30, e.props.bodyColumns)
    const s = sarakkeet(t.agentit)
    const agentinRivi = (a: Agentti) => {
      const uusi = uusia.some(u => u === a.sid || u.startsWith(`${a.sid}/`)) ? 'uusi raportti · ' : ''
      const alku = `${MERKKI[a.tila]} ${lyhenna(a.nimi, s.nimi).padEnd(s.nimi)}  ${listanTila(a).padEnd(s.tila)}  `
      return (
        <Button key={a.nimi} plain onPress={() => avaaNakyma($, { nimi: a.nimi, sid: a.sid, ali: null, kuvaus: a.nimi })}>
          <Text color={VARI[a.tila]}>{lyhenna(alku, leveys - 1)}</Text>
          <Text dimColor>{lyhenna(`${ika(t.aika, a.toimintaAika).padEnd(6)}  ${uusi}${aliagentteja(a)}${toiminta(a)}`, Math.max(0, leveys - sarakkeita(alku) - 1))}</Text>
        </Button>
      )
    }
    // Korkeampaa listaa nuolet vierittävät eivätkä valitse.
    const mahtuu = !isAuki || 1 + Number(isVanhentunut) + Number(t.paatokset.length > 0) + t.agentit.length <= e.props.maxRows
    return (
      <Box flexDirection="column">
        <Box gap={1}>
          <Box flexShrink={0}><Text bold>Tiimi</Text></Box>
          <Text wrap="truncate-end">
            {yhteenveto(t, uusia.length, leveys - 29).map((o, i) => (
              <Text color={o.huomio ? 'warning' : undefined} dimColor={!o.huomio}>{i ? ' · ' : ''}{o.teksti}</Text>
            ))}
          </Text>
          <Button key="nayta" autoFocus label={isAuki ? 'Piilota' : 'Näytä'} onPress={() => update($, auki, a => !a)} />
          <Box flexShrink={0}><Text dimColor>{e.props.isFocused ? (mahtuu ? '↑↓ Enter' : 'Tab, Enter') : 'ctrl+x tab'}</Text></Box>
        </Box>
        {isVanhentunut && <Text color="warning">{lyhenna(`Tilaa ei saada luettua: tiedot ovat klo ${kello(t.aika)}. Kokeile: tiimi agentit`, leveys - 1)}</Text>}
        {isAuki && t.paatokset[0] && <Text color="warning">{lyhenna(`? Vastaa komennolla /tiimi päätökset: ${t.paatokset[0].kysymys}`, leveys - 1)}</Text>}
        {isAuki && jarjesta(t.agentit).map(agentinRivi)}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANEELI }, async ($, e) => {
    const { Box, Button, Markdown, Text } = $.ui.resolve(e)
    const n = await read($, nakyma)
    const t = await read($, tiimi)
    const uusia = await read($, uudet)
    const v = n.valinta
    if (!v) return <Text dimColor>Valitse agentti listasta.</Text>
    const leveys = Math.max(30, e.props.bodyColumns)
    const a = t?.agentit.find(x => x.nimi === v.nimi)
    const kohde = v.ali ? a?.alit.find(x => x.id === v.ali) : a
    const raportit = n.loki?.raportit ?? []
    const i = Math.max(0, raportit.findIndex(r => r.id === n.raportti))
    const r = raportit[i]
    const nayta = (nro: number) => async () => {
      // Uusimman kohdalla tunniste on tyhjä: näkymä seuraa uusia raportteja.
      await update($, nakyma, m => ({ ...m, raportti: nro <= 0 ? null : raportit[nro]?.id ?? null }))
      await alkuun($)
    }
    const vaihda = (valilehti: Nakyma['valilehti']) => async () => {
      await update($, nakyma, m => ({ ...m, valilehti }))
      await alkuun($)
    }
    return (
      <Box flexDirection="column">
        <Text wrap="truncate-end">
          <Text bold>{v.ali ? `${v.nimi} › ${v.kuvaus}` : v.nimi}</Text>
          {kohde && <Text color={VARI[kohde.tila]}>{`  ${MERKKI[kohde.tila]} ${tilanNimi(kohde)}`}</Text>}
          {kohde && t && <Text dimColor>{`  viimeksi ${ika(t.aika, kohde.toimintaAika)}`}</Text>}
        </Text>
        {/* Avaamista ei jäädä odottamaan: katselu kestää kauan, ja Claude Code antaa painallukselle vain 10 sekuntia. */}
        <Box gap={1} flexWrap="wrap">
          <Button key="raportit" hotkey="r" label="r Raportit" variant={n.valilehti === 'raportit' ? 'primary' : 'secondary'} onPress={vaihda('raportit')} />
          <Button key="vaiheet" hotkey="t" label="t Työvaiheet" variant={n.valilehti === 'vaiheet' ? 'primary' : 'secondary'} onPress={vaihda('vaiheet')} />
          {n.valilehti === 'raportit' && i + 1 < raportit.length && <Button key="vanhempi" hotkey="v" label="v Vanhempi" onPress={nayta(i + 1)} />}
          {n.valilehti === 'raportit' && i > 0 && <Button key="uudempi" hotkey="u" label="u Uudempi" onPress={nayta(i - 1)} />}
          <Button key="istunto" hotkey="a" label={v.ali ? `a Avaa ${v.nimi}` : 'a Avaa istunto'} onPress={() => { void avaaIstunto($, v.nimi) }} />
          {v.ali && <Button key="palaa" hotkey="p" label="p Palaa" onPress={() => vaihdaNakyma($, { nimi: v.nimi, sid: a?.sid || v.sid, ali: null, kuvaus: v.nimi })} />}
          <Button key="sulje" hotkey="q" role="dismiss" label="q Sulje" onPress={() => $.ui.close({ id: PANEELI })} />
        </Box>
        <Text dimColor>{e.props.isFocused ? 'nuolet vierittävät · Esc sulkee' : 'ctrl+x tab: siirry tähän näkymään'}</Text>
        {!v.ali && a?.alit.map(x => {
          const alku = `${'  '.repeat(x.syvyys - 1)}└ ${MERKKI[x.tila]} ${lyhenna(x.kuvaus, Math.max(20, Math.floor(leveys * 0.45)))}  `
          return (
            <Button key={`ali-${x.id}`} plain onPress={() => vaihdaNakyma($, { nimi: a.nimi, sid: a.sid, ali: x.id, kuvaus: x.kuvaus })}>
              <Text color={VARI[x.tila]}>{alku}</Text>
              <Text dimColor>{lyhenna(`${NIMI[x.tila]} ${ika(t?.aika ?? x.toimintaAika, x.toimintaAika)} · ${uusia.includes(`${a.sid}/${x.id}`) ? 'uusi raportti · ' : ''}${x.tila === 'toissa' ? x.toiminta : x.raportti?.otsikko ?? ''}`, Math.max(0, leveys - sarakkeita(alku) - 1))}</Text>
            </Button>
          )
        })}
        {n.ilmoitus && <Text color="warning">{n.ilmoitus}</Text>}
        {n.virhe && <Text color="warning">{lyhenna(`Lokia ei voitu lukea: ${n.virhe}`, leveys - 1)}</Text>}
        {!n.loki && !n.virhe && <Text dimColor>Luetaan lokia…</Text>}
        {n.loki && n.valilehti === 'raportit' && !r && <Text dimColor>Ei vielä raportteja. Työvaiheet näkyvät painikkeesta t.</Text>}
        {n.loki && n.valilehti === 'raportit' && r && (
          <Box flexDirection="column">
            <Text dimColor>{`${i + 1}/${raportit.length} · ${kello(r.aika, t?.aika)} · ${r.laji === 'viesti' ? `viesti → ${r.kenelle}` : 'raportti'}`}</Text>
            <Markdown key={`r-${r.id}`} text={r.teksti} />
          </Box>
        )}
        {n.loki && n.valilehti === 'vaiheet' && [...n.loki.vaiheet].reverse().map(x => (
          <Text dimColor={x.laji === 'teko' || x.laji === 'tapahtuma'}>
            {`${kello(x.aika, t?.aika)}  ${x.laji === 'puhe' ? '“' : x.laji === 'teko' ? '· ' : ''}${x.teksti}${x.laji === 'puhe' ? '”' : ''}`}
          </Text>
        ))}
      </Box>
    )
  })
}
