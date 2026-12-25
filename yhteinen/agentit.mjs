#!/usr/bin/env node
// Tiimin agenttien tila ja lokit luettavassa muodossa. Vain lukee istuntojen lokeja: ei häiritse agentteja eikä kuluta tokeneita.
//   agentit.mjs tila <tilakansio> <repo> <tmux-istunto> [--json]   kaikki istunnot ja niiden aliagentit
//   agentit.mjs lue <istunnon tunniste> [<aliagentin tunniste>]    yhden agentin raportit ja työvaiheet (JSON)
// Kutsutaan komennolla "tiimi agentit" ja agenttilistan lisäosasta (~/.claude/tiimi/lisaosat/tiimi-agentit) ja näkymästä "tiimi katso".
// Claude Coden lokit luetaan tässä tiedostossa, Geminin (Antigravity CLI) lokit tiedostossa gemini.mjs.
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ika, jarjesta, NIMI, sarakkeet, tilanNimi, toiminta } from './esitys.mjs'
import * as gemini from './gemini.mjs'
import { elossa, listaa, loppurivit, lueJson, rajaaAliagentit, rivina, siisti, tiedot, VALMIS_NAKYY_MS } from './perus.mjs'

const KOTI = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const PROJEKTIT = join(KOTI, 'projects')
const PITKA_RAPORTTI = 300 // merkkiä: lyhyemmästä kuittauksesta ei ilmoiteta

function tyokalu(nimi, s = {}) {
  const tiedosto = basename(String(s.file_path ?? s.notebook_path ?? ''))
  switch (nimi) {
    case 'Bash': return rivina(s.description || String(s.command ?? '').replace(/^\s*cd [^&;\n]+(&&|;)\s*/, ''))
    case 'Read': return `luki tiedoston ${tiedosto}`
    case 'Edit': case 'NotebookEdit': return `muokkasi tiedostoa ${tiedosto}`
    case 'Write': return `kirjoitti tiedoston ${tiedosto}`
    case 'Agent': case 'Task': return `käynnisti aliagentin: ${rivina(s.description)}`
    case 'Skill': return `käytti taitoa ${rivina(s.skill)}`
    case 'CronCreate': return 'ajasti tarkistuksen'
    case 'CronDelete': return 'poisti ajastuksen'
    case 'TaskStop': return 'pysäytti taustatyön'
    case 'ToolSearch': return 'haki työkalun'
    case 'ListAgents': return 'katsoi muut istunnot'
    case 'Monitor': return `jäi seuraamaan: ${rivina(s.description)}`
    case 'AskUserQuestion': return `kysyi: ${rivina(s.questions?.[0]?.question)}`
    case 'WebSearch': return `haki verkosta: ${rivina(s.query)}`
    case 'WebFetch': return `luki verkkosivun ${rivina(s.url)}`
    default: return `työkalu ${String(nimi).replace(/^mcp__/, '').replace(/__/g, ' ')}`
  }
}

// Muuttaa lokirivit työvaiheiksi ja raporteiksi. Raportti = kierroksen viimeinen viesti, aliagentin luovutus tai viesti toiselle.
function tulkitse(rivit, paattynyt) {
  const vaiheet = [], raportit = []
  let ehdokas = null
  const raportoi = r => { if (r && r.teksti.trim()) raportit.push(r) }
  for (const rivi of rivit) {
    if (!rivi || rivi.startsWith('{"type":"api-request')) continue
    const kiinnostaa = rivi.includes('"assistant"') || rivi.includes('"turn_duration"') || rivi.includes('"type":"user"')
    if (!kiinnostaa) continue
    let j; try { j = JSON.parse(rivi) } catch { continue }
    const aika = Date.parse(j.timestamp) || 0
    if (j.type === 'system' && j.subtype === 'turn_duration') { raportoi(ehdokas); ehdokas = null; continue }
    const sisalto = j.message?.content
    if (j.type === 'assistant' && Array.isArray(sisalto)) {
      for (const osa of sisalto) {
        if (osa.type === 'text' && osa.text?.trim() && !/^No response requested\.?$/.test(osa.text.trim())) { // Claude Coden täyteteksti
          vaiheet.push({ aika, laji: 'puhe', teksti: osa.text })
          if (ehdokas && ehdokas.viesti === j.message.id) ehdokas.teksti += `\n\n${osa.text}`
          else ehdokas = { id: j.uuid, viesti: j.message.id, aika, laji: 'raportti', teksti: osa.text }
        } else if (osa.type === 'tool_use') {
          ehdokas = null
          const s = osa.input ?? {}
          if (osa.name === 'SubagentHandback') {
            raportoi({ id: j.uuid, aika, laji: 'raportti', teksti: String(s.message ?? '') })
            vaiheet.push({ aika, laji: 'valmis', teksti: 'luovutti loppuraportin' })
          } else if (osa.name === 'SendMessage') {
            const teksti = typeof s.message === 'string' ? s.message : JSON.stringify(s.message ?? '')
            raportoi({ id: j.uuid, aika, laji: 'viesti', kenelle: rivina(s.to, 60), teksti })
            vaiheet.push({ aika, laji: 'viesti', teksti: `viesti → ${rivina(s.to, 60)}: ${rivina(s.summary || teksti)}` })
          } else vaiheet.push({ aika, laji: 'teko', teksti: tyokalu(osa.name, s) })
        }
      }
    } else if (j.type === 'user' && typeof sisalto === 'string') {
      const lahde = j.origin?.kind
      if (lahde === 'task-notification') vaiheet.push({ aika, laji: 'tapahtuma', teksti: 'taustatyö valmistui' })
      else if (lahde === 'peer') vaiheet.push({ aika, laji: 'tapahtuma', teksti: 'sai viestin toiselta istunnolta' })
      else if (!j.isMeta) vaiheet.push({ aika, laji: 'ohje', teksti: `ohje: ${rivina(sisalto.replace(/<[^>]+>/g, ' '))}` })
    }
  }
  if (paattynyt) raportoi(ehdokas)
  return { vaiheet, raportit }
}

