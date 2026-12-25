// Näkymien tekstit: leveys sarakkeina, yhteenveto ja Markdown. Aja: node --test testit/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kello, lyhenna, nappainrivi, sarakkeita, tayta, yhteenveto } from '../yhteinen/esitys.mjs'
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
  // Osa, joka ei mahdu, jää pois kokonaan. Huomiota vaativat jäävät aina.
  assert.equal(teksti(60), '1 odottaa sinua · 1 kaatunut · 1 päätös sinulle · 0 töissä')
  assert.equal(teksti(20), '1 odottaa sinua · 1 kaatunut · 1 päätös sinulle')
  assert.deepEqual(yhteenveto({ lopetettu: true, paatokset: [], agentit: [agentti('a', 'suljettu'), agentti('b', 'suljettu')] }), [['2 suljettua', false]])
})

test('näppäinohje, joka ei mahdu, jää pois kokonaan', () => {
  assert.equal(nappainrivi(['Esc takaisin', false, 'a istunto', 'q lopeta'], 80), 'Esc takaisin · a istunto · q lopeta')
  assert.equal(nappainrivi(['Esc takaisin', false, 'a istunto', 'q lopeta'], 30), 'Esc takaisin · a istunto')
})

test('vanhan raportin ajassa on päivä', () => {
  const nyt = new Date(2026, 0, 2, 8, 0).getTime()
  assert.equal(kello(new Date(2026, 0, 2, 7, 5).getTime(), nyt), '07.05'); assert.equal(kello(new Date(2026, 0, 1, 23, 5).getTime(), nyt), '1.1. 23.05')
})

test('Markdown: merkinnät pois, taulukko linjassa ja luettelon jatkorivi sisennetty', () => {
  assert.deepEqual(ilmanVareja(markdown('## Kierros **1**\n| Tiedosto | Tila |\n| --- | :-: |\n| `a.ts` | ✅ |\n- yksi kaksi kolme neljä\n```\na | b\n```', 20)), [
    'Kierros 1', 'Tiedosto │ Tila', '─────────┼─────', 'a.ts     │ ✅', '• yksi kaksi kolme', '  neljä', '  a | b'])
})

test('mikään rivi ei ylitä leveyttä', () => {
  const pitka = '✅ testit läpi ja kaikki kunnossa '.repeat(5) + 'x'.repeat(100)
  for (const leveys of [80, 40, 16]) for (const r of ilmanVareja([...markdown(`${pitka}\n| ✅ Tila | Kuvaus |\n|---|---|\n| ei | ${pitka} |\n- **${pitka}**`, leveys), ...kappale(pitka, leveys, 7)])) assert.ok(sarakkeita(r) <= leveys, `${leveys}: ${r}`)
})
