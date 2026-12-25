// Yhteiset apufunktiot: tiedostojen ja lokien lukeminen ja prosessin tunnistaminen.
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs'

export const lueJson = polku => { try { return JSON.parse(readFileSync(polku, 'utf8')) } catch { return null } }
export const listaa = polku => { try { return readdirSync(polku) } catch { return [] } }
export const tiedot = polku => { try { return statSync(polku) } catch { return null } }
export const rivina = (teksti, enintaan = 160) => {
  const t = String(teksti ?? '').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim()
  return t.length > enintaan ? `${[...t].slice(0, enintaan - 1).join('')}…` : t
}
// Näkymä ei hyväksy ohjausmerkkejä sarkainta ja rivinvaihtoa lukuun ottamatta.
export const siisti = (teksti, enintaan) => {
  const t = String(teksti ?? '').replace(/\r\n?/g, '\n').replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
  return t.length > enintaan ? `${[...t.slice(0, enintaan)].join('')}\n\n… (katkaistu)` : t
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
const VALMIITA_ENINTAAN = 4 // istuntoa kohti

/** Käynnissä olevat ensin, sitten uusimmat valmiit. Ryhmä = aliagentti ja sen omat aliagentit, jotka pysyvät sen perässä. */
export function rajaaAliagentit(ryhmat) {
  let valmiita = 0
  return ryhmat
    .sort(([a], [b]) => (a.tila === 'toissa' ? 0 : 1) - (b.tila === 'toissa' ? 0 : 1) || b.aika - a.aika)
    .filter(([a]) => a.tila === 'toissa' || ++valmiita <= VALMIITA_ENINTAAN).flat()
}

// --- Prosessit ----------------------------------------------------------------------------------

/** Prosessin käynnistyshetki: erottaa saman numeron saaneen toisen ohjelman. */
export function kaynnistyshetki(pid) {
  try { const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] } catch { return '' }
}
export function elossa(pid, hetki) {
  try { process.kill(pid, 0) } catch { return false }
  return !hetki || !existsSync('/proc/self/stat') || kaynnistyshetki(pid) === String(hetki)
}
