#!/usr/bin/env node
// Tiimin agenttien tila ja lokit luettavassa muodossa. Vain lukee istuntojen lokeja: ei häiritse agentteja eikä kuluta tokeneita.
//   agentit.mjs tila <tilakansio> <repo> <tmux-istunto> [--json]   kaikki istunnot ja niiden aliagentit
//   agentit.mjs lue <istunnon tunniste> [<aliagentin tunniste>]    yhden agentin raportit ja työvaiheet (JSON)
// Kutsutaan komennolla "tiimi agentit" ja agenttilistan lisäosasta (~/.claude/tiimi/lisaosat/tiimi-agentit).
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

const KOTI = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const PROJEKTIT = join(KOTI, 'projects')
const VALMIS_NAKYY_MS = 2 * 3600e3 // valmis aliagentti on listassa näin kauan
const VALMIITA_ENINTAAN = 4 // istuntoa kohti
const PITKA_RAPORTTI = 300 // merkkiä: lyhyemmästä kuittauksesta ei ilmoiteta

const lueJson = polku => { try { return JSON.parse(readFileSync(polku, 'utf8')) } catch { return null } }
const listaa = polku => { try { return readdirSync(polku) } catch { return [] } }
const tiedot = polku => { try { return statSync(polku) } catch { return null } }
const rivina = (teksti, enintaan = 160) => {
  const t = String(teksti ?? '').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim()
  return t.length > enintaan ? `${[...t].slice(0, enintaan - 1).join('')}…` : t
}
// Näkymä ei hyväksy ohjausmerkkejä sarkainta ja rivinvaihtoa lukuun ottamatta.
const siisti = (teksti, enintaan) => {
  const t = String(teksti ?? '').replace(/\r\n?/g, '\n').replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
  return t.length > enintaan ? `${[...t.slice(0, enintaan)].join('')}\n\n… (katkaistu)` : t
}

// --- Lokin lukeminen ----------------------------------------------------------------------------

// Lukee tiedoston lopusta enintään <tavuja> ja palauttaa kokonaiset rivit. Lokit ovat jopa satoja megatavuja.
function loppurivit(polku, tavuja) {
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
  return { vaiheet, raportit, kesken: ehdokas }
}

// Kasvattaa luettavaa osuutta, kunnes riittää: yhdellä rivillä voi olla megatavujen kuvakaappaus.
function lueLoki(polku, paattynyt, riittaa, koot) {
  let tulos = { vaiheet: [], raportit: [] }
  for (const koko of koot) {
    const { rivit, kaikki } = loppurivit(polku, koko)
    tulos = tulkitse(rivit, paattynyt)
    if (kaikki || riittaa(tulos)) break
  }
  return tulos
}

