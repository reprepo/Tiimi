// Rinnakkaiset ajot saman ajon sisällä: palvelin ja sitä käyttävät testit. Aja: node --test testit/rinnakkaiset-ajot.test.mjs
import assert from 'node:assert/strict'
import { chmodSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { KOMENTO, SLEEP, enintaan, nuku, odota as odotaEhto, ymparisto } from './ymparisto.mjs'

let tilanne = () => '' // jonon tila virheilmoitukseen: ajoituksesta johtuva vika ei välttämättä toistu
const odota = async (ehto, mita) => { try { await odotaEhto(ehto, mita) } catch (e) { e.message += `\n${tilanne()}`; throw e } }
const NOPEA = { TIIMI_AJOJUMI_S: '1' } // rajan voi ylittää sekunnissa eikä minuutissa
function apurit(t, raja, muisti) {
  const y = ymparisto(t); y.ok('ajo', 'raja', String(raja)); if (muisti) y.muisti(muisti)
  const loki = join(y.juuri, 'loki'), lue = () => existsSync(loki) ? readFileSync(loki, 'utf8') : '', avaa = n => writeFileSync(join(y.juuri, n), '')
  const skripti = (nimi, sisalto) => { const p = join(y.juuri, nimi); writeFileSync(p, `#!/bin/bash\n${sisalto}\n`); chmodSync(p, 0o755); return p }
  const portti = n => `while [ -d '${y.juuri}' ] && [ ! -e '${y.juuri}/${n}' ]; do '${SLEEP}' 0.05; done`, tila = () => y.ok('ajo', 'tila')
  tilanne = () => `loki: ${lue()}\n${tila()}`
  // Palvelin suljetaan vasta testien jälkeen, kuten testiajurit tekevät.
  const palvelin = (n = '') => skripti(`palvelin-ja-testit${n}`, `'${KOMENTO}' ajo palvelin${n} -- bash -c "touch '${y.juuri}/auki${n}'; ${portti(`kiinni${n}`)}" & ${portti(`auki${n}`)}
'${KOMENTO}' ajo testit${n} -- sh -c "printf 'testit${n} ' >> '${loki}'"; echo "testien arvo $?"; touch '${y.juuri}/kiinni${n}'; wait`)
  return { y, loki, lue, avaa, skripti, portti, tila, palvelin, tyhjana: () => odota(() => /käynnissä 0\/\d, jonossa 0\.\n$/.test(tila()), 'kaikki valmiit') }
}
const valmis = async (ajo, kuvaus) => { const r = await enintaan(60e3, ajo.loppu); assert.ok(r, `${kuvaus}: jäi jumiin`); assert.equal(r.koodi, 0, r.ulos); return r }

test('palvelin ja sitä käyttävät testit kulkevat rinnakkain vapaalla paikalla, eikä raja ylity', async t => {
  const { y, palvelin, lue, tyhjana } = apurit(t, 2), r = await valmis(y.taustalle('ajo', 'u', '--', palvelin()), 'raja 2')
  assert.match(r.ulos, /testien arvo 0/); assert.doesNotMatch(r.ulos, /ylittyy/); assert.equal(lue(), 'testit '); await tyhjana()
})

test('rajalla 1 testit pääsevät palvelimen rinnalle vasta, kun mikään ei etene, ja syy kerrotaan', async t => {
  const { y, palvelin, tila, lue, tyhjana, loki, avaa } = apurit(t, 1)
  const u = y.taustalle('ajo', 'u', '--', palvelin()) // oletus 60 s: ei ala testin aikana
  await odota(() => /käynnissä 1\/1[^]*käynnissä: palvelin \(ajon u sisällä\)[^]*odottaa: testit \(ajon u sisällä\), paikat ovat täynnä/.test(tila()), 'odotus näkyy'); await nuku(1500); assert.equal(lue(), '')
  avaa('kiinni'); await valmis(u, 'vapautunut paikka')
  writeFileSync(loki, ''); for (const n of ['auki', 'kiinni']) rmSync(join(y.juuri, n), { force: true })
  const r = await valmis(y.taustalle('ajo', 'u', '--', palvelin(), { env: NOPEA }), 'raja 1'); assert.equal(lue(), 'testit ')
  assert.match(r.ulos, /Ajoraja ylittyy: "testit" alkaa, vaikka käynnissä on jo 1\/1\.[^\n]*1 sekuntiin[^\n]*\(palvelin\)[^\n]*Seuraava ylitys on mahdollinen aikaisintaan 10 s kuluttua/); assert.match(r.ulos, /odottaa: paikat ovat täynnä\. Jos mikään ajo ei ala eikä pääty, raja voi ylittyä \d s kuluttua/); await tyhjana()
})

test('kaksi agenttia ajaa yhtä aikaa palvelimen ja testit: kumpikaan ei jää jumiin', async t => {
  const { y, palvelin, lue, tyhjana } = apurit(t, 2)
  const ajot = [1, 2].map(n => y.taustalle('ajo', `u${n}`, '--', palvelin(n), { env: NOPEA })); for (const a of ajot) await valmis(a, 'kaksi agenttia')
  assert.deepEqual(lue().trim().split(' ').sort(), ['testit1', 'testit2']); await tyhjana()
})

test('kolmannen tason palvelin ja testit eivät jää jumiin', async t => {
  const { y, palvelin, lue, tyhjana } = apurit(t, 1); await valmis(y.taustalle('ajo', 'u', '--', KOMENTO, 'ajo', 's', '--', palvelin(), { env: NOPEA }), 'kolmas taso'); assert.equal(lue(), 'testit '); await tyhjana()
})

test('tyhjällä ympäristöllä irrotettu ajo ei jää jumiin, vaikka sen kutsuja odottaa sitä', async t => {
  const { y, skripti, lue, loki, portti, tyhjana } = apurit(t, 1)
  const irti = skripti('irti', `(env -i PATH="$PATH" HOME="$HOME" TIIMI_AJOJUMI_S=1 TIIMI_AJOVALI_S=0 TIIMI_OSAT="$TIIMI_OSAT" '${KOMENTO}' ajo k -- sh -c "printf k >> '${loki}'; touch '${y.juuri}/valmis'" &) >/dev/null 2>&1; ${portti('valmis')}`)
  await valmis(y.taustalle('ajo', 'u', '--', KOMENTO, 'ajo', 's', '--', irti, { env: NOPEA }), 'env -i'); assert.equal(lue(), 'k'); await tyhjana()
})

test('raja ei ylity, kun jokin ajo etenee itsenäisesti, muisti ei riitä projektin rajaan tai on hiljaista', async t => {
  const { y, palvelin, lue, avaa, portti, tila, tyhjana } = apurit(t, 2), odottaa = syy => odota(() => new RegExp(`odottaa: testit [^\\n]*${syy}`).test(tila()), `odotuksen syy: ${syy}`)
  // Toisen istunnon ajo ei odota ketään: sen paikka vapautuu aikanaan.
  const muu = y.taustalle('ajo', 'muu', '--', 'bash', '-c', portti('muu')); await odota(() => /käynnissä 1\/2/.test(tila()), 'muu ajo')
  const u = y.taustalle('ajo', 'u', '--', palvelin(), { env: NOPEA }); await odottaa('paikat'); await nuku(2500); assert.equal(lue(), '')
  y.ok('ajo', 'raja', '1'); writeFileSync(join(y.repo, 'CLAUDE.md'), 'Vapaata muistia vähintään 9000 Mt .\n'); avaa('muu'); await valmis(muu, 'muu')
  await odota(() => /käynnissä 1\/1/.test(tila()), 'vain palvelin'); await nuku(2500); assert.equal(lue(), '', 'projektin muistiraja')
  y.muisti(9500); const h = y.taustalle('hiljaa', 'h', '--', 'bash', '-c', portti('hiljaa')); await odota(() => /Hiljainen hetki: h/.test(tila()), 'hiljaista'); const ennen = lue(); await nuku(2500); assert.equal(lue(), ennen); avaa('hiljaa'); await h.loppu
  await valmis(u, 'lopuksi'); assert.equal(lue(), 'testit '); await tyhjana()
})

test('samaan aikaan jonottava ajo pääsee eteen, vaikka toisen ajon sisällä on monta rinnakkaista', async t => {
  const { y, skripti, lue, loki, portti, avaa, tila, tyhjana } = apurit(t, 2)
  const monta = skripti('monta', `for i in 1 2 3 4; do '${KOMENTO}' ajo s$i -- bash -c "printf s >> '${loki}'; ${portti('auki')}; printf . >> '${loki}'" & done; wait`)
  const u = y.taustalle('ajo', 'u', '--', monta); await odota(() => lue() === 'ss', 'kaksi rinnakkain')
  const muu = y.taustalle('ajo', 'muu', '--', 'sh', '-c', `printf m >> '${loki}'`); await odota(() => /käynnissä 2\/2, jonossa 1[^]*jono menee edelle/.test(tila()), 'jono'); await nuku(400); assert.equal(lue(), 'ss')
  avaa('auki'); await valmis(muu, 'jono'); await valmis(u, 'monta'); assert.equal(lue().replace(/[^s]/g, '').length, 4); await tyhjana()
})

test('tapettu odottaja ei jää kirjanpitoon', async t => {
  const { y, palvelin, tila, avaa, tyhjana } = apurit(t, 1), u = y.taustalle('ajo', 'u', '--', palvelin()); await odota(() => /odottaa: testit/.test(tila()), 'odottaja')
  const [pid] = readdirSync(join(y.tila, 'ajot/odottaa'))
  // Ei kesken kirjanpidon: tapetun komennon lukko vanhenee vasta 30 sekunnissa.
  await odota(() => { process.kill(+pid, 'SIGSTOP'); if (!existsSync(join(y.tila, 'ajot/lukko'))) return true; process.kill(+pid, 'SIGCONT'); return false }, 'odottaja lukon ulkopuolella')
  process.kill(+pid, 'SIGKILL'); await odota(() => !/odottaa: /.test(tila()), 'merkintä poistuu')
  avaa('kiinni'); await u.loppu; await tyhjana()
})

test('toisistaan riippumattomat pitkät ajot eivät kerry rajan yli', async t => {
  const { y, skripti, loki, lue, portti, avaa, tila, tyhjana } = apurit(t, 2)
  const kuusi = skripti('kuusi', `for i in 1 2 3 4 5 6; do '${KOMENTO}' ajo s$i -- bash -c "printf s >> '${loki}'; ${portti('auki')}" & done; wait`)
  const u = y.taustalle('ajo', 'u', '--', kuusi, { env: NOPEA }); await odota(() => lue() === 'sss', 'yksi ylitys'); assert.match(tila(), /käynnissä 3\/2[^]*rajan yli/)
  assert.doesNotMatch(tila(), /jono menee edelle/)
  for (const r of tila().split('\n')) assert.ok(r.length <= 80, r)
  await nuku(3000); assert.equal(lue(), 'sss'); avaa('auki'); assert.match((await valmis(u, 'kuusi ajoa')).ulos, /paikat ovat täynnä/); assert.equal(lue(), 'ssssss'); await tyhjana()
})

test('kaksi palvelinta ja testit rajalla 1 eivät jää jumiin', async t => {
  const { y, skripti, loki, lue, portti, tyhjana } = apurit(t, 1), palvelin = n => `'${KOMENTO}' ajo p${n} -- bash -c "touch '${y.juuri}/auki${n}'; ${portti('kiinni')}" & ${portti(`auki${n}`)}`
  const r = await valmis(y.taustalle('ajo', 'u', '--', skripti('kaikki', `${palvelin(1)}\n${palvelin(2)}\n'${KOMENTO}' ajo testit -- sh -c "printf testit >> '${loki}'"; touch '${y.juuri}/kiinni'; wait`), { env: NOPEA }), 'kaksi palvelinta')
  assert.equal(lue(), 'testit'); assert.match(r.ulos, /"testit" alkaa, vaikka käynnissä on jo 2\/1\.[^\n]*päättynyt 10 sekuntiin/); await tyhjana()
})

test('ylitykset lasketaan koko jonosta: kaksi agenttia eivät saa kumpikin omaansa', async t => {
  const { y, skripti, loki, lue, portti, avaa, tila, tyhjana } = apurit(t, 2)
  const monta = n => skripti(`monta${n}`, `for i in 1 2 3; do '${KOMENTO}' ajo a${n}-$i -- bash -c "printf ${n} >> '${loki}'; ${portti('auki')}" & done; wait`)
  const ajot = [1, 2].map(n => y.taustalle('ajo', `u${n}`, '--', monta(n), { env: NOPEA })); await odota(() => lue().length === 3, 'yksi ylitys')
  await nuku(3000); assert.equal(lue().length, 3); assert.equal(tila().match(/rajan yli/g).length, 1); assert.match(tila(), /käynnissä 3\/2/)
  avaa('auki'); for (const a of ajot) await valmis(a, 'kaksi agenttia'); assert.equal(lue().length, 6); await tyhjana()
})

test('kun vain projektin muistiraja estää ylityksen, odottava ajo kertoo sen eikä mennyttä aikaa', async t => {
  const { y, palvelin, lue, tila, tyhjana } = apurit(t, 1); writeFileSync(join(y.repo, 'CLAUDE.md'), 'Vapaata muistia vähintään 9000 Mt .\n'); y.muisti(6000)
  const u = y.taustalle('ajo', 'u', '--', palvelin(), { env: NOPEA }), syy = /odottaa: testit [^\n]*muisti ei riitä projektin rajaan \(9000 Mt\)/
  await odota(() => syy.test(tila()), 'projektin raja syynä')
  // Muisti käy alle ajon oman rajan ja palaa: odotusaika on jo täynnä.
  y.muisti(1000); await odota(() => /odottaa: testit [^\n]*muisti ei riitä\n/.test(tila()), 'ajon oma raja syynä'); y.muisti(6000); await odota(() => syy.test(tila()), 'projektin raja uudestaan'); assert.equal(lue(), '')
  y.muisti(9500); const r = await valmis(u, 'muisti riittää'); assert.match(r.ulos, /muisti ei riitä projektin rajaan/); assert.doesNotMatch(r.ulos, /ylittyä -/); assert.equal(lue(), 'testit '); await tyhjana()
})
