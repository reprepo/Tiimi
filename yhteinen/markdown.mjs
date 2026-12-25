// Raporttien Markdown terminaaliin: otsikot, lihavointi, koodi, luettelot ja taulukot rivitettyinä annettuun leveyteen.
import { merkinLeveys, sarakkeita, vari } from './esitys.mjs'

const LIHAVA = 1, KOODI = 36

// Rivi merkkeinä, joilla on tyyli: rivitys ei silloin katkaise muotoilua.
function tyylita(teksti, pohja = 0) {
  const ulos = [], lisaa = (t, tyyli) => { for (const m of t) ulos.push([m, tyyli]) }
  let i = 0
  for (const o of teksti.matchAll(/`([^`]+)`|\*\*(.+?)\*\*/g)) {
    lisaa(teksti.slice(i, o.index), pohja)
    if (o[1] !== undefined) lisaa(o[1], KOODI); else for (const m of tyylita(o[2], LIHAVA)) ulos.push(m)
    i = o.index + o[0].length
  }
  lisaa(teksti.slice(i), pohja)
  return ulos
}
function varita(merkit) {
  let ulos = ''
  for (let i = 0; i < merkit.length;) {
    let j = i; while (j < merkit.length && merkit[j][1] === merkit[i][1]) j++
    ulos += vari(merkit[i][1], merkit.slice(i, j).map(([m]) => m).join('')); i = j
  }
  return ulos
}

/** Rivittää merkit; jatkorivit alkavat sisennyksellä. */
function rivita(merkit, leveys, sisennys = 0) {
  const ulos = []
  let jaljella = merkit, tilaa = leveys
  for (;;) {
    let raja = 0, n = 0
    while (raja < jaljella.length && (n += merkinLeveys(jaljella[raja][0])) <= tilaa) raja++
    if (raja === jaljella.length) break
    let vali = raja; while (vali > raja / 2 && jaljella[vali][0] !== ' ') vali--
    if (vali > raja / 2) raja = vali
    raja = Math.max(1, raja)
    ulos.push(jaljella.slice(0, raja)); jaljella = jaljella.slice(jaljella[raja]?.[0] === ' ' ? raja + 1 : raja); tilaa = Math.max(1, leveys - sisennys)
  }
  return [...ulos, jaljella].map((r, i) => (i ? ' '.repeat(sisennys) : '') + varita(r))
}
export const kappale = (teksti, leveys, sisennys = 0) => rivita([...teksti.replace(/\t/g, '  ')].map(m => [m, 0]), leveys, Math.min(sisennys, leveys >> 1))

const leveysOn = merkit => sarakkeita(merkit.map(([m]) => m).join(''))
const solut = r => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(s => tyylita(s.trim().replace(/\\\|/g, '|')))
const onErotin = r => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(r) && r.includes('|')

function taulukko(rivit, leveys) {
  // Vain toinen rivi on otsikon alaviiva: muut viivat ovat sisältöä, esimerkiksi puuttuvia arvoja.
  const data = rivit.filter((_, i) => i !== 1).map(solut), n = Math.max(...data.map(r => r.length))
  const levein = Array.from({ length: n }, (_, i) => Math.max(1, ...data.map(r => leveysOn(r[i] ?? []))))
  // Liian leveä taulukko: levein sarake kapenee, kunnes rivi mahtuu.
  const tilaa = leveys - 3 * (n - 1)
  if (tilaa < 6 * n) return data.flatMap(r => rivita(r.flatMap((s, i) => i ? [...' · '].map(m => [m, 0]).concat(s) : s), leveys, 2))
  while (levein.reduce((a, b) => a + b) > tilaa) levein[levein.indexOf(Math.max(...levein))]--
  return data.flatMap((r, nro) => {
    const osat = levein.map((l, i) => rivita(nro ? r[i] ?? [] : (r[i] ?? []).map(([m]) => [m, LIHAVA]), l)), pituudet = levein.map((l, i) => rivitaPituudet(r[i] ?? [], l))
    const korkeus = Math.max(...osat.map(o => o.length))
    const ulos = Array.from({ length: korkeus }, (_, k) => osat.map((o, i) => (o[k] ?? '') + ' '.repeat(levein[i] - (pituudet[i][k] ?? 0))).join(' │ ').trimEnd())
    return nro ? ulos : [...ulos, levein.map(l => '─'.repeat(l)).join('─┼─')]
  })
}
const rivitaPituudet = (merkit, leveys) => rivita(merkit.map(([m]) => [m, 0]), leveys).map(sarakkeita)

export function markdown(teksti, leveys) {
  const rivit = teksti.replace(/\t/g, '  ').split('\n'), ulos = []
  let koodissa = false
  for (let i = 0; i < rivit.length; i++) {
    const r = rivit[i]
    if (/^\s*```/.test(r)) { koodissa = !koodissa; continue }
    if (koodissa) { ulos.push(...rivita([...r].map(m => [m, KOODI]), leveys - 2).map(x => `  ${x}`)); continue }
    if (r.includes('|') && onErotin(rivit[i + 1] ?? '')) {
      let j = i + 2; while (j < rivit.length && rivit[j].includes('|')) j++
      ulos.push(...taulukko(rivit.slice(i, j), leveys)); i = j - 1; continue
    }
    const otsikko = /^#{1,6}\s+(.*)$/.exec(r)
    if (otsikko) { ulos.push(...rivita(tyylita(otsikko[1], LIHAVA), leveys)); continue }
    const kohta = /^(\s*)(?:[-*+]|(\d+[.)]))\s+(.*)$/.exec(r)
    if (kohta) {
      const alku = `${kohta[1]}${kohta[2] ?? '•'} `
      ulos.push(...rivita([...[...alku].map(m => [m, 0]), ...tyylita(kohta[3])], leveys, Math.min(alku.length, leveys >> 1))); continue
    }
    ulos.push(...rivita(tyylita(r), leveys))
  }
  return ulos
}