function tiivistelma(polku, paattynyt) {
  const { vaiheet, raportit } = lueLoki(polku, paattynyt, t => t.vaiheet.length > 0 && t.raportit.some(r => r.laji === 'raportti'), [256e3, 2e6, 12e6])
  const viimeinen = vaiheet.at(-1)
  const raportti = raportit.findLast(r => r.laji === 'raportti')
  return {
    toiminta: viimeinen ? rivina(viimeinen.laji === 'puhe' ? viimeinen.teksti.replace(/[#*`]/g, '') : viimeinen.teksti) : '',
    toimintaAika: viimeinen?.aika ?? 0,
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
  const elossa = []
  for (const f of listaa(join(KOTI, 'sessions'))) {
    if (!/^\d+\.json$/.test(f)) continue
    const s = lueJson(join(KOTI, 'sessions', f))
    if (!s?.pid) continue
    try {
      process.kill(s.pid, 0)
      if (s.procStart && existsSync('/proc/self/stat')) {
        const stat = readFileSync(`/proc/${s.pid}/stat`, 'utf8')
        if (stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] !== String(s.procStart)) continue // pid on jo toisen ohjelman
      }
    } catch { continue }
    elossa.push(s)
  }
  return elossa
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
    kaikki.push({
      id: f.slice('agent-'.length, -'.meta.json'.length), kuvaus: rivina(m.description || m.name || m.agentType, 90),
      tyyppi: m.agentType ?? '', syvyys: m.spawnDepth ?? 1, tila, aika: Math.round(st.mtimeMs), ...muisti(loki, st, valmis),
    })
  }
  kaikki.sort((a, b) => (a.tila === 'toissa' ? 0 : 1) - (b.tila === 'toissa' ? 0 : 1) || b.aika - a.aika)
  let valmiita = 0
  return kaikki.filter(a => a.tila === 'toissa' || ++valmiita <= VALMIITA_ENINTAAN)
}

function tila(tilakansio, repo, tmuxIstunto) {
  const nyt = Date.now()
  const muistiPolku = join(tilakansio, 'agentit.json')
  const vanha = lueJson(muistiPolku) ?? {}, uusi = { lokit: {}, nahty: {} }
  // Lokia ei lueta uudestaan, jos se ei ole muuttunut: joutilas istunto ei maksa mitään.
  const muisti = (loki, st, paattynyt) => {
    const avain = `${st.size}:${Math.round(st.mtimeMs)}:${paattynyt ? 1 : 0}`
    const ennen = vanha.lokit?.[loki]
    let yhteenveto = ennen?.avain === avain ? ennen.yhteenveto : null
    if (!yhteenveto) try { yhteenveto = tiivistelma(loki, paattynyt) } catch { yhteenveto = { toiminta: '', toimintaAika: 0, raportti: null } }
    if (!yhteenveto.raportti && ennen?.yhteenveto.raportti) yhteenveto.raportti = ennen.yhteenveto.raportti
    uusi.lokit[loki] = { avain, yhteenveto }
    return yhteenveto
  }
  let ikkunat = []
  try {
    ikkunat = execFileSync('tmux', ['list-windows', '-t', `=${tmuxIstunto}`, '-F', '#{window_name}'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')
  } catch { /* tiimi ei ole käynnissä */ }
  const elossa = elavatIstunnot()
  const lopetettu = existsSync(join(tilakansio, 'lopetettu'))
  const agentit = []
  let kokoonpano = ''
  try { kokoonpano = readFileSync(join(tilakansio, 'kokoonpano.tsv'), 'utf8') } catch { /* ei vielä tiimiä */ }
  for (const rivi of kokoonpano.split('\n')) {
    const [nimi, tunniste] = rivi.split('\t')
    if (!nimi || !tunniste) continue
    // /clear vaihtaa istunnon tunnisteen, mutta nimi pysyy.
    const istunto = elossa.find(s => s.sessionId === tunniste) ?? elossa.find(s => s.name === `${repo}: ${nimi}`)
    const sid = istunto?.sessionId ?? tunniste
    const kansio = keskustelukansio(sid)
    const ikkuna = ikkunat.includes(nimi)
    if (istunto || (vanha.nahty?.[nimi] === tunniste && ikkuna)) uusi.nahty[nimi] = tunniste
    const loki = kansio && join(kansio, `${sid}.jsonl`), st = loki && tiedot(loki)
    const alit = kansio ? aliagentit(kansio, sid, istunto, muisti, nyt) : []
    const a = { nimi, sid, ikkuna, tila: 'odottaa', syy: '', alkoi: istunto?.statusUpdatedAt ?? 0, ...(st ? muisti(loki, st, false) : { toiminta: '', toimintaAika: 0, raportti: null }), alit }
    if (!istunto) a.tila = lopetettu ? 'suljettu' : ikkuna && vanha.nahty?.[nimi] !== tunniste ? 'kaynnistyy' : 'kaatunut'
    else if (istunto.status === 'waiting') { a.tila = 'tarvitsee'; a.syy = odotuksenSyy(String(istunto.waitingFor ?? '')) }
    else if (istunto.status === 'busy' || alit.some(x => x.tila === 'toissa')) a.tila = 'toissa'
    else if (istunto.status === 'shell') a.tila = 'tausta'
    agentit.push(a)
  }
  let paatokset = []
  try { paatokset = readFileSync(join(tilakansio, 'paatokset.tsv'), 'utf8').split('\n').filter(Boolean).map(r => { const [aika, kuka, kysymys] = r.split('\t'); return { id: `${aika}:${kuka}:${kysymys}`.slice(0, 200), kuka: kuka?.replace(`${repo}: `, ''), kysymys: rivina(kysymys, 200) } }) } catch { /* ei jonoa */ }
  try { writeFileSync(`${muistiPolku}.${process.pid}`, JSON.stringify(uusi)); renameSync(`${muistiPolku}.${process.pid}`, muistiPolku) } catch { /* välimuisti ei ole välttämätön */ }
  return { aika: nyt, kaynnissa: ikkunat.length > 0, lopetettu, agentit, paatokset }
}

// --- Yhden agentin lukunäkymä -------------------------------------------------------------------

function lue(sid, aliagentti) {
  if (![sid, aliagentti ?? 'a'].every(t => /^[\w-]+$/.test(t))) throw new Error('virheellinen tunniste')
  const kansio = keskustelukansio(sid)
  if (!kansio) return { raportit: [], vaiheet: [] }
  const loki = aliagentti ? join(kansio, sid, 'subagents', `agent-${aliagentti}.jsonl`) : join(kansio, `${sid}.jsonl`)
  if (!existsSync(loki)) return { raportit: [], vaiheet: [] }
  const paattynyt = Boolean(aliagentti && lueJson(loki.replace(/\.jsonl$/, '.meta.json'))?.finished)
  const t = lueLoki(loki, paattynyt, x => x.raportit.length >= 20 && x.vaiheet.length >= 150, [2e6, 12e6, 40e6])
  let tilaa = 200e3
  const raportit = []
  for (const r of t.raportit.slice(-30).reverse()) { // uusin ensin
    const teksti = siisti(r.teksti, 40e3)
    if ((tilaa -= teksti.length) < 0) break
    raportit.push({ id: r.id, aika: r.aika, laji: r.laji, kenelle: r.kenelle ?? '', teksti })
  }
  return { raportit, vaiheet: t.vaiheet.slice(-150).map(v => ({ aika: v.aika, laji: v.laji, teksti: rivina(v.teksti, 400) })) }
}

// --- Tuloste ------------------------------------------------------------------------------------

const NIMET = { toissa: 'töissä', tausta: 'taustatyö käynnissä', odottaa: 'odottaa', tarvitsee: 'TARVITSEE SINUA', kaatunut: 'KAATUNUT', kaynnistyy: 'käynnistyy', suljettu: 'suljettu', valmis: 'valmis', keskeytynyt: 'keskeytynyt' }
const [komento, ...arvot] = process.argv.slice(2)
if (komento === 'tila') {
  const t = tila(arvot[0], arvot[1], arvot[2])
  if (arvot.includes('--json')) process.stdout.write(JSON.stringify(t))
  else {
    for (const a of t.agentit) {
      console.log(`${a.nimi.padEnd(18)} ${`${NIMET[a.tila]}${a.syy ? ` (${a.syy})` : ''}`.padEnd(22)} ${rivina(a.toiminta, 90)}`)
      for (const x of a.alit) console.log(`${'  '.repeat(x.syvyys)}└ ${x.kuvaus} — ${NIMET[x.tila]}${x.tila === 'toissa' ? `: ${rivina(x.toiminta, 60)}` : ''}`)
    }
    if (!t.agentit.length) console.log('Tiimiä ei ole käynnistetty.')
  }
} else if (komento === 'lue' && arvot[0]) process.stdout.write(JSON.stringify(lue(arvot[0], arvot[1])))
else { console.error('agentit.mjs tila <tilakansio> <repo> <tmux-istunto> [--json] | lue <istunto> [<aliagentti>]'); process.exit(1) }
