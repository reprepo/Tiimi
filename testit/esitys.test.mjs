// Näkymien tekstit: leveys sarakkeina, yhteenveto ja Markdown. Aja: node --test testit/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kello, lyhenna, sarakkeita, tayta, yhteenveto } from '../yhteinen/esitys.mjs'
import { kappale, markdown } from '../yhteinen/markdown.mjs'

const ilmanVareja = rivit => rivit.map(r => r.replace(/\x1b\[\d+m/g, ''))
const agentti = (nimi, tila, muut = {}) => ({ nimi, tila, syy: '', toiminta: '', alit: [], ...muut })

test('leveys lasketaan terminaalin sarakkeina', () => {
  assert.equal(sarakkeita('✅ työ'), 6); assert.equal(sarakkeita('a\u0308'), 1)
  assert.equal(lyhenna('✅✅✅', 5), '✅✅…'); assert.equal(sarakkeita(tayta('🚀 valmis', 20)), 20); assert.equal(tayta('pitkä teksti', 6), 'pitkä…')
})

test('yhteenveto: nimet, kun ne mahtuvat, muuten määrät', () => {
  const t = { paatokset: [{}], agentit: [agentti('lisays-1', 'tarvitsee'), agentti('siistija', 'kaatunut'), agentti('a', 'tausta'), agentti('b', 'tausta'), agentti('c', 'kaynnistyy')] }
  const teksti = leveys => yhteenveto(t, leveys).map(([x]) => x).join(' · ')
  assert.equal(teksti(), 'lisays-1 odottaa sinua · siistija kaatunut · 1 päätös sinulle · 0 töissä · 2 taustatyötä · 1 käynnistyy')
  assert.match(teksti(60), /^1 odottaa sinua · 1 kaatunut · /)
  assert.deepEqual(yhteenveto({ lopetettu: true, paatokset: [], agentit: [agentti('a', 'suljettu'), agentti('b', 'suljettu')] }), [['2 suljettua', false]])
})

test('vanhan raportin ajassa on päivä', () => {
  const nyt = new Date(2026, 0, 2, 8, 0).getTime()
  assert.equal(kello(new Date(2026, 0, 2, 7, 5).getTime(), nyt), '07.05'); assert.equal(kello(new Date(2026, 0, 1, 23, 5).getTime(), nyt), '1.1. 23.05')
})

test('Markdown: merkinnät pois, taulukko linjassa ja luettelon jatkorivi sisennetty', () => {
  assert.deepEqual(ilmanVareja(markdown('## Kierros **1**\n| Tiedosto | Tila |\n| --- | :-: |\n| `a.ts` | ✅ |\n- yksi kaksi kolme neljä\n```\na | b\n```', 20)), [
    'Kierros 1', 'Tiedosto │ Tila', '─────────┼─────', 'a.ts     │ ✅', '• yksi kaksi kolme', '  neljä', '  a | b'])
})

test('taulukon viivarivit: puuttuvat arvot näkyvät, eivätkä peräkkäiset viivat kaada näkymää', () => {
  assert.deepEqual(ilmanVareja(markdown('| Testi | Ennen |\n|---|---|\n| - | - |', 40)), ['Testi │ Ennen', '──────┼──────', '-     │ -'])
  assert.deepEqual(ilmanVareja(markdown('|---|---|\n|---|---|', 40)), ['--- │ ---', '────┼────'])
})

test('rivitys ei hukkaa leveitä merkkejä', () => {
  const ilmanValeja = t => t.replace(/\s/g, '')
  for (const teksti of ['✅ a ✅ testit läpi ja kaikki kunnossa '.repeat(4), '日本語'.repeat(40), '⚠️ sana '.repeat(30)]) for (const leveys of [80, 40, 1]) {
    for (const rivit of [markdown(teksti, leveys), kappale(teksti, leveys)]) assert.equal(ilmanValeja(ilmanVareja(rivit).join('')), ilmanValeja(teksti))
  }
})

test('mikään rivi ei ylitä leveyttä', () => {
  const pitka = '✅ testit läpi ja kaikki kunnossa '.repeat(5) + 'x'.repeat(100)
  for (const leveys of [80, 40, 16]) for (const r of ilmanVareja([...markdown(`${pitka}\n| ✅ Tila | Kuvaus |\n|---|---|\n| ei | ${pitka} |\n- **${pitka}**`, leveys), ...kappale(pitka, leveys, 7)])) assert.ok(sarakkeita(r) <= leveys, `${leveys}: ${r}`)
})
