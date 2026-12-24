// Gemini-tiimin istunnot: Antigravity CLI:n (agy) lokit ja tilat samaan muotoon kuin Claude-istunnot (agentit.mjs).
// Istunnon tilan kirjaa sen oma tilarivi (tilarivi.mjs) tiedostoon <tilakansio>/gemini/<ikkuna>.json.
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { elossa, loppurivit, lueJson, rivina, tiedot } from './perus.mjs'

const KOTI = process.env.TIIMI_GEMINI_KOTI || join(homedir(), '.gemini', 'antigravity-cli')
const KAYNNISTYS_KESTAA_MS = 90e3
const VALMIS_NAKYY_MS = 2 * 3600e3
const VALMIITA_ENINTAAN = 4
const HILJAA_ENINTAAN_MS = 45 * 60e3 // aliagentti, jonka loki ei ole kasvanut tässä ajassa, on pysähtynyt

export const loki = sid => join(KOTI, 'brain', sid, '.system_generated', 'logs', 'transcript.jsonl')
export const tilatiedosto = (tilakansio, nimi) => join(tilakansio, 'gemini', `${nimi}.json`)

// Lokissa työkalujen arvot ovat JSON-merkkijonoja: "\"teksti\"", "30", "true".
const arvo = v => { if (typeof v !== 'string') return v; try { return JSON.parse(v) } catch { return v } }
const teksti = v => { const a = arvo(v); return typeof a === 'string' ? a : a === undefined ? '' : JSON.stringify(a) }

function tyokalu(nimi, s) {
  const tiedosto = basename(teksti(s.Path ?? s.AbsolutePath ?? s.TargetFile ?? ''))
  switch (nimi) {
    case 'run_command': return rivina(teksti(s.CommandLine).replace(/^\s*cd [^&;\n]+(&&|;)\s*/, ''))
    case 'read_file': return `luki tiedoston ${tiedosto}`
    case 'edit_file': return `muokkasi tiedostoa ${tiedosto}`
    case 'write_file': return `kirjoitti tiedoston ${tiedosto}`
    case 'invoke_subagent': return `käynnisti aliagentin: ${rivina(teksti(s.Role) || teksti(s.Prompt), 90)}`
    case 'manage_subagents': return 'tarkisti aliagentit'
    case 'manage_task': return 'tarkisti taustatyön'
    case 'schedule': return 'ajasti tarkistuksen'
    case 'update_steps': return 'päivitti työlistansa'
    case 'search_web': return `haki verkosta: ${rivina(teksti(s.query ?? s.Query))}`
    default: return `työkalu ${rivina(nimi, 60)}`
  }
}

