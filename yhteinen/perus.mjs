// Yhteiset apufunktiot: tiedostojen ja lokien lukeminen ja prosessin tunnistaminen.
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs'

export const lueJson = polku => { try { return JSON.parse(readFileSync(polku, 'utf8')) } catch { return null } }
/** Tekstitiedoston sisältö; tyhjä, jos tiedostoa ei ole. */
export const lueTeksti = polku => { try { return readFileSync(polku, 'utf8') } catch { return '' } }
export const listaa = polku => { try { return readdirSync(polku) } catch { return [] } }
export const tiedot = polku => { try { return statSync(polku) } catch { return null } }
const MUOTOILU = /\u001b\[[0-9;?]*[A-Za-z]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g // terminaalin värit ja otsikot
export const rivina = (teksti, enintaan = 160) => {
  const t = String(teksti ?? '').replace(MUOTOILU, '').replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, ' ').trim()
  if (t.length <= enintaan) return t
  const merkit = [...t] // emoji on kaksi osaa, joita ei saa erottaa
  return merkit.length > enintaan ? `${merkit.slice(0, enintaan - 1).join('')}…` : t
}
// Näkymä ei hyväksy ohjausmerkkejä (U+0000–001F, U+007F–009F) sarkainta ja rivinvaihtoa lukuun ottamatta: yksikin piilottaa sen.
export const siisti = (teksti, enintaan) => {
  const t = String(teksti ?? '').replace(/\r\n?/g, '\n').replace(MUOTOILU, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
  return t.length > enintaan ? `${t.slice(0, enintaan).replace(/[\ud800-\udbff]$/, '')}\n\n… (katkaistu)` : t
}

// --- Lokin lukeminen ----------------------------------------------------------------------------

// Lukee tiedoston lopusta enintään <tavuja> ja palauttaa kokonaiset rivit. Lokit ovat jopa satoja megatavuja.
export function loppurivit(polku, tavuja) {
  const fd = openSync(polku, 'r')
  try {
    const koko = fstatSync(fd).size
    const alku = Math.max(0, koko - tavuja)
    const puskuri = Buffer.alloc(koko - alku)
    let luettu = 0
    while (luettu < puskuri.length) {
      const n = readSync(fd, puskuri, luettu, puskuri.length - luettu, alku + luettu)
      if (n === 0) break
      luettu += n
    }
    const rivit = puskuri.toString('utf8', 0, luettu).split('\n')
    if (alku > 0) rivit.shift() // ensimmäinen rivi on luultavasti katkennut
    return { rivit, kaikki: alku === 0 }
  } finally { closeSync(fd) }
}

// --- Aliagentit ---------------------------------------------------------------------------------

export const VALMIS_NAKYY_MS = 2 * 3600e3 // valmis aliagentti on listassa näin kauan
export const HILJAA_ENINTAAN_MS = 45 * 60e3 // aliagentti, jonka loki ei ole kasvanut tässä ajassa, on pysähtynyt
const VALMIITA_ENINTAAN = 4 // istuntoa kohti

export const joukossaToissa = ryhma => ryhma.some(x => x.tila === 'toissa')
/**
 * Käynnissä olevat ensin, sitten uusimmat valmiit. Ryhmä = aliagentti ja sen omat aliagentit, jotka pysyvät sen perässä.
 * Ryhmä on käynnissä, jos yksikin sen aliagentti on.
 */
export function rajaaAliagentit(ryhmat) {
  let valmiita = 0
  return ryhmat
    .sort((a, b) => (joukossaToissa(a) ? 0 : 1) - (joukossaToissa(b) ? 0 : 1) || b[0].aika - a[0].aika)
    .filter(r => joukossaToissa(r) || ++valmiita <= VALMIITA_ENINTAAN).flat()
}

// --- Prosessit ----------------------------------------------------------------------------------

export const KAYNNISTYS_KESTAA_MS = Number(process.env.TIIMI_KAYNNISTYS_KESTAA_MS) || 90e3

/** tmux-ikkunan prosessi: sen ikä ja onko agentti jo sulkeutunut, jolloin jäljellä on pelkkä komentorivi. */
export function ikkunanProsessi(pid) {
  try {
    const ika = Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]) * 1000 - Number(kaynnistyshetki(pid)) * 10 // hetki on sadasosasekunteina
    const lapsia = readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim() !== ''
    return { ika, sulkeutunut: !lapsia && ika > 3000 } // aivan alussa agentti ei ole vielä käynnistynyt
  } catch { return { ika: 0, sulkeutunut: false } }
}

/** Kenttä tiedostosta /proc/<pid>/stat, laskettuna ohjelman nimen jälkeen: 0 = tila. Tyhjä, jos prosessia ei ole. */
const prosessinTieto = (pid, kentta) => {
  try { const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[kentta] } catch { return '' }
}
/** Prosessin käynnistyshetki: erottaa saman numeron saaneen toisen ohjelman. */
export const kaynnistyshetki = pid => prosessinTieto(pid, 19)
// Agentin ruutu alkaa komennolla (bash -c … tai pitkänä tiedostosta), ja agentin sulkeuduttua sen tilalla on komentorivi.
export const komentorivilla = pid => { const valinta = lueTeksti(`/proc/${pid}/cmdline`).split('\0')[1] ?? ''; return valinta !== '-c' && !valinta.includes('/tiimi/komennot/') }
export const vanhempi = pid => Number(prosessinTieto(pid, 1))
export function elossa(pid, hetki) {
  try { process.kill(pid, 0) } catch { return false }
  if (/[ZX]/.test(prosessinTieto(pid, 0))) return false // päättynyt, mutta kukaan ei ole siivonnut sitä (säiliö)
  return !hetki || !existsSync('/proc/self/stat') || kaynnistyshetki(pid) === String(hetki)
}