// Kasvattaa luettavaa osuutta, kunnes riittää: yhdellä rivillä voi olla megatavujen kuvakaappaus.
function lueLoki(tulkki, polku, paattynyt, riittaa, koot) {
  let tulos = { vaiheet: [], raportit: [] }
  for (const koko of koot) {
    const { rivit, kaikki } = loppurivit(polku, koko)
    tulos = tulkki(rivit, paattynyt)
    if (kaikki || riittaa(tulos)) break
  }
  return tulos
}

// Yhdellä rivillä Markdown-merkit vain häiritsevät: taulukon viivat, otsikot ja korostukset pois.
const vaiheRivina = (v, enintaan) => rivina(v.laji === 'puhe' ? v.teksti.replace(/^\s*\|?[\s:|-]*-{3}[\s:|-]*$/gm, '').replace(/^\s*\||\|\s*$/gm, '').replace(/ \| /g, ' · ').replace(/[#*`]/g, '') : v.teksti, enintaan)

function tiivistelma(tulkki, polku, paattynyt) {
  const { vaiheet, raportit, kysymys } = lueLoki(tulkki, polku, paattynyt, t => t.vaiheet.length > 0 && t.raportit.some(r => r.laji === 'raportti'), [256e3, 2e6, 12e6])
  const viimeinen = vaiheet.at(-1)
  const raportti = raportit.findLast(r => r.laji === 'raportti')
  return {
    toiminta: viimeinen ? vaiheRivina(viimeinen) : '',
    toimintaAika: viimeinen?.aika ?? 0,
    ...(kysymys ? { kysymys } : {}),
    raportti: raportti ? { id: raportti.id, aika: raportti.aika, otsikko: rivina(raportti.teksti.replace(/[#*`_>]/g, ''), 100), pitka: raportti.teksti.length >= PITKA_RAPORTTI } : null,
  }
}

function keskustelukansio(sid) {
  for (const p of listaa(PROJEKTIT)) if (existsSync(join(PROJEKTIT, p, `${sid}.jsonl`))) return join(PROJEKTIT, p)
  return null
}

// --- Istunnot -----------------------------------------------------------------------------------

// Claude Code kirjaa jokaisen istunnon tilan tiedostoon sessions/<pid>.json. Tiedosto voi jäädä kaatuneen jälkeen.
function elavatIstunnot() {
  const elavat = []
  for (const f of listaa(join(KOTI, 'sessions'))) {
    if (!/^\d+\.json$/.test(f)) continue
    const s = lueJson(join(KOTI, 'sessions', f))
    if (!s?.pid) continue
    if (!elossa(s.pid, s.procStart)) continue
    elavat.push(s)
  }
  return elavat
}

const odotuksenSyy = s => /permission|approv/i.test(s) ? 'lupapyyntö' : /input|question/i.test(s) ? 'kysymys' : 'avoin valintaikkuna'

function aliagentit(kansio, sid, istunto, muisti, nyt) {
  const hakemisto = join(kansio, sid, 'subagents')
  const kaikki = []
  for (const f of listaa(hakemisto)) {
    if (!f.endsWith('.meta.json')) continue
    const loki = join(hakemisto, f.replace('.meta.json', '.jsonl'))
    const st = tiedot(loki), mt = tiedot(join(hakemisto, f))
    if (!st || nyt - st.mtimeMs > 24 * 3600e3) continue
    const m = lueJson(join(hakemisto, f)) ?? {}
    // Valmiille agentille voi lähettää jatkoviestin: silloin loki kasvaa valmistumismerkinnän jälkeen.
    const valmis = m.finished === true && st.mtimeMs - mt.mtimeMs < 60e3
    const tila = valmis ? 'valmis' : istunto && st.mtimeMs > istunto.startedAt ? 'toissa' : 'keskeytynyt'
    if (tila !== 'toissa' && nyt - st.mtimeMs > VALMIS_NAKYY_MS) continue
    kaikki.push([{
      id: f.slice('agent-'.length, -'.meta.json'.length), kuvaus: rivina(m.description || m.name || m.agentType, 90),
      tyyppi: m.agentType ?? '', syvyys: m.spawnDepth ?? 1, tila, aika: Math.round(st.mtimeMs), ...muisti(loki, st, valmis),
    }])
  }
  return rajaaAliagentit(kaikki)
}

// Claude-tiimin istunnot. gemini.mjs antaa saman muodon Gemini-tiimille.
function claudeLahde(repo, muisti, nyt) {
  const elavat = elavatIstunnot()
  return (nimi, tunniste) => {
    // /clear vaihtaa istunnon tunnisteen, mutta nimi pysyy.
    const istunto = elavat.find(s => s.sessionId === tunniste) ?? elavat.find(s => s.name === `${repo}: ${nimi}`)
    const sid = istunto?.sessionId ?? tunniste
    const kansio = keskustelukansio(sid)
    const alit = kansio ? aliagentit(kansio, sid, istunto, muisti, nyt) : []
    let tila = ['odottaa', '']
    if (istunto?.status === 'waiting') tila = ['tarvitsee', odotuksenSyy(String(istunto.waitingFor ?? ''))]
    else if (istunto?.status === 'busy' || alit.some(x => x.tila === 'toissa')) tila = ['toissa', '']
    else if (istunto?.status === 'shell') tila = ['tausta', '']
    return { sid, elossa: Boolean(istunto), alkoi: istunto?.statusUpdatedAt ?? 0, loki: kansio && join(kansio, `${sid}.jsonl`), alit, tila }
  }
}

export const tiiminOhjelma = tilakansio => { try { return readFileSync(join(tilakansio, 'ohjelma'), 'utf8').trim() } catch { return 'claude' } }

export function tila(tilakansio, repo, tmuxIstunto) {
  const nyt = Date.now()
  const muistiPolku = join(tilakansio, 'agentit.json')
  const vanha = lueJson(muistiPolku) ?? {}, uusi = { lokit: {}, nahty: {} }
  // Lokia ei lueta uudestaan, jos se ei ole muuttunut: joutilas istunto ei maksa mitään.
  const onGemini = tiiminOhjelma(tilakansio) === 'gemini'
  const muisti = (loki, st, paattynyt) => {
    const avain = `${st.size}:${Math.round(st.mtimeMs)}:${paattynyt ? 1 : 0}`
    const ennen = vanha.lokit?.[loki]
    let yhteenveto = ennen?.avain === avain ? ennen.yhteenveto : null
    if (!yhteenveto) try { yhteenveto = tiivistelma(onGemini ? gemini.tulkitse : tulkitse, loki, paattynyt) } catch { yhteenveto = { toiminta: '', toimintaAika: 0, raportti: null } }
    if (!yhteenveto.raportti && ennen?.yhteenveto.raportti) yhteenveto.raportti = ennen.yhteenveto.raportti
    uusi.lokit[loki] = { avain, yhteenveto }
    return yhteenveto
  }
  let ikkunat = []
  try {
    ikkunat = execFileSync('tmux', ['list-windows', '-t', `=${tmuxIstunto}`, '-F', '#{window_name}'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')
  } catch { /* tiimi ei ole käynnissä */ }
  const lahde = onGemini ? gemini.lahde(tilakansio, muisti, nyt) : claudeLahde(repo, muisti, nyt)
  const lopetettu = existsSync(join(tilakansio, 'lopetettu'))
  const agentit = []
  let kokoonpano = ''
  try { kokoonpano = readFileSync(join(tilakansio, 'kokoonpano.tsv'), 'utf8') } catch { /* ei vielä tiimiä */ }
  for (const rivi of kokoonpano.split('\n')) {
    const [nimi, tunniste] = rivi.split('\t')
    if (!nimi || !tunniste) continue
    const { sid, elossa: kaynnissa, alkoi, loki, alit, tila: [nykyinen, syy], jumissa, kaynnistyy } = lahde(nimi, tunniste)
    const ikkuna = ikkunat.includes(nimi)
    if (kaynnissa || (vanha.nahty?.[nimi] === tunniste && ikkuna)) uusi.nahty[nimi] = tunniste
    const st = loki && tiedot(loki)
    const a = { nimi, sid, ikkuna, tila: nykyinen, syy, alkoi, ...(st ? muisti(loki, st, false) : { toiminta: '', toimintaAika: 0, raportti: null }), alit }
    if (!kaynnissa) {
      a.syy = ''
      a.tila = lopetettu ? 'suljettu' : ikkuna && (kaynnistyy || vanha.nahty?.[nimi] !== tunniste) ? 'kaynnistyy' : 'kaatunut'
      if (a.tila === 'kaynnistyy' && jumissa) { a.tila = 'tarvitsee'; a.syy = 'käynnistys ei etene' }
    }
    agentit.push(a)
  }
  let paatokset = []
  try { paatokset = readFileSync(join(tilakansio, 'paatokset.tsv'), 'utf8').split('\n').filter(Boolean).map(r => { const [aika, kuka, kysymys] = r.split('\t'); return { id: `${aika}:${kuka}:${kysymys}`.slice(0, 200), kuka: kuka?.replace(`${repo}: `, ''), kysymys: rivina(kysymys, 200) } }) } catch { /* ei jonoa */ }
  try { writeFileSync(`${muistiPolku}.${process.pid}`, JSON.stringify(uusi)); renameSync(`${muistiPolku}.${process.pid}`, muistiPolku) } catch { /* välimuisti ei ole välttämätön */ }
  return { aika: nyt, kaynnissa: ikkunat.length > 0, lopetettu, agentit, paatokset }
}

// --- Yhden agentin lukunäkymä -------------------------------------------------------------------

export function lue(sid, aliagentti) {
  if (![sid, aliagentti ?? 'a'].every(t => /^[\w-]+$/.test(t))) throw new Error('virheellinen tunniste')
  const geminiLoki = gemini.loki(aliagentti || sid)
  const kansio = keskustelukansio(sid)
  if (!kansio && !existsSync(geminiLoki)) return { raportit: [], vaiheet: [] }
  const loki = !kansio ? geminiLoki : aliagentti ? join(kansio, sid, 'subagents', `agent-${aliagentti}.jsonl`) : join(kansio, `${sid}.jsonl`)
  if (!existsSync(loki)) return { raportit: [], vaiheet: [] }
  const paattynyt = Boolean(aliagentti && lueJson(loki.replace(/\.jsonl$/, '.meta.json'))?.finished)
  const t = lueLoki(kansio ? tulkitse : gemini.tulkitse, loki, paattynyt, x => x.raportit.length >= 20 && x.vaiheet.length >= 150, [2e6, 12e6, 40e6])
  let tilaa = 200e3
  const raportit = []
  for (const r of t.raportit.slice(-30).reverse()) { // uusin ensin
    const teksti = siisti(r.teksti, 40e3)
    if ((tilaa -= teksti.length) < 0) break
    raportit.push({ id: r.id, aika: r.aika, laji: r.laji, kenelle: r.kenelle ?? '', teksti })
  }
  return { raportit, vaiheet: t.vaiheet.slice(-150).map(v => ({ aika: v.aika, laji: v.laji, teksti: vaiheRivina(v, 400) })) }
}

// --- Tuloste ------------------------------------------------------------------------------------

function main([komento, ...arvot]) {
  if (komento === 'tila') {
    const t = tila(arvot[0], arvot[1], arvot[2])
    if (arvot.includes('--json')) process.stdout.write(JSON.stringify(t))
    else {
      const s = sarakkeet(t.agentit)
      for (const a of jarjesta(t.agentit)) {
        console.log(`${a.nimi.padEnd(s.nimi)}  ${tilanNimi(a).padEnd(s.tila)}  ${ika(t.aika, a.toimintaAika).padEnd(6)}  ${rivina(toiminta(a), 90)}`.trimEnd())
        for (const x of a.alit) console.log(`${'  '.repeat(x.syvyys)}└ ${x.kuvaus}: ${NIMI[x.tila]}${x.tila === 'toissa' ? ` · ${rivina(x.toiminta, 60)}` : ''}`)
      }
      if (!t.agentit.length) console.log('Tiimiä ei ole käynnistetty.')
      if (t.paatokset.length) console.log(`\nPäätösjonossa ${t.paatokset.length === 1 ? '1 kysymys' : `${t.paatokset.length} kysymystä`}: tiimi paatos lista`)
    }
  } else if (komento === 'lue' && arvot[0]) process.stdout.write(JSON.stringify(lue(arvot[0], arvot[1])))
  else { console.error('agentit.mjs tila <tilakansio> <repo> <tmux-istunto> [--json] | lue <istunto> [<aliagentti>]'); process.exit(1) }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
