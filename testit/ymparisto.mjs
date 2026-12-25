// Komentotestien yhteinen ympäristö ja apurit. Ei sisällä testejä.
// Jokainen testi saa oman kotihakemiston, repon ja tmux-palvelimen väliaikaiseen kansioon. Oikeaan tiimiin, kotihakemistoon ja
// verkkoon ei kosketa: tmux kulkee aina kääreen kautta testin omaan pistokkeeseen, ja claude on jäljitelmä.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const KOMENTO = process.env.TIIMI_TESTATTAVA ?? new URL('../bin/tiimi', import.meta.url).pathname
export const OSAT = new URL('../yhteinen', import.meta.url).pathname
export const mista = ohjelma => execFileSync('bash', ['-c', 'command -v "$1"', '-', ohjelma], { encoding: 'utf8' }).trim()
export const TMUX = mista('tmux'), SLEEP = mista('sleep')
// Tiedosto, jota taustaprosessi voi lukea samaan aikaan: writeFileSync tyhjentäisi sen ensin.
export const vaihda = (polku, sisalto) => { writeFileSync(`${polku}.uusi`, sisalto); renameSync(`${polku}.uusi`, polku) }
export const nuku = ms => new Promise(r => setTimeout(r, ms))
// Komento, joka tulostaa prosessin tilan. Juuri lähetetty SIGSTOP näkyy vasta, kun prosessi saa suoritinaikaa: sitä odotetaan hetki.
export const tauolla = pid => `for i in $(seq 200); do s=$(cut -d ' ' -f3 /proc/${pid}/stat); [ "$s" = T ] && break; '${SLEEP}' 0.05; done; echo $s`
// Lupauksen tulos tai undefined, jos se ei ehdi ajoissa. Ajastin ei jää pitämään testiprosessia käynnissä.
export const enintaan = (ms, lupaus) => { let ajastin; return Promise.race([lupaus, new Promise(r => { ajastin = setTimeout(r, ms) })]).finally(() => clearTimeout(ajastin)) }
export const rivit = teksti => teksti.split('\n').filter(Boolean)

export async function odota(ehto, mita, ms = 30e3) {
  for (const loppu = Date.now() + ms; Date.now() < loppu; await nuku(40)) if (ehto()) return
  assert.fail(`ei tapahtunut ajoissa: ${mita}`)
}

