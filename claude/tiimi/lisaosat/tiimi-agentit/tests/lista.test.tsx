import { expect, mock, test } from 'claude-code/testing'

import { aliagentteja, sarakkeet, tapahtumat, yhteenveto } from '../hooks/tila'
import type { Agentti, Tiimi } from '../types'

const agentti = (nimi: string, muut: Partial<Agentti> = {}): Agentti => ({
  nimi, sid: `sid-${nimi}`, ikkuna: true, tila: 'odottaa', syy: '', alkoi: 1, toiminta: 'tekee jotain', toimintaAika: 1, raportti: null, alit: [], ...muut,
})
const tiimi = (agentit: Agentti[], muut: Partial<Tiimi> = {}): Tiimi => ({ aika: 60_000, kaynnissa: true, lopetettu: false, agentit, paatokset: [], ...muut })
const BAND = {
  plugin: 'tiimi-agentit', component: 'AbovePrompt', surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, bodyRows: 19 }, view: {} },
} as const

const NYT = tiimi([
  agentti('katselmus', { tila: 'toissa' }),
  agentti('lisays-1', { tila: 'tarvitsee', syy: 'lupapyyntö', alkoi: 5 }),
  agentti('bugijahti', {
    tila: 'toissa',
    alit: [{ id: 'a1', kuvaus: 'Verkkopelin metsästys', tyyppi: 'metsastaja', syvyys: 1, tila: 'toissa', aika: 1, toiminta: 'ajaa testiä', toimintaAika: 1, raportti: null }],
  }),
])

const RAPORTTI = { id: 'r1', aika: 1, otsikko: 'Kaikki valmista', pitka: true }

test('huomiota vaativat ovat yhteenvedossa ensin', () => {
  const osat = yhteenveto(tiimi([...NYT.agentit, agentti('designer', { tila: 'kaatunut' })]), 1).map(o => o.teksti)
  expect(osat).toEqual(['lisays-1 odottaa sinua', 'designer kaatunut', '2 töissä', '1 aliagentti', '1 uusi raportti'])
})

test('kapeassa ikkunassa nimien tilalla on määrä ja viimeiset osat jäävät pois', () => {
  expect(yhteenveto(NYT, 0, 41).map(o => o.teksti)).toEqual(['1 odottaa sinua', '2 töissä', '1 aliagentti'])
  expect(yhteenveto(NYT, 0, 30).map(o => o.teksti)).toEqual(['1 odottaa sinua', '2 töissä'])
})

test('sarakkeet ovat pisimmän tekstin levyiset', () => {
  expect(sarakkeet(NYT.agentit)).toEqual({ nimi: 9, tila: 25 })
})

test('kaatumisesta kerrotaan vasta toisella peräkkäisellä havainnolla', () => {
  const ennen = tiimi([agentti('a')]), kaatunut = tiimi([agentti('a', { tila: 'kaatunut' })])
  expect(tapahtumat(ennen, kaatunut)).toEqual([])
  expect(tapahtumat(kaatunut, kaatunut).map(i => i.laji)).toEqual(['kaatunut'])
  const taustalla = tiimi([agentti('a', { tila: 'kaatunut', ehkaTaustalla: 'ty' })]) // tiimi jatka ei avaisi sitä
  expect(tapahtumat(taustalla, taustalla).map(i => i.teksti)).toEqual(['a on suljettu, mutta sen keskustelu jatkuu taustalla: claude agents'])
})

test('lyhyestä kuittauksesta ei tule raportti-ilmoitusta', () => {
  const t = tiimi([agentti('a', { raportti: { ...RAPORTTI, pitka: false } }), agentti('b', { raportti: RAPORTTI })])
  expect(tapahtumat(t, t).map(i => i.teksti)).toEqual(['b: Kaikki valmista'])
})

