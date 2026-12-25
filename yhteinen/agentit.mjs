#!/usr/bin/env node
// Tiimin agenttien tila ja lokit luettavassa muodossa. Vain lukee istuntojen lokeja: ei häiritse agentteja eikä kuluta tokeneita.
//   agentit.mjs tila <tilakansio> <repo> <tmux-istunto> [--json]   kaikki istunnot ja niiden aliagentit
//   agentit.mjs lue <istunnon tunniste> [<aliagentin tunniste>]    yhden agentin raportit ja työvaiheet (JSON)
// Kutsutaan komennolla "tiimi agentit" ja agenttilistan lisäosasta (~/.claude/tiimi/lisaosat/tiimi-agentit) ja näkymästä "tiimi katso".
// Claude Coden lokit luetaan tässä tiedostossa, Geminin (Antigravity CLI) lokit tiedostossa gemini.mjs.
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ika, jarjesta, listanTila, NIMI, sarakkeet, toiminta } from './esitys.mjs'
import * as gemini from './gemini.mjs'
import { elossa, HILJAA_ENINTAAN_MS, ikkunanProsessi, joukossaToissa, KAYNNISTYS_KESTAA_MS, kaynnistyshetki, komentorivilla, listaa, loppurivit, lueJson, lueTeksti, rajaaAliagentit, rivina, siisti, tiedot, VALMIS_NAKYY_MS, vanhempi } from './perus.mjs'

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
    case 'CronList': return 'tarkisti ajastukset'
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
  const vaiheet = [], raportit = [], pysaytetyt = {}
  let ehdokas = null
  const raportoi = r => { if (r && r.teksti.trim()) raportit.push(r) }
  for (const rivi of rivit) {
    if (!rivi || rivi.startsWith('{"type":"api-request')) continue
    if (rivi.startsWith('{"type":"queue-operation"')) {
      if (!rivi.includes('<task-notification>')) continue
      let j; try { j = JSON.parse(rivi) } catch { continue }
      if (j.operation === 'enqueue') kirjaaPysaytetyt(j, j.content, pysaytetyt)
      continue
    }
    if (rivi.includes('"commandMode":"task-notification"')) { // kesken vuoron saapunut ilmoitus
      let j; try { j = JSON.parse(rivi) } catch { continue }
      if (j.type === 'attachment') { kirjaaPysaytetyt(j, j.attachment?.prompt, pysaytetyt); continue }
    }
    const kiinnostaa = rivi.includes('"assistant"') || rivi.includes('"turn_duration"') || rivi.includes('"type":"user"')
    if (!kiinnostaa) continue
    let j; try { j = JSON.parse(rivi) } catch { continue }
    if (!j) continue
    const aika = Date.parse(j.timestamp) || 0
    if (j.type === 'system' && j.subtype === 'turn_duration') { raportoi(ehdokas); ehdokas = null; continue }
    const sisalto = j.message?.content
    if (j.type === 'assistant' && Array.isArray(sisalto)) {
      for (const osa of sisalto) {
        if (osa?.type === 'text' && osa.text?.trim() && !/^No response requested\.?$/.test(osa.text.trim())) { // Claude Coden täyteteksti
          vaiheet.push({ aika, laji: 'puhe', teksti: osa.text })
          if (ehdokas && ehdokas.viesti === j.message.id) ehdokas.teksti += `\n\n${osa.text}`
          else ehdokas = { id: j.uuid, viesti: j.message.id, aika, laji: 'raportti', teksti: osa.text }
        } else if (osa?.type === 'tool_use') {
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
      if (j.isCompactSummary) vaiheet.push({ aika, laji: 'tapahtuma', teksti: 'tiivisti keskustelunsa' })
      else if (lahde === 'task-notification') { // aliagentti saa ilmoitukset omista aliagenteistaan näin tai kesken vuoron
        kirjaaPysaytetyt(j, sisalto.slice(Math.max(0, sisalto.indexOf('<task-notification>'))), pysaytetyt) // alussa on ohjelman oma selite
        vaiheet.push({ aika, laji: 'tapahtuma', teksti: 'taustatyö valmistui' })
      }
      else if (lahde === 'peer') vaiheet.push({ aika, laji: 'tapahtuma', teksti: 'sai viestin toiselta istunnolta' })
      else if (!j.isMeta) vaiheet.push({ aika, laji: 'ohje', teksti: `ohje: ${rivina(sisalto.replace(/<[^>]+>/g, ' '))}` })
    }
  }
  if (paattynyt) raportoi(ehdokas)
  return { vaiheet, raportit, pysaytetyt }
}

// Kesken pysäytetty aliagentti ei saa valmistumismerkintää. Pysäytyksestä kertoo vain ilmoitus sen käynnistäjälle.
function kirjaaPysaytetyt(j, ilmoitus, pysaytetyt) {
  for (const osa of String(ilmoitus ?? '').split('</task-notification>')) { // samassa viestissä voi olla monta
    const alku = osa.trimStart().split('<summary>')[0] // loppu on vapaata tekstiä, jossa voi olla lainattu ilmoitus
    if (!alku.startsWith('<task-notification>') || !/<status>(killed|stopped|failed)</.test(alku)) continue
    for (const [, id] of alku.matchAll(/<task-id>([\w-]+)</g)) pysaytetyt[id] = Date.parse(j.timestamp) || 0
  }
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
const vaiheRivina = (v, enintaan) => rivina(v.laji === 'puhe' ? v.teksti.replace(/^[ \t:|-]*-{3}[ \t:|-]*$/gm, '').replace(/^[ \t]*\||\|[ \t]*$/gm, '').replace(/ \| /g, ' · ').replace(/[#*`]/g, '') : v.teksti, enintaan)

function tiivistelma(tulkki, polku, paattynyt) {
  const { vaiheet, raportit, kysymys, pysaytetyt } = lueLoki(tulkki, polku, paattynyt, t => t.vaiheet.length > 0 && t.raportit.some(r => r.laji === 'raportti'), [256e3, 2e6, 12e6])
  const viimeinen = vaiheet.at(-1)
  const raportti = raportit.findLast(r => r.laji === 'raportti')
  return {
    toiminta: viimeinen ? vaiheRivina(viimeinen) : '',
    toimintaAika: viimeinen?.aika ?? 0,
    ...(kysymys ? { kysymys } : {}), ...(pysaytetyt ? { pysaytetyt } : {}),
    raportti: raportti ? { id: raportti.id, aika: raportti.aika, otsikko: rivina(raportti.teksti.replace(/[#*`_>]/g, ''), 100), pitka: raportti.teksti.length >= PITKA_RAPORTTI } : null,
  }
}

function keskustelukansio(sid) {
  for (const p of listaa(PROJEKTIT)) if (existsSync(join(PROJEKTIT, p, `${sid}.jsonl`))) return join(PROJEKTIT, p)
  return null
}

// Taustalle siirretty keskustelu jatkuu uudella tunnisteella. Siitä kertoo vain vanhan lokin loppu. Jos vanhaa on sen jälkeen jatkettu, se on yhä oikea.
function siirto(sid) {
  const kansio = keskustelukansio(sid), rivit = kansio ? loppurivit(join(kansio, `${sid}.jsonl`), 256e3).rivit : []
  const kohta = rivit.findLastIndex(r => r.startsWith('{"type":"continued-in"'))
  if (kohta < 0 || rivit.slice(kohta).some(r => r.includes('"type":"assistant"'))) return null
  let j; try { j = JSON.parse(rivit[kohta]) } catch { return null }
  const uusi = j.continuedInSessionId
  return typeof uusi === 'string' && /^[\w-]+$/.test(uusi) && keskustelukansio(uusi) ? { uusi, aika: Date.parse(j.timestamp) || 0 } : null
}
function jatkunut(sid) {
  for (const nahty = new Set(); !nahty.has(sid);) { nahty.add(sid); sid = siirto(sid)?.uusi ?? sid }
  return sid
}

// Uusin keskustelu, jossa agentti on vastannut. /clear luo heti uuden tiedoston, jossa on vain viittaus edelliseen keskusteluun.
function jatkettavaKeskustelu(sid, nahty = new Set()) {
  const kansio = nahty.has(sid) ? null : keskustelukansio(sid)
  if (!kansio) return null
  nahty.add(sid)
  const polku = join(kansio, `${sid}.jsonl`)
  if (tiedot(polku).size > 5e6) return sid
  const rivit = readFileSync(polku, 'utf8').split('\n')
  if (rivit.some(r => r.includes('"type":"assistant"'))) return sid
  for (const rivi of rivit.filter(r => r.includes('"derived-from"'))) {
    let j; try { j = JSON.parse(rivi) } catch { continue }
    // Muut viittaukset vievät muualle: via "subprocess" on istunto, josta tämä käynnistettiin, eli tiimin johtaja.
    for (const { id } of (j.sessions ?? []).filter(s => s.via === 'clear')) { const loydetty = jatkettavaKeskustelu(id, nahty); if (loydetty) return loydetty }
  }
  return null
}

// --- Istunnot -----------------------------------------------------------------------------------

// Claude Code kirjaa jokaisen istunnon tilan tiedostoon sessions/<pid>.json. Tiedosto voi jäädä kaatuneen jälkeen.
function elavatIstunnot() {
  return listaa(join(KOTI, 'sessions')).filter(f => /^\d+\.json$/.test(f))
    .map(f => lueJson(join(KOTI, 'sessions', f))).filter(s => s?.pid && elossa(s.pid, s.procStart))
}

const odotuksenSyy = s => /permission|approv/i.test(s) ? 'lupapyyntö' : /input|question/i.test(s) ? 'kysymys' : 'avoin valintaikkuna'

// Valmiille aliagentille voi lähettää jatkoviestin: silloin loki kasvaa valmistumismerkinnän jälkeen.
function aliagentinMerkinta(loki) {
  const polku = loki.replace(/\.jsonl$/, '.meta.json'), m = lueJson(polku) ?? {}, st = tiedot(loki)
  return { m, st, valmis: m.finished === true && Boolean(st) && st.mtimeMs - (tiedot(polku)?.mtimeMs ?? 0) < 60e3 }
}

function aliagentit(kansio, sid, istunto, muisti, nyt) {
  const hakemisto = join(kansio, sid, 'subagents'), paaloki = join(kansio, `${sid}.jsonl`), paa = tiedot(paaloki)
  const loydetyt = [], kaikki = [], pysaytetyt = { ...(paa && muisti(paaloki, paa, false).pysaytetyt) }
  for (const f of listaa(hakemisto)) {
    if (!f.endsWith('.meta.json')) continue
    const loki = join(hakemisto, f.replace('.meta.json', '.jsonl'))
    const { m, st, valmis } = aliagentinMerkinta(loki), id = f.slice('agent-'.length, -'.meta.json'.length)
    if (!st || nyt - st.mtimeMs > 24 * 3600e3) continue
    const { pysaytetyt: omat, ...tiedoista } = muisti(loki, st, valmis)
    Object.assign(pysaytetyt, omat); loydetyt.push({ m, st, valmis, id, tiedoista })
  }
  for (const { m, st, valmis, id, tiedoista } of loydetyt) {
    // Pysäytettyäkin voi jatkaa: silloin loki kasvaa pysäytyksen jälkeen.
    const kesken = istunto && !valmis && st.mtimeMs > istunto.startedAt && st.mtimeMs > (pysaytetyt[id] ?? 0) + 5000
    kaikki.push({ vanhempi: m.parentAgentId, kesken, a: {
      id, kuvaus: rivina(m.description || m.name || m.agentType, 90), tyyppi: m.agentType ?? '', syvyys: m.spawnDepth ?? 1,
      tila: valmis ? 'valmis' : kesken && nyt - st.mtimeMs < HILJAA_ENINTAAN_MS ? 'toissa' : 'keskeytynyt', aika: Math.round(st.mtimeMs), ...tiedoista,
    } })
  }
  // Sisäkkäiset pysyvät vanhempansa alla. Vanhempi näkyy niin kauan kuin jokin sen aliagentti työskentelee.
  const lapset = id => kaikki.filter(x => x.vanhempi === id).map(ryhma).filter(r => r.length)
  const ryhma = ({ a, kesken }) => {
    const omat = rajaaAliagentit(lapset(a.id)), odottaaLasta = joukossaToissa(omat)
    if (kesken && odottaaLasta) a.tila = 'toissa' // lastaan odottavan oma loki ei kasva
    return a.tila === 'toissa' || nyt - a.aika < VALMIS_NAKYY_MS || odottaaLasta ? [a, ...omat] : []
  }
  const juuret = kaikki.filter(x => !kaikki.some(y => y !== x && y.a.id === x.vanhempi))
  return rajaaAliagentit(juuret.map(ryhma).filter(r => r.length))
}

// Istunnon hakemiston repo: toisen kansion samannimisen repon istunnolla on sama nimi. Tyhjä, jos repo ei selviä.
function reponGit(hakemisto) {
  for (let d = hakemisto; d && d !== dirname(d); d = dirname(d)) {
    const polku = join(d, '.git'), st = tiedot(polku)
    if (!st) continue
    try { return realpathSync(st.isDirectory() ? polku : resolve(d, /^gitdir: (.+?)(?:\/worktrees\/[^/]+)?\s*$/.exec(readFileSync(polku, 'utf8'))[1])) } catch { return '' }
  }
  return ''
}

const omassaRepossa = (hakemisto, oma) => { const g = reponGit(hakemisto); return hakemisto === oma || !g || !existsSync(oma) || g === realpathSync(oma) }

// bigint: suuri inode-numero pyöristyisi. Sama tunnus kuin komennon tiimi funktiossa tilan_tunnus.
const tilanTunnus = tilakansio => { try { const st = statSync(tilakansio, { bigint: true }); return `${st.dev}:${st.ino}` } catch { return '' } }

// Agentin oma TMUX_TMPDIR ei koske tiimin palvelimia (komennon tiimi TMUX_KANSIO).
const TMUX_YMPARISTO = { ...process.env, TMUX_TMPDIR: (process.env.TMUX_TMPDIR ?? '').replace(/\/tmux-[^/]*\/agentit$/, '') }

// Tiimin tmux-palvelin kuten komennon tiimi funktiossa valitse_palvelin: kirjattu tai oma palvelin, tai vanhalla versiolla käynnistetyn
// tiimin oletuspalvelin. Jos ruutuja ei ole kummallakaan, ratkaisee kirjatun palvelimen vastaus: ellei se vastaa, agentti voi olla elossa.
export function tiiminIkkunat(istunto, tilakansio) {
  const kirjattu = /^\d+ (.+)$/m.exec(lueTeksti(join(tilakansio, 'palvelin')))?.[1]
  const oma = palvelimenIkkunat(kirjattu ? ['-S', kirjattu] : ['-L', 'tiimi'], istunto, tilakansio); if (oma.size) return oma
  let vanha = palvelimenIkkunat([], istunto, tilakansio)
  if (!vanha.size && process.env.TMUX) vanha = palvelimenIkkunat(['-L', 'default'], istunto, tilakansio) // kutsuja voi olla tmuxissa, joka ei ole oletuspalvelin
  return vanha.size || !kirjattu ? vanha : oma
}

// Tmuxin ruudut vanhimmasta alkaen. vastasi on epätosi, jos tmuxiin ei pääse tai oma istunto puuttuu. Palvelin, joka ei ole käynnissä, on vastaus.
function lueRuudut(palvelin, ...mista) {
  let rivit = [], vastasi = true
  try { rivit = execFileSync('tmux', [...palvelin, '-u', 'list-panes', ...mista, '-F', '#{@tiimi}|#{@tiimi_ikkuna}|#{@tiimi_tila}|#{pane_id} #{pane_pid}|#{m/r:(( -n .*:.* --permission-mode |TIIMI_TILAKANSIO=).*; exec bash|exec bash .*/tiimi/komennot/),#{pane_start_command}}|#{window_name}|#{session_path}'], { env: TMUX_YMPARISTO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n') } catch (v) { vastasi = /no server running/.test(v.stderr) }
  return { vastasi, ruudut: rivit.map(r => { const [merkki, ikkuna, tila, ruutu = '', avattu, nimi, ...polku] = r.split('|'), [id, pid] = ruutu.slice(1).split(' ').map(Number); return { merkki, ikkuna, tila, id, pid, avattu, nimi, polku: polku.join('|') } }).sort((a, b) => a.id - b.id) }
}

// Tiimin ikkunat yhdellä palvelimella: nimi → agentin prosessi. Ruutu löytyy samoin kuin komennon tiimi funktiossa agentin_ruutu (testi vertaa niitä), myös toisesta tmux-istunnosta.
function palvelimenIkkunat(palvelin, istunto, tilakansio) {
  const ikkunat = new Map(), vanhimmat = new Map(), tunnus = tilanTunnus(tilakansio)
  const omassa = lueRuudut(palvelin, '-s', '-t', `=${istunto}:`), kaikki = lueRuudut(palvelin, '-a')
  let tassa = omassa.ruudut
  if (tassa[0]?.polku && !omassaRepossa(tassa[0].polku, dirname(tilakansio))) tassa = [] // toisen kansion samannimisen repon tiimi
  const omat = new Set(tassa.map(r => r.id))
  for (const { merkki, ikkuna, tila, id, pid, avattu, nimi } of kaikki.ruudut) {
    if (merkki && (tila ? tila === tunnus : omat.has(id))) { if (!ikkunat.has(merkki)) ikkunat.set(merkki, pid) }
    else if (!merkki && !ikkuna && avattu === '1' && omat.has(id) && !vanhimmat.has(nimi)) vanhimmat.set(nimi, pid)
  }
  return Object.assign(new Map([...vanhimmat, ...ikkunat]), { vastasi: omassa.vastasi || kaikki.vastasi })
}

// Onko prosessi tämän tiimin ruutu? Komennossa on ruudun merkintä tai pitkän toimeksiannon tiedosto (bin/tiimi, lyhyena).
// Sama merkintä on myös tmux-palvelimen komentorivillä, jos tiimi käynnisti sen.
const kaynnistiRuutu = (pid, tilakansio) => !komentorivilla(pid) && [`@tiimi_tila ${tilanTunnus(tilakansio)} `, `${tilakansio}/komennot/`].some(x => lueTeksti(`/proc/${pid}/cmdline`).includes(x))

// Agentin keskustelun tunniste (sid), sen oma taustaistunto (tyo) ja taustaistunto, jonka käyttäjä on voinut avata itse (ehka).
function taustaistunto({ nimi, viimeksi, istunto, kaatunut, muistettuTyo, lopetettu, tilakansio, taustalla }) {
  // Taustalle siirtynyt agentti työskentelee omassa istunnossaan, ja ruudun istunto näyttää joutilaalta. Taustatyö on agentin vain, jos agentin
  // ruutu on viitannut siihen: käyttäjä voi jatkaa suljetun agentin keskustelua itse ja siirtää sen taustalle. Prosessipuukaan ei kerro
  // omistajaa: kaikkien taustaistunnot ovat sen agentin alla, joka siirtyi taustalle ensimmäisenä.
  const ruudunTyo = (istunto ?? kaatunut)?.parkedJobId
  // Komento /background <tehtävä> päättää ruudun Clauden, eikä viittausta jää. Siirto on silloin agentin, jos agentti päättyi juuri siihen:
  // ruudun komento kirjaa hetken (bin/tiimi, komentorivi). Myöhemmän siirron, myös saman ketjun, teki käyttäjä.
  const paattyi = istunto ? 0 : tiedot(join(tilakansio, `paattyi-${nimi}`))?.mtimeMs ?? 0, siirretty = paattyi ? siirto(viimeksi) : null
  const paattyiSiirtoon = siirretty && siirretty.aika > paattyi - 3000 && siirretty.aika < paattyi + 1000 // siirto tehdään ennen päättymistä, mutta aikaleimat ovat kuormassa olleet 0,3 s väärässä järjestyksessä
  const jatko = ruudunTyo ? jatkunut(viimeksi) : paattyiSiirtoon ? siirretty.uusi : viimeksi, tyonumero = ruudunTyo || (!istunto && !lopetettu && muistettuTyo)
  // Ruudun istunnolla voi olla sama keskustelu kuin käynnissä olevalla taustaistunnolla.
  const tyo = tyonumero ? taustalla.find(s => s.jobId === tyonumero) : paattyiSiirtoon ? !lopetettu && taustalla.find(s => s.sessionId === jatko) : istunto && taustalla.find(s => s.jobId === muistettuTyo && s.sessionId === jatko)
  // Keskustelu on käynnissä taustalla, mutta siirtäjä voi olla käyttäjä: siitä vain kerrotaan.
  const uusin = istunto || tyo ? '' : jatkunut(jatko), ehka = uusin && taustalla.find(s => s.sessionId === uusin && s.jobId !== muistettuTyo)
  return { sid: tyo?.sessionId ?? jatko, tyo, ehka }
}

// Claude-tiimin istunnot. gemini.mjs antaa saman muodon Gemini-tiimille.
function claudeLahde(tilakansio, repo, muisti, nyt, ikkunat, lopetettu) {
  const kaikki = elavatIstunnot(), elavat = kaikki.filter(s => s.kind !== 'bg'), taustalla = kaikki.filter(s => s.kind === 'bg'), oma = dirname(tilakansio), omaRepo = s => omassaRepossa(s.cwd, oma)
  // Agentin istunto on sen ruudun lapsi. Käyttäjä voi jatkaa samaa keskustelua muualla, ja nimet ja tunnisteet voivat vaihtua,
  // joten ne ratkaisevat vain, jos ruutuja ei nähdä (tmuxiin ei pääse). Agentin itse käynnistämä Claude on ruudusta kauempana kuin agentti.
  const ruudut = new Map([...ikkunat].filter(([, pid]) => pid > 0).map(([nimi, pid]) => [pid, nimi])), ruudussa = new Map(), muut = []
  const ruudutNakyvat = nimi => ikkunat.vastasi && ikkunat.get(nimi) !== 0 && existsSync('/proc/self/stat')
  for (const s of elavat) {
    const polku = [s.pid]
    while (polku.length < 30 && polku.at(-1) > 1 && !ruudut.has(polku.at(-1))) polku.push(vanhempi(polku.at(-1)))
    const nimi = ruudut.get(polku.at(-1))
    if (!nimi) muut.push(s)
    else if (!(ruudussa.get(nimi)?.matka <= polku.length)) ruudussa.set(nimi, { matka: polku.length, istunto: s })
  }
  return (nimi, tunniste, viimeisin, prosessi, muistettuTyo) => {
    // /clear vaihtaa istunnon tunnisteen, ja käyttäjä voi vaihtaa nimen. Sulkeutuneesta istunnosta näytetään viimeisin keskustelu.
    const sama = s => s.pid === prosessi?.pid && s.procStart === prosessi.hetki, nimetty = s => s.name === `${repo}: ${nimi}` && omaRepo(s)
    let istunto, vieras = false
    if (ruudutNakyvat(nimi)) {
      istunto = ikkunat.has(nimi) ? ruudussa.get(nimi)?.istunto : muut.find(s => sama(s) && omaRepo(s)) // merkitsemätön ruutu on voitu siirtää
      // Agentin sulkeuduttua ruudussa on komentorivi. Siinä käynnistetty Claude on agentti vain, jos käyttäjä jatkoi sen keskustelua.
      if (istunto && komentorivilla(ikkunat.get(nimi)) && !sama(istunto) && ![tunniste, viimeisin].includes(istunto.sessionId) && !nimetty(istunto)) { istunto = undefined; vieras = true }
    // Agentin prosessi on päättynyt (esim. kone käynnistettiin uudelleen): saman keskustelun voi olla avannut käyttäjä.
    } else if (!lopetettu && (!prosessi || elossa(prosessi.pid, prosessi.hetki))) istunto = muut.find(s => sama(s) && omaRepo(s)) ?? muut.find(s => s.sessionId === tunniste) ?? muut.find(nimetty)
    // Kaatuneen istunnon tiedosto jää: siitä näkee tunnisteen, vaikka kukaan ei olisi lukenut tilaa vaihdon jälkeen.
    const jaanyt = !istunto && prosessi ? lueJson(join(KOTI, 'sessions', `${prosessi.pid}.json`)) : null, kaatunut = jaanyt?.procStart === prosessi?.hetki ? jaanyt : null
    const viimeksi = (istunto ?? kaatunut)?.sessionId ?? viimeisin ?? tunniste
    const { sid, tyo, ehka } = taustaistunto({ nimi, viimeksi, istunto, kaatunut, muistettuTyo, lopetettu, tilakansio, taustalla }), tekija = tyo || istunto
    const kansio = keskustelukansio(sid)
    const alit = kansio ? aliagentit(kansio, sid, tekija, muisti, nyt) : []
    let tila = ['odottaa', '']
    if (tekija?.status === 'waiting') tila = ['tarvitsee', odotuksenSyy(String(tekija.waitingFor ?? ''))]
    else if (tekija?.status === 'busy' || alit.some(x => x.tila === 'toissa')) tila = ['toissa', '']
    else if (tekija?.status === 'shell') tila = ['tausta', '']
    // Ilman tmuxiakin agentin tunnistaa siitä, että sen käynnisti tiimin ruutu.
    const varma = istunto && (ikkunat.has(nimi) || sama(istunto) || kaynnistiRuutu(vanhempi(istunto.pid), tilakansio))
    return { sid, vieras, taustatyo: tyo?.jobId, ehkaTaustalla: ehka?.jobId, elossa: Boolean(tekija), arvattu: !ikkunat.vastasi && istunto && !varma && { pid: istunto.pid, hetki: istunto.procStart }, prosessi: varma && { pid: istunto.pid, hetki: istunto.procStart }, alkoi: tekija?.statusUpdatedAt ?? 0, kerta: istunto?.startedAt, loki: kansio && join(kansio, `${sid}.jsonl`), alit, tila }
  }
}

// Istunto ei ole käynnissä, mutta tiimiä ei ole suljettu: avautuuko se vielä vai onko se kaatunut?
function sammuneenTila(prosessi, nyt, edellinenKerta, avautuu, jumissa) {
  if (!prosessi || prosessi.sulkeutunut) return ['kaatunut', '']
  const { ika } = prosessi // 0 = ei tiedossa
  // Jatkettu istunto on nähty ennenkin, mutta ei tässä ikkunan prosessissa.
  const uudestaan = ika > 0 && nyt - ika > (edellinenKerta ?? Infinity), tuore = ika > 0 && ika < KAYNNISTYS_KESTAA_MS
  if (!avautuu && !uudestaan && !tuore) return ['kaatunut', '']
  return jumissa || ika > KAYNNISTYS_KESTAA_MS ? ['tarvitsee', 'käynnistys ei etene'] : ['kaynnistyy', '']
}

const TYHJA = { toiminta: '', toimintaAika: 0, raportti: null }

export function tila(tilakansio, repo, tmuxIstunto) {
  const nyt = Date.now()
  const muistiPolku = join(tilakansio, 'agentit.json')
  const vanha = lueJson(muistiPolku) ?? {}, uusi = { lokit: {}, nahty: {}, kerrat: {}, vaihtuneet: {}, prosessit: {}, yritykset: {}, arvatut: {}, taustatyot: {} }
  // Lokia ei lueta uudestaan, jos se ei ole muuttunut: joutilas istunto ei maksa mitään.
  const onGemini = lueTeksti(join(tilakansio, 'ohjelma')).trim() === 'gemini'
  const muisti = (loki, st, paattynyt) => {
    const avain = `${st.size}:${Math.round(st.mtimeMs)}:${paattynyt ? 1 : 0}`
    if (uusi.lokit[loki]?.avain === avain) return uusi.lokit[loki].yhteenveto
    const ennen = vanha.lokit?.[loki]
    let yhteenveto = ennen?.avain === avain ? ennen.yhteenveto : null
    if (!yhteenveto) try { yhteenveto = tiivistelma(onGemini ? gemini.tulkitse : tulkitse, loki, paattynyt) } catch { yhteenveto = { ...TYHJA } }
    if (!yhteenveto.raportti && ennen?.yhteenveto.raportti) yhteenveto.raportti = ennen.yhteenveto.raportti
    if (!yhteenveto.toimintaAika && ennen?.yhteenveto.toimintaAika) Object.assign(yhteenveto, { toiminta: ennen.yhteenveto.toiminta, toimintaAika: ennen.yhteenveto.toimintaAika })
    if (ennen?.yhteenveto.pysaytetyt) yhteenveto.pysaytetyt = Object.fromEntries(Object.entries({ ...ennen.yhteenveto.pysaytetyt, ...yhteenveto.pysaytetyt }).slice(-50))
    uusi.lokit[loki] = { avain, yhteenveto }
    return yhteenveto
  }
  let ikkunat = tiiminIkkunat(lueTeksti(join(tilakansio, 'istunto')).trim() || tmuxIstunto, tilakansio) // pitkään auki olleen näkymän tieto voi olla vanha
  if (!ikkunat.size) ikkunat = tiiminIkkunat(tmuxIstunto, tilakansio)
  const lopetettu = existsSync(join(tilakansio, 'lopetettu'))
  const lahde = onGemini ? gemini.lahde(tilakansio, muisti, nyt) : claudeLahde(tilakansio, repo, muisti, nyt, ikkunat, lopetettu)
  const agentit = []
  for (const rivi of lueTeksti(join(tilakansio, 'kokoonpano.tsv')).split('\n')) {
    const [nimi, tunniste] = rivi.split('\t')
    if (!nimi || !tunniste) continue
    const vaihtunut = vanha.vaihtuneet?.[nimi]?.[tunniste]
    const { sid, vieras, elossa: kaynnissa, alkoi, kerta, loki, alit, tila: [nykyinen, syy], jumissa, kaynnistyy, prosessi, arvattu, taustatyo, ehkaTaustalla } = lahde(nimi, tunniste, vaihtunut, vanha.prosessit?.[nimi]?.[tunniste], vanha.taustatyot?.[nimi]?.[tunniste])
    const vanhat = vanha.prosessit?.[nimi] ?? {}, nahtyProsessi = prosessi || vanhat[tunniste]
    // Prosessin kaikki tunnisteet: tiimi jatka voi vaihtaa kokoonpanoon niistä minkä tahansa.
    if (nahtyProsessi) uusi.prosessit[nimi] = { ...Object.fromEntries(Object.entries(vanhat).filter(([, p]) => p.pid === nahtyProsessi.pid && p.hetki === nahtyProsessi.hetki)), [tunniste]: nahtyProsessi, [sid]: nahtyProsessi }
    // Ilman tmuxia löytynyt istunto voi olla käyttäjän oma: sitä ei kirjata agentin keskusteluksi, mutta tiimi jatka ei käynnisty sen rinnalle.
    if (arvattu) uusi.arvatut[nimi] = arvattu
    const varma = arvattu ? vaihtunut ?? tunniste : sid
    if (!onGemini && varma !== tunniste) uusi.vaihtuneet[nimi] = { [tunniste]: varma }
    const ikkuna = ikkunat.has(nimi)
    if (kaynnissa || (vanha.nahty?.[nimi] === tunniste && ikkuna)) uusi.nahty[nimi] = tunniste
    if (kerta || vanha.kerrat?.[nimi]) uusi.kerrat[nimi] = kerta || vanha.kerrat[nimi]
    const st = loki && tiedot(loki), { pysaytetyt: _, ...tiedoista } = st ? muisti(loki, st, false) : TYHJA
    const a = { nimi, sid, ikkuna, tila: nykyinen, syy, alkoi, ...tiedoista, alit }
    if (arvattu) a.arvattu = true
    if (ehkaTaustalla) a.ehkaTaustalla = ehkaTaustalla
    if (taustatyo && !arvattu) { // arvattu voi olla käyttäjän oma, eikä sitä saa pysäyttää
      a.taustatyo = taustatyo; uusi.taustatyot[nimi] = { [tunniste]: taustatyo, [sid]: taustatyo }
    } else if (!kaynnissa && vanha.taustatyot?.[nimi]?.[tunniste]) uusi.taustatyot[nimi] = vanha.taustatyot[nimi]
    // Ruudun prosessi erottaa peräkkäiset epäonnistuneet käynnistykset. Se muistetaan, jotta ruudun sulkeminen ei näytä uudelta.
    const yritys = kaynnistyshetki(ikkunat.get(nimi)) || vanha.yritykset?.[nimi]
    if (yritys) uusi.yritykset[nimi] = yritys
    if (!kaynnissa) {
      a.yritys = yritys
      a.alkoi ||= uusi.kerrat[nimi] ?? 0 // jatkettu istunto säilyttää tunnisteensa: käynnistyshetki erottaa kaatumiset
      const avautuu = kaynnistyy || vanha.nahty?.[nimi] !== tunniste
      ;[a.tila, a.syy] = lopetettu ? ['suljettu', ''] : vieras ? ['tarvitsee', 'sulje ruudun toinen Claude'] : sammuneenTila(ikkuna && ikkunanProsessi(ikkunat.get(nimi)), nyt, uusi.kerrat[nimi], avautuu, jumissa)
    }
    agentit.push(a)
  }
  const paatokset = lueTeksti(join(tilakansio, 'paatokset.tsv')).split('\n').filter(Boolean).map(r => {
    const [aika, kuka, kysymys] = r.split('\t')
    return { id: `${aika}:${kuka}:${kysymys}`.slice(0, 200), kuka: rivina(kuka?.replace(`${repo}: `, ''), 60), kysymys: rivina(kysymys, 200) }
  })
  try { writeFileSync(`${muistiPolku}.${process.pid}`, JSON.stringify(uusi)); renameSync(`${muistiPolku}.${process.pid}`, muistiPolku) } catch { /* välimuisti ei ole välttämätön */ }
  return { aika: nyt, kaynnissa: ikkunat.size > 0, lopetettu, agentit, paatokset }
}

// --- Yhden agentin lukunäkymä -------------------------------------------------------------------

export function lue(sid, aliagentti) {
  if (![sid, aliagentti ?? 'a'].every(t => /^[\w-]+$/.test(t))) throw new Error('virheellinen tunniste')
  const geminiLoki = gemini.loki(aliagentti || sid)
  const kansio = keskustelukansio(sid)
  if (!kansio && !existsSync(geminiLoki)) return { raportit: [], vaiheet: [] }
  const loki = !kansio ? geminiLoki : aliagentti ? join(kansio, sid, 'subagents', `agent-${aliagentti}.jsonl`) : join(kansio, `${sid}.jsonl`)
  if (!existsSync(loki)) return { raportit: [], vaiheet: [] }
  const paattynyt = Boolean(aliagentti && aliagentinMerkinta(loki).valmis)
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
        console.log(`${a.nimi.padEnd(s.nimi)}  ${listanTila(a).padEnd(s.tila)}  ${ika(t.aika, a.toimintaAika).padEnd(6)}  ${rivina(toiminta(a), 90)}`.trimEnd())
        for (const x of a.alit) console.log(`${'  '.repeat(x.syvyys)}└ ${x.kuvaus}: ${NIMI[x.tila]}${x.tila === 'toissa' ? ` · ${rivina(x.toiminta, 60)}` : ''}`)
      }
      if (!t.agentit.length) console.log('Tiimiä ei ole käynnistetty.')
      if (t.paatokset.length) console.log(`\nPäätösjonossa ${t.paatokset.length === 1 ? '1 kysymys' : `${t.paatokset.length} kysymystä`}: tiimi paatos lista`)
    }
  } else if (komento === 'tunnisteet') { // tiimi jatka
    for (const a of tila(...arvot).agentit) {
      if (a.arvattu) continue
      let sid = null; try { sid = jatkettavaKeskustelu(a.sid) } catch { /* lukukelvoton loki: tunniste pysyy ennallaan */ }
      if (sid) console.log(`${a.nimi}\t${sid}`)
    }
  }
  else if (komento === 'taustalla') { // tiimi lopeta: taustaistunto ei sulkeudu ruudun mukana
    for (const a of tila(...arvot).agentit) for (const [tunnus, varmuus] of [[a.taustatyo, 'oma'], [a.ehkaTaustalla, 'ehka']]) if (/^[\w-]+$/.test(tunnus ?? '')) console.log(`${a.nimi}\t${tunnus}\t${varmuus}`)
  }
  else if (komento === 'prosessi' && arvot[1]) { // tiimi jatka: agentin viimeksi nähty prosessi, jos se on elossa
    const muistio = lueJson(join(arvot[0], 'agentit.json')), nahdyt = [...Object.values(muistio?.prosessit?.[arvot[1]] ?? {}), muistio?.arvatut?.[arvot[1]], lueJson(join(arvot[0], 'gemini', `${arvot[1]}.json`))]
    const elava = nahdyt.find(p => p?.pid > 0 && p.hetki && elossa(p.pid, p.hetki)); if (elava) console.log(elava.pid)
  }
  else if (komento === 'unohda' && arvot[1]) { // tiimi jatka: uudelleen käynnistettävän agentin edellinen prosessi ei kerro uudesta mitään
    const polku = join(arvot[0], 'agentit.json'), muistio = lueJson(polku)
    if (Object.values(muistio?.prosessit?.[arvot[1]] ?? {}).some(p => !elossa(p.pid, p.hetki))) { delete muistio.prosessit[arvot[1]]; writeFileSync(`${polku}.${process.pid}`, JSON.stringify(muistio)); renameSync(`${polku}.${process.pid}`, polku) }
  }
  else if (komento === 'lue' && arvot[0]) process.stdout.write(JSON.stringify(lue(arvot[0], arvot[1])))
  else { console.error('agentit.mjs tila <tilakansio> <repo> <tmux-istunto> [--json] | tunnisteet <tilakansio> <repo> <tmux-istunto> | taustalla <tilakansio> <repo> <tmux-istunto> | prosessi <tilakansio> <agentti> | unohda <tilakansio> <agentti> | lue <istunto> [<aliagentti>]'); process.exit(1) }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)) } catch (v) { console.error(v.message); process.exit(1) } // agenttilista näyttää syyn yhdellä rivillä
}