/** Lokirivit työvaiheiksi ja raporteiksi. Raportti = viesti, johon vuoro päättyi, tai viesti toiselle agentille. */
export function tulkitse(rivit) {
  const vaiheet = [], raportit = [], alit = [], tilatut = []
  let kysymys = '', paattyi = false, luovutti = false
  for (const rivi of rivit) {
    let j; try { j = JSON.parse(rivi) } catch { continue }
    const aika = Date.parse(j.created_at) || 0, id = `${j.created_at}:${j.step_index}`
    kysymys = ''; paattyi = false
    if (j.type === 'PLANNER_RESPONSE') {
      const kutsut = j.tool_calls ?? [], puhe = j.content?.trim()
      if (puhe) {
        vaiheet.push({ aika, laji: 'puhe', teksti: puhe })
        if (!kutsut.length) { raportit.push({ id, aika, laji: 'raportti', teksti: puhe }); paattyi = true }
      }
      kutsut.forEach((k, i) => {
        const s = k.args ?? {}
        const viesti = k.name === 'run_command' && /\btiimi viesti\s+(?:"([^"]+)"|'([^']+)'|(\S+))\s+([\s\S]+)/.exec(teksti(s.CommandLine))
        if (k.name === 'ask_question') {
          kysymys = rivina(arvo(s.questions)?.[0]?.question) || 'kysymys'
          vaiheet.push({ aika, laji: 'teko', teksti: `kysyi: ${kysymys}` })
        } else if (k.name === 'send_message' || viesti) {
          const kenelle = viesti ? viesti[1] ?? viesti[2] ?? viesti[3] : 'aliagentti tai kutsuja'
          const sisalto = viesti ? viesti[4].replace(/^(["'])([\s\S]*)\1\s*$/, '$2') : teksti(s.Message)
          if (!viesti) luovutti = true
          raportit.push({ id: `${id}:${i}`, aika, laji: 'viesti', kenelle: rivina(kenelle, 60), teksti: sisalto })
          vaiheet.push({ aika, laji: 'viesti', teksti: `viesti → ${rivina(kenelle, 60)}: ${rivina(sisalto)}` })
        } else {
          if (k.name === 'invoke_subagent') tilatut.push(rivina(teksti(s.Role) || teksti(s.Prompt), 90))
          vaiheet.push({ aika, laji: 'teko', teksti: tyokalu(k.name, s) })
        }
      })
    } else if (j.type === 'USER_INPUT') {
      const ohje = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/.exec(j.content ?? '')?.[1] ?? j.content ?? ''
      const viesti = /^\[Viesti istunnolta "([^"]*)"/.exec(ohje)
      vaiheet.push(viesti ? { aika, laji: 'tapahtuma', teksti: `sai viestin: ${viesti[1]}` } : { aika, laji: 'ohje', teksti: `ohje: ${rivina(ohje)}` })
    } else if (j.type === 'SYSTEM_MESSAGE') {
      if (/sender=[\w-]{36}/.test(j.content ?? '')) vaiheet.push({ aika, laji: 'tapahtuma', teksti: /sender=[\w-]{36}\/task/.test(j.content) ? 'taustatyö eteni' : 'aliagentti lähetti viestin' })
    } else if (/^[\s\S]{0,200}Created the following subagent/.test(j.content ?? '')) {
      for (const m of j.content.matchAll(/"conversationId":\s*"([\w-]+)"/g)) alit.push({ id: m[1], kuvaus: tilatut.shift() ?? 'aliagentti', aika })
    }
  }
  return { vaiheet, raportit, kysymys, paattyi, luovutti, alit }
}

const lokinTiedot = new Map()
function lueKokonaan(polku, st) { // tilarivi ja katso kysyvät samaa lokia toistuvasti
  const avain = `${st.size}:${st.mtimeMs}`, ennen = lokinTiedot.get(polku)
  if (ennen?.avain === avain) return ennen.t
  let t; try { t = tulkitse(loppurivit(polku, 12e6).rivit) } catch { t = tulkitse([]) }
  lokinTiedot.set(polku, { avain, t })
  return t
}

function aliagentit(sid, vanhempiElossa, muisti, nyt, syvyys = 1) {
  const st = tiedot(loki(sid))
  if (!st) return []
  const kaikki = []
  for (const a of lueKokonaan(loki(sid), st).alit) {
    const polku = loki(a.id), ast = tiedot(polku)
    if (!ast) continue
    const hiljaa = nyt - ast.mtimeMs, t = lueKokonaan(polku, ast)
    // Vuoro voi päättyä myös taustatyön odotukseen: valmis vasta, kun tulos on luovutettu tai loki on hiljentynyt.
    const valmis = t.paattyi && (t.luovutti || hiljaa > 120e3)
    const tila = valmis ? 'valmis' : vanhempiElossa && hiljaa < HILJAA_ENINTAAN_MS ? 'toissa' : 'keskeytynyt'
    const omat = syvyys < 3 ? aliagentit(a.id, vanhempiElossa, muisti, nyt, syvyys + 1) : []
    if (tila === 'toissa' || hiljaa < VALMIS_NAKYY_MS) kaikki.push([{ id: a.id, kuvaus: a.kuvaus, tyyppi: '', syvyys, tila, aika: Math.round(ast.mtimeMs), ...muisti(polku, ast, valmis) }, ...omat])
  }
  kaikki.sort(([a], [b]) => (a.tila === 'toissa' ? 0 : 1) - (b.tila === 'toissa' ? 0 : 1) || b.aika - a.aika)
  let valmiita = 0
  return kaikki.filter(([a]) => a.tila === 'toissa' || ++valmiita <= VALMIITA_ENINTAAN).flat()
}

export function lahde(tilakansio, muisti, nyt) {
  return nimi => {
    const s = lueJson(tilatiedosto(tilakansio, nimi)) ?? {}
    const sid = /^[\w-]+$/.test(s.sid ?? '') ? s.sid : ''
    const jumissa = nyt - (s.kaynnistetty ?? nyt) > KAYNNISTYS_KESTAA_MS
    if (!sid) return { sid: '', elossa: false, alkoi: s.kaynnistetty ?? 0, loki: null, alit: [], tila: ['odottaa', ''], jumissa }
    const kaynnissa = s.pid > 0 && elossa(s.pid, s.hetki)
    const alit = aliagentit(sid, kaynnissa, muisti, nyt)
    const st = tiedot(loki(sid))
    let tila = ['odottaa', '']
    if (s.lupa) tila = ['tarvitsee', 'lupapyyntö']
    else if (s.tila === 'authenticating') tila = ['tarvitsee', 'kirjautuminen']
    else if (s.tila === 'error') tila = ['tarvitsee', 'virhe']
    else if (s.tila !== 'idle' && st && lueKokonaan(loki(sid), st).kysymys) tila = ['tarvitsee', 'kysymys']
    else if (s.tila !== 'idle' || alit.some(a => a.tila === 'toissa')) tila = ['toissa', '']
    return { sid, elossa: kaynnissa, alkoi: s.vaihtui ?? 0, loki: loki(sid), alit, tila, jumissa, kaynnistyy: s.pid === -1 }
  }
}