test('lista avautuu, agentin raportti näkyy ja istunto avataan terminaaliin', async ($, on) => {
  const ajot: string[] = []
  const paneelit: string[] = []
  on('command.register', () => ({ value: { command: 'agentit' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.sleep', () => ({ value: undefined }))
  on('ui.open', (_, e) => { paneelit.push(e.id); return { value: { isPlaced: true } } })
  on('ui.panes', () => ({ value: [] }))
  on('ui.scroll', { plugin: '*' } as never, () => ({}))
  on('process.run', (_, e) => {
    ajot.push(e.argv.join(' ') + (e.init?.terminal ? ' [terminaali]' : ''))
    const stdout = e.argv[1] === 'johtaja' ? '/repo\n' : e.argv[1] === 'agentit' ? JSON.stringify(NYT)
      : e.argv[1] === 'lue' ? JSON.stringify({ raportit: [{ id: 'r2', aika: 2, laji: 'raportti', kenelle: '', teksti: 'Uusin raportti' }, { id: 'r1', aika: 1, laji: 'raportti', kenelle: '', teksti: 'Vanha raportti' }], vaiheet: [{ aika: 1, laji: 'teko', teksti: 'ajoi testit' }] }) : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'agentit', args: '' } as never)

  const lista = await $.ui.mount({ ...BAND, requestId: 'band' } as never)
  expect((await lista.findAll({ type: 'Text' })).map((x: any) => x.text).join('|')).toContain('1 aliagentti · ')
  await lista.press({ key: 'katselmus' })
  expect(paneelit).toEqual(['tiimi-agentti'])
  expect(ajot).toContain('tiimi lue sid-katselmus')

  const paneeli = await $.ui.mount({
    plugin: 'tiimi-agentit', component: 'Pane', surface: 'terminal', requestId: 'tiimi-agentti',
    props: { title: 'katselmus', isFocused: true, bodyColumns: 100, placement: 'full', scroll: { offset: 0, bodyRows: 20 }, view: {} },
  } as never)
  expect(await paneeli.find({ type: 'Text', text: /1\/2/ })).toBeDefined()
  await paneeli.press({ key: 'vanhempi' })
  expect(await paneeli.find({ type: 'Text', text: /2\/2/ })).toBeDefined()
  await paneeli.press({ key: 'vaiheet' })
  expect(await paneeli.find({ type: 'Text', text: /ajoi testit/ })).toBeDefined()
  await paneeli.press({ key: 'istunto' })
  expect(ajot).toContain('tiimi avaa katselmus [terminaali]')

  // Aliagentin raportti avataan agentin näkymästä, ja siitä pääsee takaisin.
  await lista.press({ key: 'bugijahti' }); await paneeli.press({ key: 'ali-a1' })
  expect(ajot).toContain('tiimi lue sid-bugijahti a1'); expect(await paneeli.find({ type: 'Text', text: /bugijahti › Verkkopelin metsästys/ })).toBeDefined()
  expect(await paneeli.find({ key: 'ali-a1' })).toBeUndefined()
  await paneeli.press({ key: 'palaa' }); expect(await paneeli.find({ key: 'ali-a1' })).toBeDefined()
})

test('agentin rivi kertoo aliagenttien määrän', () => {
  const ali = (id: string, tila: 'toissa' | 'valmis') => ({ id, kuvaus: id, tyyppi: '', syvyys: 1, tila, aika: 1, toiminta: '', toimintaAika: 1, raportti: null })
  expect(aliagentteja(agentti('a'))).toBe('')
  expect(aliagentteja(agentti('a', { alit: [ali('x', 'valmis')] }))).toBe('1 aliagentti · ')
  expect(aliagentteja(agentti('a', { alit: [ali('x', 'valmis'), ali('y', 'toissa')] }))).toBe('2 aliagenttia · ')
})

test('muussa istunnossa lista ei näy eikä mitään seurata', async ($, on) => {
  const ajot: string[] = []
  on('command.register', () => ({ value: { command: 'agentit' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's2' }))
  on('process.run', (_, e) => { ajot.push(e.argv.join(' ')); return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  await $.session.start({ cwd: '/muu', surface: 'terminal', isInteractive: true })
  const lista = await $.ui.mount({ ...BAND, requestId: 'band' } as never)
  expect(await lista.find({ key: 'nayta' })).toBeUndefined()
  expect(ajot).toEqual(['tiimi johtaja --onko s2'])
})

// Johtajan istunto, jonka tila ja kello ovat testin hallinnassa.
const johtaja = async ($: any, on: any, alku: Tiimi, koodi = 0) => {
  const y = { nyt: alku, koodi, lukukoodi: 0, avaus: 0, syy: '', valilehti: 1, valilehdet: [] as string[], katselu: null as Promise<void> | null, luetut: [] as string[], paneelit: [] as { id: string; isFocused?: boolean }[], toastit: [] as string[], loki: [] as string[], kello: mock.clock(on) }
  on('command.register', () => ({ value: { command: 'agentit' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('ui.panes', () => ({ value: y.paneelit }))
  on('ui.log', (_: any, e: any) => { y.loki.push(e.text ?? JSON.stringify(e)); return { value: undefined } })
  on('ui.toast', (_: any, e: any) => { y.toastit.push(e.text ?? JSON.stringify(e)); return { value: undefined } })
  on('process.run', (_: any, e: any) => {
    if (e.argv[1] === 'lue') y.luetut.push(e.argv[2])
    if (e.argv[2] === '--valilehti') { y.valilehdet.push(e.argv.join(' ')); return { value: { exitCode: y.valilehti, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } }
    if (e.argv[1] === 'avaa' && y.avaus < 0) throw new Error('kielto')
    if (e.argv[1] === 'avaa' && y.avaus === 0 && y.katselu) return y.katselu.then(() => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    return ({ value: {
    exitCode: e.argv[1] === 'agentit' ? y.koodi : e.argv[1] === 'avaa' ? y.avaus : e.argv[1] === 'lue' ? y.lukukoodi : 0, stdout: e.argv[1] === 'johtaja' ? '/repo\n' : JSON.stringify(e.argv[1] === 'lue' ? { raportit: [], vaiheet: [] } : y.nyt), stderr: e.argv[1] === 'avaa' ? y.syy : '', isStdoutTruncated: false, isStderrTruncated: false,
  } }) })
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'agentit', args: '' })
  let nro = 0
  const teksti = async (leveys = 100) => {
    const l = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: leveys }, requestId: `lista-${++nro}` })
    return (await l.findAll({ type: 'Text' })).map((x: any) => x.text).join(' | ')
  }
  return { ...y, aseta: (m: Partial<typeof y>) => Object.assign(y, m), teksti }
}

test('jatketun istunnon toisesta kaatumisesta kerrotaan', async ($, on) => {
  const y = await johtaja($, on, tiimi([agentti('a')]))
  y.aseta({ nyt: tiimi([agentti('a', { tila: 'kaatunut', alkoi: 100 })]) }); await y.kello.advance(20_000)
  expect(y.toastit.length).toBe(1)
  y.aseta({ nyt: tiimi([agentti('a')]) }); await y.kello.advance(10_000)
  y.aseta({ nyt: tiimi([agentti('a', { tila: 'kaatunut', alkoi: 200 })]) }); await y.kello.advance(20_000)
  expect(y.toastit.length).toBe(2)
  y.aseta({ nyt: tiimi([agentti('a', { tila: 'kaatunut', alkoi: 200, yritys: '7' })]) }); await y.kello.advance(20_000) // jatko, joka ei ehtinyt käynnistyä
  expect(y.toastit.length).toBe(3)
})

test('uusien raporttien määrä pienenee, kun aliagentti poistuu listalta', async ($, on) => {
  const y = await johtaja($, on, tiimi([agentti('a')]))
  y.aseta({ nyt: tiimi([agentti('a', { alit: [{ id: 'x', kuvaus: 'X', tyyppi: '', syvyys: 1, tila: 'valmis', aika: 1, toiminta: '', toimintaAika: 1, raportti: RAPORTTI }] })]) }); await y.kello.advance(10_000)
  expect(await y.teksti()).toContain('1 uusi raportti')
  y.aseta({ nyt: tiimi([agentti('a')]) }); await y.kello.advance(10_000)
  expect(await y.teksti()).not.toContain('uusi raportti')
})

test('kun tilaa ei saada luettua, lista kertoo olevansa vanhentunut', async ($, on) => {
  const y = await johtaja($, on, tiimi([agentti('a')]))
  y.aseta({ koodi: 1 }); await y.kello.advance(5000)
  expect(await y.teksti()).not.toContain('Tilaa ei saada luettua')
  await y.kello.advance(15_000); expect(await y.teksti()).toContain('Tilaa ei saada luettua')
  y.aseta({ koodi: 0 }); await y.kello.advance(10_000); expect(await y.teksti()).not.toContain('Tilaa ei saada luettua')
})

test('kun tilaa ei saada kertaakaan luettua, komento kertoo syyn eikä neuvo käynnistämään tiimiä', async ($, on) => {
  const y = await johtaja($, on, tiimi([agentti('a')]), 1)
  const { text } = await $.command.run({ command: 'agentit', args: '' } as never) as unknown as { text: string }
  expect(text).toContain('Tiimin tilaa ei voitu lukea: tiimi agentit: paluuarvo 1'); expect(y.toastit).toEqual([])
})

test('avoin raportti seuraa vaihtunutta tunnistetta ja kertoo lukuvirheestä', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const y = await johtaja($, on, tiimi([agentti('a')]))
  y.aseta({ paneelit: [{ id: 'tiimi-agentti' }] })
  const lista = await $.ui.mount({ ...BAND, requestId: 'band' } as never)
  const painallus = lista.press({ key: 'a' }); await y.kello.advance(100); await painallus
  const paneeli = async () => {
    const l = await $.ui.mount({ plugin: 'tiimi-agentit', component: 'Pane', surface: 'terminal', requestId: 'tiimi-agentti',
      props: { title: 'a', isFocused: true, bodyColumns: 100, placement: 'full', scroll: { offset: 0, bodyRows: 20 }, view: {} } } as never)
    const teksti = (await l.findAll({ type: 'Text' })).map((x: any) => x.text).join(' | ')
    await l.unmount(); return teksti
  }
  expect(y.luetut.at(-1)).toBe('sid-a')
  y.aseta({ nyt: tiimi([agentti('a', { sid: 'uusi' })]) }); await y.kello.advance(10_000); expect(y.luetut.at(-1)).toBe('uusi')
  // Avoinna oleva raportti ei ole uusi, vaikka tunniste vaihtuisi samalla haulla.
  y.aseta({ nyt: tiimi([agentti('a', { sid: 'uusin', raportti: { id: 'r1', aika: 1, otsikko: 'Valmis', pitka: true } })]) }); await y.kello.advance(10_000)
  expect(y.luetut.at(-1)).toBe('uusin'); expect(await y.teksti()).not.toContain('uusi raportti')
  expect(await paneeli()).not.toContain('Lokia ei voitu lukea')
  y.aseta({ lukukoodi: 1 }); await y.kello.advance(10_000); expect(await paneeli()).toContain('Lokia ei voitu lukea')
  y.aseta({ lukukoodi: 0 }); await y.kello.advance(10_000); expect(await paneeli()).not.toContain('Lokia ei voitu lukea')
})

test('agentin rivi mahtuu kapeaan ikkunaan', async ($, on) => {
  await johtaja($, on, tiimi([agentti('suorituskykyvahti', { tila: 'tarvitsee', syy: 'avoin valintaikkuna', toiminta: 'z'.repeat(99) })]))
  const l = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 40 }, requestId: 'kapea' } as never)
  const rivi = await l.find({ key: 'suorituskykyvahti' }) as unknown as { text: string }
  expect([...rivi.text].length).toBeLessThanOrEqual(40)
})

// Agentin näkymä on auki koko ruudulla: toast jäisi sen alle.
const avattuNakyma = async ($: any, on: any) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const y = await johtaja($, on, tiimi([agentti('a'), agentti('b')]))
  const lista = await $.ui.mount({ ...BAND, requestId: 'band' } as never)
  const painallus = lista.press({ key: 'a' }); await y.kello.advance(100); await painallus
  const paneeli = await $.ui.mount({
    plugin: 'tiimi-agentit', component: 'Pane', surface: 'terminal', requestId: 'tiimi-agentti',
    props: { title: 'a', isFocused: true, bodyColumns: 100, placement: 'full', scroll: { offset: 0, bodyRows: 20 }, view: {} },
  } as never)
  const teksti = async () => (await paneeli.findAll({ type: 'Text' })).map((x: any) => x.text).join(' | ')
  return { ...y, paneeli, teksti }
}

test('näkymä avataan uudestaan, jos näppäimistö jäi syöttöriville', async ($, on) => {
  let avauksia = 0
  on('ui.open', () => { avauksia++; y.aseta({ paneelit: [{ id: 'tiimi-agentti', isFocused: avauksia > 1 }] }); return { value: { isPlaced: true } } })
  const y = await johtaja($, on, tiimi([agentti('a')])), lista = await $.ui.mount({ ...BAND, requestId: 'band' } as never)
  const painallus = lista.press({ key: 'a' }); await y.kello.advance(100); await y.kello.advance(300); await painallus
  expect(avauksia).toBe(2)
})

test('kun katsottu agentti suljetaan, siitä kerrotaan näkymässä', async ($, on) => {
  const { aseta, paneeli, teksti } = await avattuNakyma($, on)
  await paneeli.press({ key: 'istunto' }); expect(await teksti()).not.toContain('suljettiin')
  aseta({ nyt: tiimi([agentti('b')]) }); await paneeli.press({ key: 'istunto' })
  expect(await teksti()).toContain('a suljettiin')
})

test('painallus päättyy heti, vaikka istuntoa katsotaan pitkään', async ($, on) => {
  const { aseta, paneeli, teksti } = await avattuNakyma($, on)
  let sulje = () => {}
  aseta({ katselu: new Promise<void>(r => { sulje = r }), nyt: tiimi([agentti('b')]) })
  await paneeli.press({ key: 'istunto' }); expect(await teksti()).not.toContain('suljettiin') // katselu on yhä kesken
  sulje(); for (let i = 0; i < 50 && !(await teksti()).includes('suljettiin'); i++) await Promise.resolve()
  expect(await teksti()).toContain('a suljettiin')
})

test('kun istuntoa ei voi avata, näkymä kertoo sen ja neuvoo toisen tavan', async ($, on) => {
  const { aseta, paneeli, teksti } = await avattuNakyma($, on)
  aseta({ avaus: -1 }); await paneeli.press({ key: 'istunto' })
  expect(await teksti()).toContain('ei anna avata istuntoa juuri nyt'); expect(await teksti()).toContain('tiimi avaa a (')
  aseta({ avaus: 1, syy: 'tiimi: tämä komento tarvitsee terminaalin' }); await paneeli.press({ key: 'istunto' }); expect(await teksti()).toContain('Istuntoa a ei voitu avata · palauta')
  aseta({ syy: 'tiimi: a on siirretty toiseen tmux-istuntoon: muu' }); await paneeli.press({ key: 'istunto' }); expect(await teksti()).toContain('ei voitu avata: a on siirretty toiseen tmux-istuntoon: muu |')
  aseta({ syy: 'tiimi: a työskentelee taustalla ilman ruutua. Palauta se: tiimi jatka' }); await paneeli.press({ key: 'istunto' }); expect(await teksti()).toContain('ilman ruutua. Palauta se: tiimi jatka |') // neuvo vain kerran
  aseta({ syy: 'tiimi: istunnon a keskustelu jatkuu taustalla: claude agents' }); await paneeli.press({ key: 'istunto' }); expect(await teksti()).toContain('jatkuu taustalla: claude agents |') // tiimi jatka ei avaisi sitä
  aseta({ avaus: 0 }); await paneeli.press({ key: 'istunto' }); expect(await teksti()).not.toContain('avata') // onnistunut avaus poistaa ilmoituksen
})

test('kun Claude Code ei anna terminaalia, istunto avautuu uuteen välilehteen', async ($, on) => {
  const { aseta, paneeli, teksti, valilehdet } = await avattuNakyma($, on)
  await paneeli.press({ key: 'istunto' }); expect(valilehdet).toEqual([]) // terminaali saatiin: välilehteä ei tarvita
  aseta({ avaus: -1, valilehti: 0 }); await paneeli.press({ key: 'istunto' })
  expect(valilehdet).toEqual(['tiimi avaa --valilehti a'])
  expect(await teksti()).toContain('a avattiin uuteen välilehteen'); expect(await teksti()).not.toContain('ei anna avata')
})

test('sama virhe kirjataan keskusteluun vain kerran', async ($, on) => {
  const y = await johtaja($, on, tiimi([agentti('a')]))
  y.aseta({ koodi: 1 }); await y.kello.advance(60_000)
  expect(y.loki.length).toBe(1); expect(y.loki[0]).not.toContain('tiimi-agentit')
  y.aseta({ koodi: 0 }); await y.kello.advance(10_000)
  y.aseta({ koodi: 1 }); await y.kello.advance(60_000)
  expect(y.loki.length).toBe(2)
})