// Claude-jäljitelmä: kirjaa valintansa, luo keskustelun ja istunnon tilan kuten Claude Code ja päättyy, kun sille kirjoittaa "sulje".
const CLAUDE = `#!/bin/bash
{ printf '%s\\x1f' "$@"; echo; } >> "$HOME/claude.loki"
if [ "$1" = stop ]; then [ ! -e "$HOME/pysaytys-ei-onnistu" ] || exit 1; kill "$(cat "$HOME/tausta-$2")"; exit; fi
while [ $# -gt 0 ]; do case "$1" in --session-id|--resume) sid="$2" ;; -n) nimi="$2" ;; esac; shift; done
mkdir -p "$HOME/.claude/projects/p" "$HOME/.claude/sessions"
# Käynnissä olevaa taustaistuntoa claude --resume ei avaa.
if [ -e "$HOME/tausta-ty-$sid" ] && kill -0 "$(cat "$HOME/tausta-ty-$sid")" 2>/dev/null; then echo "That session is running in the background (ty-$sid)."; exit 1; fi
# Uusi keskustelu viittaa istuntoon, josta Claude käynnistettiin: tiimissä se on johtaja.
[ -e "$HOME/.claude/projects/p/$sid.jsonl" ] || printf '{"type":"derived-from","v":1,"sessionId":"%s","sessions":[{"type":"session","id":"johtajan-sid","via":"subprocess","started":"%s"}]}\n' "$sid" "$sid" > "$HOME/.claude/projects/p/$sid.jsonl"
[ -e "$HOME/ei-vastaa" ] || echo '{"type":"assistant"}' >> "$HOME/.claude/projects/p/$sid.jsonl"
tila="$HOME/.claude/sessions/$$.json"; trap 'rm -f "$tila"' EXIT
kirjaa() { printf '{"pid":%s,"procStart":"%s","sessionId":"%s","name":"%s","status":"idle","startedAt":1,"statusUpdatedAt":1}' "$$" "$(cut -d' ' -f22 /proc/$$/stat)" "$sid" "\${nimi//\\"/\\\\\\"}" > "$tila.uusi"; mv "$tila.uusi" "$tila"; }
kirjaa
while printf '> '; read -r rivi; do
  printf '%s: %s\\n' "$nimi" "$rivi" >> "$HOME/saadut"
  case "$rivi" in sulje) break ;; "/background "*) # keskustelu jatkuu omassa prosessissaan uudella tunnisteella, ja ruutu jää auki
    uusi="\${rivi#* }"; loki="$HOME/.claude/projects/p"; cp "$loki/$sid.jsonl" "$loki/$uusi.jsonl"
    printf '{"type":"continued-in","timestamp":"%s","sessionId":"%s","continuedInSessionId":"%s"}\n' "$(date -u +%FT%T.%3NZ)" "$sid" "$uusi" >> "$loki/$sid.jsonl"
    setsid '${SLEEP}' 60 </dev/null >/dev/null 2>&1 & echo $! > "$HOME/tausta-ty-$uusi"
    printf '{"pid":%s,"procStart":"%s","kind":"bg","jobId":"ty-%s","sessionId":"%s","name":"%s","status":"busy","startedAt":1,"statusUpdatedAt":1}' "$!" "$(cut -d' ' -f22 /proc/$!/stat)" "$uusi" "$uusi" "$nimi" > "$HOME/.claude/sessions/$!.json"
    [ ! -e "$HOME/siirto-paattaa" ] || break # näin toimii /background <tehtävä>: ruudun Claude päättyy, eikä siitä jää tiedostoa
    printf '{"pid":%s,"procStart":"%s","sessionId":"%s","name":"%s","status":"idle","startedAt":1,"statusUpdatedAt":1,"parkedJobId":"ty-%s"}' "$$" "$(cut -d' ' -f22 /proc/$$/stat)" "$sid" "$nimi" "$uusi" > "$tila.uusi"; mv "$tila.uusi" "$tila" ;; "/clear "*) # vaihtaa tunnisteen ja luo heti tiedoston, joka viittaa edelliseen keskusteluun
    printf '{"type":"derived-from","v":1,"sessionId":"%s","sessions":[{"type":"session","id":"%s","via":"clear"}]}\n' "\${rivi#* }" "$sid" > "$HOME/.claude/projects/p/\${rivi#* }.jsonl"
    sid="\${rivi#* }"; kirjaa ;; esac
done
`

// kill-server palaa ennen kuin ruutujen ohjelmat ovat päättyneet: bash kirjoittaa vielä tiedoston ~/.bash_history ja Claude-jäljitelmä
// istuntonsa tilan. Kotia ei voi poistaa ennen sitä. Ruudun ohjelma on istuntonsa johtaja, joten sen lapset löytyvät istunnon numerolla.
// Omaan istuntoonsa irrotettua ei odoteta: jäljitelmän taustatyö on pelkkä sleep, joka ei kirjoita mitään.
async function suljePalvelimet(pistokkeet, env) {
  const ruudut = new Set(pistokkeet.flatMap(p => rivit(spawnSync(TMUX, ['-S', p, 'list-panes', '-a', '-F', '#{pane_pid}'], { env, encoding: 'utf8' }).stdout)))
  for (const p of pistokkeet) spawnSync(TMUX, ['-S', p, 'kill-server'], { env })
  const elossa = () => rivit(execFileSync('ps', ['-eo', 'sid=,stat=,pid=,args='], { encoding: 'utf8' })).filter(r => { const [sid, tila] = r.trim().split(/\s+/); return ruudut.has(sid) && !tila.startsWith('Z') })
  for (const loppu = Date.now() + 10e3; ruudut.size && elossa().length; await nuku(20)) if (Date.now() > loppu) assert.fail(`ruudun ohjelma ei päättynyt: ${elossa().join('; ')}`)
}

