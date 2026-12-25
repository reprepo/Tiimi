import { expect, test } from 'claude-code/testing'

import { sarakkeet, tapahtumat, yhteenveto } from '../hooks/tila'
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
  expect(await lista.find({ key: 'bugijahti/a1' })).toBeDefined()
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
