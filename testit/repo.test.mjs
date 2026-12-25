// Git-repon tarkistus ja luominen käyttäjän kansioon. Kaikki kansiot ja koti ovat väliaikaisia. Aja: node --test testit/repo.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('../yhteinen/repo.mjs', import.meta.url))
const GITHUB = `ghp_${'a'.repeat(36)}`, AVAIN = `-----BEGIN ${'OPENSSH'} PRIVATE KEY-----`

function koe(t, { nimi = 'Testi', kansio = 'oma projekti' } = {}) {
  const juuri = realpathSync(mkdtempSync(join(tmpdir(), 'tiimi-repo-testi-'))), koti = join(juuri, 'koti'), k = join(juuri, kansio)
  t.after(() => rmSync(juuri, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  mkdirSync(koti); mkdirSync(k, { recursive: true })
  const env = { PATH: process.env.PATH, HOME: koti, TMPDIR: juuri, LANG: 'C.UTF-8', GIT_CONFIG_NOSYSTEM: '1' }
  if (nimi) writeFileSync(join(koti, '.gitconfig'), `[user]\n\tname = ${nimi}\n\temail = testi@example.invalid\n`)
  const kirjoita = (n, sisalto = 'x\n') => { mkdirSync(dirname(join(k, n)), { recursive: true }); writeFileSync(join(k, n), sisalto) }
  const aja = (args, lisa = {}) => { const r = spawnSync(process.execPath, [REPO, ...args], { cwd: lisa.cwd ?? k, env: { ...env, ...lisa.env }, encoding: 'utf8' }); return { koodi: r.status, ulos: r.stdout, virhe: r.stderr } }
  const git = (...a) => execFileSync('git', ['-c', 'core.quotePath=false', ...a], { cwd: k, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const y = { juuri, koti, k, env, kirjoita, aja, git,
    ok: (...a) => { const r = aja(a); assert.equal(r.koodi, 0, r.virhe); return r.ulos },
    este: (args, ehto, lisa) => { const r = aja(args, lisa); assert.equal(r.koodi, 1, r.ulos); assert.match(r.virhe, ehto); assert.equal(r.ulos, '') },
    tunnus: (...a) => /^Tunnus: ([0-9a-f]{12})$/m.exec(y.ok('tarkista', ...a))[1],
    luo: (...a) => y.ok('luo', y.tunnus(...a), ...a),
    tallessa: () => git('ls-files').split('\n').filter(Boolean).sort(),
    // Kansion koko sisältö: nimet, koot ja ajat. .git mukana.
    kuva: () => readdirSync(k, { recursive: true }).sort().map(n => { const s = statSync(join(k, n), { throwIfNoEntry: false }); return `${n} ${s?.size} ${s?.mtimeMs}` }).join('\n') }
  return y
}
const osa = (ulos, otsikko) => ulos.split('\n\n').find(o => o.startsWith(otsikko)) ?? ''

test('tarkistus näyttää, mitä tallennetaan ja mitä jää pois, eikä muuta kansiota', t => {
  const y = koe(t)
  for (const n of ['src/a.js', 'package.json', 'node_modules/x/i.js', 'dist/a.js', 'kuvat/dist/b.png', '.env', 'ali/.env.local', '.env.example', 'prod.env', 'Thumbs.db']) y.kirjoita(n)
  y.kirjoita('avaimet/id', `\n\n${AVAIN}\n`); y.kirjoita('src/b.js', `const t = '${GITHUB}'\n`); y.kirjoita('esitys.key', 'PK\u0003\u0004'); y.kirjoita('palvelin.key', 'salainen')
  y.kirjoita('iso.mp4', ''); truncateSync(join(y.k, 'iso.mp4'), 51 * 1024 * 1024)
  const ennen = y.kuva(), ulos = y.ok('tarkista'); assert.equal(y.kuva(), ennen)
  assert.match(ulos, /^Kansio: .*\/oma projekti\nKansio ei ole git-repo\. Sen voi luoda\.\n/)
  assert.deepEqual(osa(ulos, 'Tallennetaan 5 tiedostoa').split('\n').slice(1), ['.env.example', 'esitys.key', 'kuvat/dist/b.png', 'package.json', 'src/a.js'].map(n => `  ${n}`))
  const pois = osa(ulos, 'Jätetään pois')
  for (const [n, syy] of [['.env', 'nimi viittaa'], ['ali/.env.local', 'nimi viittaa'], ['prod.env', 'nimi viittaa'], ['palvelin.key', 'nimi viittaa'], ['avaimet/id', 'sisältää: yksityinen avain, rivi 3'],
    ['src/b.js', 'sisältää: GitHub-tunnus, rivi 1'], ['iso.mp4', 'iso tiedosto, 51 Mt'], ['node_modules/', 'asentuu'], ['dist/', 'käännöstulos'], ['Thumbs.db', 'järjestelmän']]) {
    const rivi = pois.split('\n').find(r => r.startsWith(`  ${n}  `)); assert.ok(rivi?.includes(syy), `${n}: ${pois}`)
  }
  assert.ok(!ulos.includes(GITHUB)); assert.equal(readdirSync(y.juuri).length, 2) // ei väliaikaisia jäänteitä
})

test('luominen tallentaa täsmälleen näytetyn listan ja jättää tiedostot ennalleen', t => {
  const y = koe(t)
  for (const n of ['a.txt', 'src/b.js', 'node_modules/x/i.js', '.env', '.env.example', 'outo [1]*.env', 'loppu .env ']) y.kirjoita(n)
  y.kirjoita('#avain!.txt', AVAIN); y.kirjoita('.gitignore', 'oma/'); y.kirjoita('oma/x')
  writeFileSync(Buffer.concat([Buffer.from(`${y.k}/`), Buffer.from('\xe4\xe4.txt', 'latin1')]), 'latin1-nimi'); writeFileSync(join(y.k, 'ri\nvi.env'), 'salaisuus')
  assert.match(y.luo(), /^Repo on luotu tähän kansioon: 6 tiedostoa\. Mitään ei lähetetty verkkoon\.\n$/)
  assert.equal(y.git('ls-files', '-z').split('\0').filter(Boolean).length, 6)
  for (const n of ['.env', 'outo [1]*.env', 'node_modules/x/i.js', '#avain!.txt', 'oma/x', 'ri\nvi.env']) { assert.equal(y.git('ls-files', '--', `:(literal)${n}`), '', n); assert.ok(existsSync(join(y.k, n))) }
  assert.equal(y.git('status', '--porcelain'), ''); assert.equal(y.git('log', '--format=%an %s'), 'Testi Ensimmäinen versio')
  assert.equal(y.git('branch', '--show-current'), 'main'); assert.equal(y.git('remote'), ''); assert.match(y.git('config', '--local', 'tiimi.luotu'), /^20/)
  assert.match(readFileSync(join(y.k, '.gitignore'), 'utf8'), /^oma\/\n\n# Näitä ei tallenneta versioihin\n/)
  y.git('worktree', 'add', '-q', '../työpuu', '-b', 'feat/x', 'main'); assert.equal(existsSync(join(y.juuri, 'työpuu/.env')), false)
  assert.match(y.ok('tarkista'), /on jo git-repo/); y.este(['luo', 'a'.repeat(12)], /on jo git-repossa/)
})

test('luominen kieltäytyy, jos tiedostot tai valinnat ovat muuttuneet hyväksymisen jälkeen', t => {
  const y = koe(t); y.kirjoita('a.txt'); y.kirjoita('b.txt')
  for (const muutos of [() => y.kirjoita('uusi.txt'), () => y.kirjoita('a.txt', 'pidempi\n'), () => utimesSync(join(y.k, 'b.txt'), 1, 1), () => rmSync(join(y.k, 'uusi.txt'))]) {
    const tunnus = y.tunnus(); assert.equal(y.tunnus(), tunnus); muutos()
    y.este(['luo', tunnus], /ovat muuttuneet listan näyttämisen jälkeen, mitään ei tehty/); assert.equal(existsSync(join(y.k, '.git')), false)
  }
  y.este(['luo', y.tunnus(), '--jata', 'b.txt'], /ovat muuttuneet/); y.este(['luo'], /anna listan tunnus/); y.este(['luo', y.tunnus(), '--outo'], /tuntematon valinta/)
  assert.deepEqual(readdirSync(y.k).sort(), ['a.txt', 'b.txt'])
})

test('käyttäjän omat valinnat: --ota tallentaa pois jätettävän ja --jata jättää pois', t => {
  const y = koe(t); for (const n of ['a.txt', 'muistiot/x.txt', 'package.json', 'dist/a.js', 'dist/b/c.js', '.env', 'ali/.env']) y.kirjoita(n)
  y.este(['tarkista', '--ota', 'a.txt'], /ei ole pois jätettävien listalla/); y.este(['tarkista', '--ota', 'muistiot'], /ei ole pois jätettävien/); y.este(['tarkista', '--jata', 'puuttuu'], /polkua ei löydy/)
  y.luo('--ota', 'dist/', '--ota', './.env', '--jata', 'muistiot', '--jata', 'a.txt')
  assert.deepEqual(y.tallessa(), ['.env', '.gitignore', 'dist/a.js', 'dist/b/c.js', 'package.json'])
})

test('nimi puuttuu gitistä: se kysytään ja tallennetaan vain tähän repoon keksityn osoitteen kanssa', t => {
  const y = koe(t, { nimi: '' }); y.kirjoita('a.txt'); assert.match(y.ok('tarkista'), /nimi puuttuu gitistä/)
  y.este(['luo', y.tunnus()], /git ei tiedä nimeäsi/); y.este(['luo', y.tunnus(), '--nimi', 'a <b>'], /nimessä/); assert.deepEqual(readdirSync(y.k), ['a.txt'])
  assert.match(y.ok('luo', y.tunnus(), '--nimi', 'Äijä Öö'), /Tallentaja: Äijä Öö\. .*aija\.oo@tiimi\.invalid/)
  assert.equal(y.git('log', '--format=%an <%ae>'), 'Äijä Öö <aija.oo@tiimi.invalid>'); assert.equal(existsSync(join(y.koti, '.gitconfig')), false)
})

test('kotihakemistoon, levyn juureen, asetuskansioon ja kansioon, jossa on repoja, ei luoda repoa', t => {
  const y = koe(t); y.kirjoita('ali/projekti/a.txt'); mkdirSync(join(y.koti, '.config/x'), { recursive: true }); symlinkSync(y.koti, join(y.juuri, 'linkki'))
  y.este(['tarkista'], /kansio on kotihakemistosi/, { cwd: y.koti }); y.este(['tarkista'], /kansio on kotihakemistosi/, { cwd: join(y.juuri, 'linkki') })
  y.este(['tarkista'], /kotihakemistosi on tämän kansion sisällä/, { cwd: y.juuri }); y.este(['tarkista'], /kotihakemistosi on|levyn juuressa/, { cwd: '/' })
  y.este(['tarkista'], /käyttöjärjestelmälle|levyn juuressa/, { cwd: '/usr/bin' }); y.este(['tarkista'], /asetuskansiossa ~\/\.config/, { cwd: join(y.koti, '.config/x') })
  execFileSync('git', ['init', '-q', join(y.k, 'ali/projekti')], { env: y.env })
  y.este(['tarkista'], /on jo git-repoja, joten yhteistä ei luoda:\n {2}ali\/projekti\n/); assert.equal(existsSync(join(y.k, '.git')), false)
})

test('toisen repon sisällä oleva kansio: kerrotaan ulompi repo, sisäkkäistä ei luoda', t => {
  const y = koe(t); y.kirjoita('a.txt'); y.kirjoita('ali/b.txt'); y.luo(); const cwd = join(y.k, 'ali')
  assert.match(y.aja(['tarkista'], { cwd }).ulos, /on git-repon .*\/oma projekti sisällä/); y.este(['luo', 'a'.repeat(12)], /on jo git-repossa/, { cwd })
})

test('repo ilman versioita: ensimmäinen versio tallennetaan, eikä repoa merkitä tiimin luomaksi', t => {
  const y = koe(t); y.kirjoita('a.txt'); y.kirjoita('.env'); y.kirjoita('ohitettu.txt'); y.git('init', '-q', '-b', 'runko'); writeFileSync(join(y.k, '.git/info/exclude'), 'ohitettu.txt\n')
  y.git('add', 'a.txt'); y.git('add', '-f', '.env')
  const ennen = y.tallessa(); y.este(['luo', y.tunnus()], /eivät vastaa hyväksyttyä listaa, mitään ei tehty: \.env/)
  assert.deepEqual(y.tallessa(), ennen); assert.equal(existsSync(join(y.k, '.gitignore')), false)
  y.git('rm', '-q', '--cached', '.env'); assert.match(y.luo(), /^Ensimmäinen versio on tallennettu: 1 tiedosto\./)
  assert.deepEqual(y.tallessa(), ['.gitignore', 'a.txt']); assert.equal(y.git('branch', '--show-current'), 'runko')
  assert.throws(() => y.git('config', '--local', 'tiimi.luotu')); assert.equal(existsSync(join(y.k, '.git/index.tiimi')), false)
})

test('epäonnistunut luominen ei jätä jälkiä, eivätkä käyttäjän git-koukut ja allekirjoitus pysäytä sitä', t => {
  const y = koe(t); y.kirjoita('a.txt'); y.kirjoita('.env'); y.kirjoita('.gitignore', 'x\n')
  const bin = join(y.juuri, 'bin'), oikea = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(); mkdirSync(bin)
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nfor a; do [ "$a" = commit ] && { echo 'levy täynnä' >&2; exit 128; }; done\nexec '${oikea}' "$@"\n`); chmodSync(join(bin, 'git'), 0o755)
  const tunnus = y.tunnus(); y.este(['luo', tunnus], /^tiimi: git commit ei onnistunut: levy täynnä$/m, { env: { PATH: `${bin}:${y.env.PATH}` } })
  assert.deepEqual(readdirSync(y.k).sort(), ['.env', '.gitignore', 'a.txt']); assert.equal(readFileSync(join(y.k, '.gitignore'), 'utf8'), 'x\n')
  const koukut = join(y.koti, 'koukut'); mkdirSync(koukut); writeFileSync(join(koukut, 'pre-commit'), '#!/bin/sh\nexit 1\n'); chmodSync(join(koukut, 'pre-commit'), 0o755)
  writeFileSync(join(y.koti, '.gitconfig'), `[user]\n\tname = T\n\temail = t@example.invalid\n[core]\n\thooksPath = ${koukut}\n[commit]\n\tgpgSign = true\n[gpg]\n\tprogram = /ei-ole\n`)
  y.luo(); assert.deepEqual(y.tallessa(), ['.gitignore', 'a.txt'])
})

test('tyhjä kansio ja pilvikansion varoitus', t => {
  const y = koe(t, { kansio: 'OneDrive - Työ/projekti' }); assert.match(y.ok('tarkista'), /ensimmäinen versio on tyhjä[^]*synkronoituu pilveen \(OneDrive\)/)
  const z = koe(t); z.luo(); assert.equal(z.git('log', '--format=%s'), 'Ensimmäinen versio')
})

test('pitkä lista ryhmitellään kansioittain, ja määrät täsmäävät', t => {
  const y = koe(t); for (let i = 0; i < 60; i++) { y.kirjoita(`src/iso/${i}.js`); y.kirjoita(`k${i}/a.txt`); y.kirjoita(`k${i}/avain.pfx`) }
  for (const n of ['src/pieni/a.js', 'src/pieni/b.js']) y.kirjoita(n)
  const ulos = y.ok('tarkista'), tallennetaan = osa(ulos, 'Tallennetaan 122 tiedostoa').split('\n').slice(1), pois = osa(ulos, 'Jätetään pois 60').split('\n').slice(1)
  assert.equal(tallennetaan.length, 41); assert.ok(tallennetaan.includes('  src/  62 tiedostoa, alle 1 kt'))
  assert.equal(tallennetaan.reduce((n, r) => n + Number(/(\d+) tiedosto/.exec(r)?.[1] ?? 1), 0), 122)
  assert.equal(pois.length, 11); assert.equal(pois.at(-1), '  ja 50 muuta samasta syystä'); assert.match(ulos, /Kaikki omilla riveillään: tiimi repo tarkista --kaikki/)
  const kaikki = y.ok('tarkista', '--kaikki'); assert.match(kaikki, / {2}src\/iso\/44\.js\n/); assert.match(kaikki, / {2}k59\/avain\.pfx {2}/); assert.doesNotMatch(kaikki, /muuta|--kaikki/)
  for (let i = 0; i < 60; i++) rmSync(join(y.k, `k${i}`), { recursive: true })
  assert.deepEqual(osa(y.ok('tarkista'), 'Tallennetaan 62').split('\n').slice(1), ['  src/iso/  60 tiedostoa, alle 1 kt', '  src/pieni/a.js', '  src/pieni/b.js'])
})

test('riippuvuuskansiot: jo ohitettua ei lisätä uudestaan, ja yhden voi ottaa mukaan', t => {
  const y = koe(t); for (const n of ['a/node_modules/x.js', 'b/node_modules/x.js', 'b/node_modules/y/node_modules/z.js', 'c/.venv/x.py', 'd/e/f/node_modules/x.js', 'src/a.js']) y.kirjoita(n)
  y.kirjoita('.gitignore', '.venv/\n'); execFileSync('git', ['init', '-q', join(y.k, 'a/node_modules/repo')], { env: y.env })
  assert.deepEqual(osa(y.ok('tarkista'), 'Jätetään pois 3').split('\n').slice(1), ['a', 'b', 'd/e/f'].map(k => `  ${k}/node_modules/  (asentuu tai syntyy uudelleen)`))
  y.luo('--ota', 'b/node_modules'); assert.deepEqual(y.tallessa(), ['.gitignore', 'b/node_modules/x.js', 'src/a.js'])
})

test('puuttuva git kerrotaan', t => {
  const y = koe(t); y.este(['tarkista'], /^tiimi: git puuttuu\. Asenna se/, { env: { PATH: y.koti } })
})