export function ymparisto(t, { origin = false, nimi = 'Koe repo.v1' } = {}) {
  const juuri = realpathSync(mkdtempSync(join(tmpdir(), 'tiimi-komento-')))
  const koti = join(juuri, 'koti'), repo = join(juuri, nimi), kaareet = join(juuri, 'bin'), sokat = join(juuri, `tmux-${process.getuid()}`), pistoke = join(sokat, 'tiimi'), oletus = join(sokat, 'default')
  for (const d of [koti, repo, kaareet, sokat]) mkdirSync(d)
  const kaare = (nimi, sisalto) => { writeFileSync(join(kaareet, nimi), sisalto); chmodSync(join(kaareet, nimi), 0o755) }
  // Tiedosto katkaise: komento, jonka jälkeen sen ajanut tiimi-komento tapetaan.
  // Palvelin on aina testin omassa kansiossa: muu polku on virhe, joten testi ei voi osua oikeaan tiimiin eikä käyttäjän tmuxiin.
  kaare('tmux', `#!/bin/sh
d="\${TMUX_TMPDIR:-${juuri}}/tmux-$(id -u)"
case "$1" in -S) p="$2"; shift 2 ;; -L) p="$d/$2"; shift 2 ;; *) p="\${TMUX%%,*}"; p="\${p:-$d/default}" ;; esac
case "$p" in '${juuri}'/*) ;; *) echo "tmux-kääre: vieras palvelin $p" | tee -a '${juuri}/vieras' >&2; exit 97 ;; esac
[ ! -e '${juuri}/ei-yhteytta' ] || { echo "error connecting to $p (Operation not permitted)" >&2; exit 1; }
k="$(cat '${juuri}/katkaise' 2>/dev/null)"; case " $* " in *" \${k:-ei mitään} "*) ;; *) exec '${TMUX}' -f /dev/null -S "$p" "$@" ;; esac\nrm '${juuri}/katkaise'; '${TMUX}' -S "$p" "$@"
yla=$(ps -o ppid= -p $PPID | tr -d ' '); grep -q bin/tiimi "/proc/$yla/cmdline" || yla=; kill -9 $yla $PPID\n`)
  kaare('claude', CLAUDE)
  kaare('sleep', `#!/bin/sh\nexec '${SLEEP}' 0.05\n`) // komennon odotukset ovat sekunteja, testien ei tarvitse
  kaare('free', `#!/bin/sh\n[ -e '${juuri}/hidas' ] && { touch '${juuri}/hidas.alkoi'; '${SLEEP}' 0.5; }\nprintf 'Mem: 0 0 0 0 0 %s\\n' "$(cat '${juuri}/muisti')"\n`)
  const muisti = mt => vaihda(join(juuri, 'muisti'), String(mt)); muisti(8000)
  const env = {
    PATH: `${kaareet}:${process.env.PATH}`, HOME: koti, SHELL: '/bin/bash', TERM: 'xterm-256color', LANG: 'C.UTF-8', TMPDIR: juuri, TMUX_TMPDIR: juuri,
    TIIMI_OSAT: OSAT, TIIMI_CLAUDE: join(kaareet, 'claude'), TIIMI_AGY: join(kaareet, 'ei-agya'), TIIMI_AJOVALI_S: '0', TIIMI_KATSOVALI_MS: '300', TIIMI_ASENNIN: 'file:///ei-ole',
    GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Testi', GIT_AUTHOR_EMAIL: 'testi@example.invalid', GIT_COMMITTER_NAME: 'Testi', GIT_COMMITTER_EMAIL: 'testi@example.invalid',
  }
  const lapset = new Set()
  t.after(async () => {
    for (const l of lapset) if (l.exitCode === null && l.signalCode === null) l.kill('SIGTERM')
    await Promise.all([...lapset].map(l => l.loppu))
    await suljePalvelimet([pistoke, oletus].filter(existsSync), env)
    rmSync(juuri, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const git = (...a) => execFileSync('git', a, { cwd: repo, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'a\n'); git('add', '.'); git('commit', '-qm', 'alku')
  if (origin) {
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(juuri, 'origin.git')], { env })
    git('remote', 'add', 'origin', join(juuri, 'origin.git')); git('push', '-q', '-u', 'origin', 'main'); git('remote', 'set-head', 'origin', 'main')
  }
  const valinnat = (lisaa = {}) => ({ cwd: lisaa.cwd ?? repo, env: { ...env, ...lisaa.env } })
  const tulos = r => ({ koodi: r.status, ulos: r.stdout, virhe: r.stderr, kaikki: r.stdout + r.stderr })
  const y = {
    juuri, koti, repo, env, git, muisti, kaare, istunto: `tiimi-${nimi.replace(/[.:#]/g, '-')}`, tila: join(repo, '.git/tiimi'),
    aja: (...a) => { const v = typeof a.at(-1) === 'object' ? a.pop() : {}; return tulos(spawnSync(KOMENTO, a, { ...valinnat(v), input: v.syote ?? '', encoding: 'utf8', timeout: 60e3 })) },
    // Ajaa funktion niin, ettei mikään komento pääse tmuxiin. Agentit jäävät eloon.
    ilmanTmuxia: f => { const este = join(juuri, 'ei-yhteytta'); writeFileSync(este, ''); try { return f() } finally { rmSync(este) } },
    // Onnistunut ajo: palauttaa tulosteen.
    ok: (...a) => { const r = y.aja(...a); assert.equal(r.koodi, 0, `tiimi ${a.filter(x => typeof x === 'string').join(' ')}: ${r.kaikki}`); return r.ulos },
    // Taustalle jäävä ajo; loppu täyttyy, kun se päättyy.
    taustalle: (...a) => {
      const v = typeof a.at(-1) === 'object' ? a.pop() : {}
      const l = spawn(KOMENTO, a, { ...valinnat(v), stdio: ['ignore', 'pipe', 'pipe'] }); lapset.add(l)
      let ulos = ''; for (const s of [l.stdout, l.stderr]) s.on('data', d => { ulos += d })
      l.loppu = new Promise(r => l.on('close', (koodi, signaali) => r({ koodi, signaali, ulos })))
      return l
    },
    pistoke, agentinTmux: { TMUX_TMPDIR: join(sokat, 'agentit') }, // jälkimmäinen on agentin ympäristö
    tmux: (...a) => spawnSync(TMUX, ['-S', pistoke, ...a], { env, encoding: 'utf8' }).stdout.trimEnd(),
    kayttajanTmux: (...a) => spawnSync(TMUX, ['-f', '/dev/null', '-S', oletus, ...a], { env, encoding: 'utf8' }).stdout.trimEnd(),
    ikkunat: () => rivit(y.tmux('list-windows', '-t', `=${y.istunto}`, '-F', '#{window_name}')),
    lue: polku => { try { return readFileSync(join(y.tila, polku), 'utf8') } catch { return '' } },
    kokoonpano: () => rivit(y.lue('kokoonpano.tsv')).map(r => r.split('\t')),
    kutsut: () => { try { return rivit(readFileSync(join(koti, 'claude.loki'), 'utf8')).map(r => r.split('\x1f').slice(0, -1)) } catch { return [] } },
    agentit: () => Object.fromEntries(JSON.parse(y.ok('agentit', '--json')).agentit.map(a => [a.nimi, a.tila])),
    // Käynnistää tiimin ja odottaa, että jokainen jäljitelmä on elossa.
    kaynnista: async (...a) => { const ulos = y.ok('--ei-liity', ...a); await y.kaikkiElossa(); return ulos },
    kaikkiElossa: () => odota(() => Object.values(y.agentit()).every(x => x === 'odottaa'), 'istuntojen käynnistyminen'),
    // Agentin ohjelma päättyy, ja ikkunaan jää komentorivi.
    sulje: async nimi => { y.tmux('send-keys', '-t', `=${y.istunto}:=${nimi}`, 'sulje', 'Enter'); await odota(() => y.agentit()[nimi] === 'kaatunut', `${nimi} päättyy`) },
  }
  return y
}
export const valinta = (kutsu, nimi) => kutsu[kutsu.indexOf(nimi) + 1]

// Toinen repo samaan ympäristöön. Palauttaa sen kansion.
export function toinenRepo(y, ...polku) {
  const kansio = join(y.juuri, ...polku); mkdirSync(kansio, { recursive: true })
  for (const a of [['init', '-q', '-b', 'main'], ['commit', '-q', '--allow-empty', '-m', 'alku']]) execFileSync('git', a, { cwd: kansio, env: y.env })
  return kansio
}
export const YKSI = ['--ei-liity', '--ei-katselmusta', '--ei-jahtia', '1']

// Levy on täynnä: tiedoston voi luoda, mutta siihen mahtuu enintään kt kilotavua.
export const levyTaynna = (y, kt, ...a) => spawnSync('bash', ['-c', `ulimit -f ${kt}; ` + 'exec "$0" "$@"', KOMENTO, ...a], { cwd: y.repo, env: y.env, encoding: 'utf8' })
