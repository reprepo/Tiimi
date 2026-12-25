#!/usr/bin/env bash
# Asentimen testit tyhjissä kotihakemistoissa. Ei verkkoa, ei pääkäyttäjän oikeuksia, ei kosketa omiin ~/.claude- ja ~/.gemini-kansioihin.
# Aja: bash testit/installer.test.sh
set -uo pipefail
unset CLAUDE_CONFIG_DIR # testaajan oma asetuskansio ei saa vaikuttaa eikä muuttua
REPO="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT

mkdir -p "$T/paketti/Tiimi-main"; (cd "$REPO" && tar cf - --exclude=.git .) | tar xf - -C "$T/paketti/Tiimi-main"
tar czf "$T/paketti.tar.gz" -C "$T/paketti" Tiimi-main

# Koneen rm voi olla kääre, joka etsii seuraavan rm:n polusta (Clauden istunnossa on sellainen). Linkkinä koekodissa se ei löytäisi sitä,
# koska polussa on vain koekodin ohjelmat. Siksi rm kutsutaan koneen omalla polulla.
koneen_rm() { printf '#!/bin/bash\nPATH=%q exec rm "$@"\n' "$PATH" > "$1/ohjelmat/rm"; chmod +x "$1/ohjelmat/rm"; }

# koti <nimi>: tyhjä koti ja claude-jäljitelmä, joka kirjaa kutsut. Koneen omat claude ja agy eivät näy polussa.
koti() {
  local k="$T/$1" o; mkdir -p "$k/.local/bin" "$k/ohjelmat"
  for o in bash sh env cat cut awk sed grep sort head tail find tar gzip curl git node tmux ps free sha256sum mktemp mkdir mv cp rmdir dirname basename readlink uname id date wc tr chmod setsid flock seq touch ls; do ln -s "$(command -v "$o")" "$k/ohjelmat/$o"; done; koneen_rm "$k"
  printf '#!/bin/bash\n[ "$1" = --version ] && { echo "2.1.358 (Claude Code)"; exit; }\necho "$*" >> "%s/claude.loki"; echo "${CLAUDE_CONFIG_DIR:-oletus} $*" >> "$HOME/kansiot.loki"\n' "$k" > "$k/.local/bin/claude"; chmod +x "$k/.local/bin/claude"
  echo "$k"
}
# aja <koti> [valinnat]: putkesta kuten käyttäjällä, ilman päätettä.
aja() { local k="$1"; shift; HOME="$k" PATH="$k/.local/bin:$k/ohjelmat" TIIMI_PAKETTI="file://$T/paketti.tar.gz" setsid -w bash -s -- "$@" < "$REPO/installer.sh" 2>&1; }
ok() { if eval "$2"; then echo "ok    $1"; else echo "VIKA  $1"; return 1; fi; }

testi_uusi() {
  local k u; k="$(koti uusi)"; u="$(aja "$k")"
  ok "uusi: tiedostot, suoritusoikeus ja lisäosa" '[ -x $k/.local/bin/tiimi ] && [ -x $k/.claude/skills/muistivahti/vahti.sh ] && [ -f $k/.local/share/tiimi/agentit.mjs ] && [ ! -e $k/.gemini ] && grep -q "plugin install tiimi-agentit@tiimi" $k/claude.loki' || { echo "$u"; return 1; }
  ok "uusi: komento toimii" 'HOME=$k $k/.local/bin/tiimi --apua | grep -q "tiimi paivita"' || return 1
  ok "uusi: asennettu versio" '[ "$(HOME=$k TIIMI_PAIVITYSTARKISTUS=0 $k/.local/bin/tiimi --versio)" = "tiimi $(cat $REPO/yhteinen/VERSIO)" ] && grep -q "Valmis: tiimi $(cat $REPO/yhteinen/VERSIO) on asennettu" <<<"$u"' || return 1
  u="$(aja "$k")"; ok "toinen ajo ei muuta mitään" 'grep -q "ajan tasalla" <<<"$u" && [ ! -e $k/.local/share/tiimi/varmuuskopiot ]'
}
testi_muokattu() {
  local k u; k="$(koti muokattu)"; mkdir -p "$k/.claude/skills/katselmus" "$k/.claude/skills/oma"
  echo oma > "$k/.claude/skills/katselmus/SKILL.md"; echo oma > "$k/.claude/skills/oma/SKILL.md"
  aja "$k" >/dev/null
  ok "ennestään ollut tiedosto varmuuskopioidaan" 'grep -qx oma $k/.local/share/tiimi/varmuuskopiot/*/.claude/skills/katselmus/SKILL.md && grep -q "^name: katselmus" $k/.claude/skills/katselmus/SKILL.md' || return 1
  rm -r "$k/.local/share/tiimi/varmuuskopiot"; echo lisäys >> "$k/.claude/tiimi/SAANNOT.md"
  # Vanhasta versiosta jäänyt tiedosto, jota paketissa ei enää ole.
  echo vanha > "$k/.claude/skills/tiimi/vanha.md"; printf '%s  %s\n' "$(sha256sum < "$k/.claude/skills/tiimi/vanha.md" | cut -d' ' -f1)" "$k/.claude/skills/tiimi/vanha.md" >> "$k/.local/share/tiimi/asennetut.sha256"
  aja "$k" >/dev/null
  ok "päivitys: oma muokkaus talteen, poistunut tiedosto pois" 'tail -1 $k/.local/share/tiimi/varmuuskopiot/*/.claude/tiimi/SAANNOT.md | grep -qx lisäys && [ ! -e $k/.claude/skills/tiimi/vanha.md ]' || return 1
  u="$(aja "$k" --poista)"; ok "poisto ilman päätettä ei poista kysymättä" '[ -e $k/.local/bin/tiimi ]' || return 1
  aja "$k" --poista --kylla >/dev/null
  ok "poisto: omat tiedostot jäävät" '[ ! -e $k/.local/bin/tiimi ] && [ ! -e $k/.claude/skills/tiimi ] && [ -f $k/.claude/skills/oma/SKILL.md ] && grep -q "plugin uninstall" $k/claude.loki'
}
testi_puuttuvat() {
  local k u; k="$(koti puuttuvat)"
  # Koneella on kaikki muu paitsi tmux. apt-get "asentaa" sen.
  rm "$k/ohjelmat/tmux"
  printf '#!/bin/bash\necho "$*" >> "%s/apt.loki"\n[ "$1" = install ] && { echo "#!/bin/bash" > "%s/ohjelmat/tmux"; chmod +x "%s/ohjelmat/tmux"; }\nexit 0\n' "$k" "$k" "$k" > "$k/ohjelmat/apt-get"
  printf '#!/bin/bash\nexec "$@"\n' > "$k/ohjelmat/sudo"; chmod +x "$k/ohjelmat/"{apt-get,sudo}
  u="$(aja "$k")"; ok "puuttuva ohjelma: ilman lupaa vain komento" 'grep -q "install -y tmux" <<<"$u" && [ ! -e $k/apt.loki ] && [ ! -e $k/.local/bin/tiimi ]' || { echo "$u"; return 1; }
  u="$(aja "$k" --kylla)"; ok "puuttuva ohjelma: luvan kanssa asennetaan" 'grep -qx "install -y tmux" $k/apt.loki && [ -x $k/.local/bin/tiimi ]' || { echo "$u"; return 1; }
  mv "$k/ohjelmat/find" "$k/find"; u="$(aja "$k")"; ok "puuttuva find: ehdotetaan pakettia findutils" 'grep -q "install -y findutils" <<<"$u"' || { echo "$u"; return 1; }
  printf '#!/bin/bash\nexit 1\n' > "$k/ohjelmat/find"; chmod +x "$k/ohjelmat/find"; u="$(aja "$k")"
  ok "keskeytynyt tiedostojen luettelo ei näytä valmiilta" 'grep -q "luettelo ei valmistunut" <<<"$u" && ! grep -q "Valmis:" <<<"$u"' || { echo "$u"; return 1; }
  mv "$k/find" "$k/ohjelmat/find"
  rm "$k/ohjelmat/flock"; u="$(aja "$k")"; ok "puuttuva flock: ehdotetaan pakettia util-linux" 'grep -q "install -y util-linux" <<<"$u"' || { echo "$u"; return 1; }
}
testi_gemini() {
  local k u a; k="$(koti gemini)"; a="$k/.gemini/antigravity-cli/settings.json"
  mv "$k/.local/bin/claude" "$k/claude"; printf '#!/bin/bash\n' > "$k/.local/bin/agy"; chmod +x "$k/.local/bin/agy"
  mkdir -p "$(dirname "$a")"; echo '{"model":"oma","statusLine":{"type":"command","command":"echo oma","padding":2}}' > "$a"; chmod 600 "$a"
  u="$(aja "$k")"
  ok "vain Gemini: roolit ja säännöt, ei Claude-kansiota" '[ -f $k/.gemini/config/skills/tiimi/SKILL.md ] && [ -f $k/.gemini/config/agents/metsastaja.md ] && [ -f $k/.gemini/tiimi/SAANNOT.md ] && [ ! -e $k/.claude ] && grep -q "käynnistä agy" <<<"$u"' || { echo "$u"; return 1; }
  ok "vain Gemini: tilarivi lisätään, muut asetukset ja oikeudet säilyvät" 'grep -q tilarivi.mjs $a && grep -q "\"model\": \"oma\"" $a && grep -q "\"padding\": 2" $a && [ "$(stat -c %a $a)" = 600 ]' || { cat "$a"; return 1; }
  ok "tilarivi näyttää käyttäjän oman rivin" '[ "$(echo "{}" | HOME=$k node $k/.local/share/tiimi/tilarivi.mjs)" = oma ]' || return 1
  aja "$k" >/dev/null; ok "toinen ajo ei hukkaa alkuperäistä tilariviä" 'grep -q "echo oma" $k/.local/share/tiimi/alkuperainen-tilarivi.json' || return 1
  mv "$k/claude" "$k/.local/bin/claude"; aja "$k" >/dev/null
  ok "molemmat löytyvät: asennetaan molempiin kysymättä" '[ -f $k/.claude/skills/tiimi/SKILL.md ] && [ -f $k/.gemini/config/skills/tiimi/SKILL.md ]' || return 1
  echo 9.9.9 > "$k/.local/share/tiimi/uusin-versio" # päivitystarkistuksen tieto lähtee mukana
  aja "$k" --poista --kylla >/dev/null
  ok "poisto palauttaa alkuperäisen tilarivin" 'grep -q "echo oma" $a && ! grep -q tilarivi.mjs $a && [ ! -e $k/.gemini/config/skills/tiimi ] && [ ! -e $k/.local/share/tiimi ]' || { cat "$a"; find "$k/.local/share"; return 1; }
}
testi_vanha_versio() {
  local k; k="$(koti vanha)"; aja "$k" >/dev/null
  # Ensimmäinen versio piti luettelon ja lokien lukijan kansiossa ~/.claude/tiimi.
  echo vanha > "$k/.claude/tiimi/agentit.mjs"
  { cat "$k/.local/share/tiimi/asennetut.sha256"; printf '%s  %s\n' "$(echo vanha | sha256sum | cut -d' ' -f1)" "$k/.claude/tiimi/agentit.mjs"; } > "$k/.claude/tiimi/asennetut.sha256"
  rm "$k/.local/share/tiimi/asennetut.sha256"; aja "$k" >/dev/null
  ok "päivitys ensimmäisestä versiosta: vanhat paikat siivotaan, ei turhia varmuuskopioita" '[ ! -e $k/.claude/tiimi/agentit.mjs ] && [ ! -e $k/.claude/tiimi/asennetut.sha256 ] && [ -f $k/.local/share/tiimi/asennetut.sha256 ] && [ ! -e $k/.local/share/tiimi/varmuuskopiot ]'
}
testi_katkennut() {
  local k; k="$(koti katkennut)"
  head -c 9000 "$REPO/installer.sh" | HOME="$k" PATH="$k/.local/bin:$k/ohjelmat" bash >/dev/null 2>&1
  ok "katkennut lataus ei asenna mitään" '[ ! -e $k/.claude ] && [ ! -e $k/.local/bin/tiimi ]'
}
testi_paivita() {
  local k; k="$(koti paivita)"; aja "$k" >/dev/null; rm "$k/.local/share/tiimi/agentit.mjs"; mkdir "$k/muualla"
  (cd "$k/muualla" && HOME="$k" PATH="$k/.local/bin:$k/ohjelmat" TIIMI_ASENNIN="file://$REPO/installer.sh" TIIMI_PAKETTI="file://$T/paketti.tar.gz" tiimi paivita >"$k/ulos" 2>&1)
  ok "tiimi paivita toimii git-repon ulkopuolella" '[ -f $k/.local/share/tiimi/agentit.mjs ] && grep -q Valmis $k/ulos' || { cat "$k/ulos"; return 1; }
}
testi_klooni() {
  local k; k="$(koti klooni)"; mkdir "$k/klooni"; cp -r "$T/paketti/Tiimi-main/." "$k/klooni"; echo '# vanha klooni' >> "$k/klooni/bin/tiimi"
  (cd "$k/klooni" && aja "$k" >/dev/null)
  ok "putkesta ajettu asennin lataa uusimman myös Tiimin kloonissa" 'cmp -s $REPO/bin/tiimi $k/.local/bin/tiimi' || return 1
  HOME="$k" PATH="$k/.local/bin:$k/ohjelmat" bash "$k/klooni/installer.sh" >/dev/null 2>&1 </dev/null
  ok "kloonista ajettu asennin asentaa kloonin tiedostot" 'grep -qx "# vanha klooni" $k/.local/bin/tiimi'
}
testi_erikoiset() {
  local k u; k="$(koti erikoiset)"; mkdir -p "$k/dot" "$k/.claude/tiimi"
  echo oma > "$k/dot/ohje"; ln -s "$k/dot/ohje" "$k/.claude/tiimi/SAANNOT.md"; aja "$k" >/dev/null
  ok "linkki säilyy linkkinä, ja oma sisältö menee talteen" '[ -L $k/.claude/tiimi/SAANNOT.md ] && cmp -s $k/dot/ohje $REPO/claude/tiimi/SAANNOT.md && grep -qx oma $k/.local/share/tiimi/varmuuskopiot/*/.claude/tiimi/SAANNOT.md' || return 1
  chmod -x "$k/.local/bin/tiimi"; aja "$k" >/dev/null; ok "kadonnut suoritusoikeus palautuu" '[ -x $k/.local/bin/tiimi ]' || return 1
  # Kello seisoo: kaksi asennusta samalla sekunnilla.
  rm "$k/ohjelmat/date"; printf '#!/bin/bash\necho 20260101-000000\n' > "$k/ohjelmat/date"; chmod +x "$k/ohjelmat/date"
  for u in eka toka; do echo "$u" > "$k/.claude/skills/katselmus/SKILL.md"; aja "$k" >/dev/null; done
  ok "varmuuskopio ei korvaa edellistä" '[ "$(cat $k/.local/share/tiimi/varmuuskopiot/20260101-*/.claude/skills/katselmus/SKILL.md | sort | paste -sd,)" = eka,toka ]' || return 1
  k="$(koti kansio)"; mkdir -p "$k/.claude/tiimi/SAANNOT.md"; u="$(aja "$k")"
  ok "kansio tiedoston paikalla: syy kerrotaan eikä mitään asenneta" 'grep -q "paikalla on kansio: $k/.claude/tiimi/SAANNOT.md" <<<"$u" && [ ! -e $k/.local/share/tiimi/agentit.mjs ]' || { echo "$u"; return 1; }
  k="$(koti kansio2)"; aja "$k" >/dev/null; rm "$k/.claude/tiimi/SAANNOT.md"; mkdir -p "$k/.claude/tiimi/SAANNOT.md/oma"; u="$(aja "$k" --poista --kylla)"
  ok "poisto jättää tiedoston paikalle tehdyn kansion ja poistaa muut" '[ -d $k/.claude/tiimi/SAANNOT.md/oma ] && [ ! -e $k/.local/bin/tiimi ] && [ ! -e $k/.local/share/tiimi ]' || { echo "$u"; return 1; }
  k="$(koti tiedosto)"; mkdir -p "$k/.claude/skills"; echo oma > "$k/.claude/skills/tiimi"; u="$(aja "$k")"
  ok "tiedosto kansion paikalla: syy kerrotaan eikä mitään asenneta" 'grep -q "paikalla on tiedosto tai rikkinäinen linkki: $k/.claude/skills/tiimi" <<<"$u" && [ ! -e $k/.local/share/tiimi/agentit.mjs ]' || { echo "$u"; return 1; }
}
testi_pitka_luettelo() { # keskeytyneet asennukset kasvattavat luetteloa
  local k r; k="$(koti pitka)"; r="$k/.gemini/config/skills/tiimi/SKILL.md"
  printf '#!/bin/bash\n' > "$k/ohjelmat/agy"; chmod +x "$k/ohjelmat/agy"; aja "$k" >/dev/null; [ -f "$r" ] || { echo "VIKA  Gemini-rooleja ei asennettu"; return 1; }
  printf '%064d  /ei-ole/%0100000d\n' 0 0 >> "$k/.local/share/tiimi/asennetut.sha256"; rm "$k/ohjelmat/agy"; aja "$k" >/dev/null
  ok "Gemini-roolit säilyvät päivityksessä, vaikka luettelo on pitkä eikä agy ole polussa" '[ -f $r ]'
}
testi_linkki_ja_kilpa() {
  local k u p; k="$(koti rikki)"; mkdir "$k/.claude"; ln -s "$k/puuttuu" "$k/.claude/skills"; u="$(aja "$k")"
  ok "rikkinäinen linkki kansiopolussa: syy kerrotaan eikä mitään asenneta" 'grep -q "rikkinäinen linkki: $k/.claude/skills" <<<"$u" && [ ! -e $k/.local/share/tiimi ]' || { echo "$u"; return 1; }
  k="$(koti osa)"; mkdir -p "$k/.local/share"; echo oma > "$k/.local/share/tiimi"; u="$(aja "$k")"
  ok "tiedosto tiimin kansion paikalla: syy kerrotaan" 'grep -q "rikkinäinen linkki: $k/.local/share/tiimi" <<<"$u" && grep -qx oma $k/.local/share/tiimi' || { echo "$u"; return 1; }
  # Kaksi asennusta yhtä aikaa, kun käyttäjällä on muokattuja tiedostoja.
  k="$(koti kilpa)"; aja "$k" >/dev/null; for u in "$k"/.claude/skills/*/SKILL.md; do echo oma >> "$u"; done
  aja "$k" > "$k/u1" & p=$!; aja "$k" > "$k/u2"; wait "$p"
  ok "kaksi asennusta yhtä aikaa onnistuu, ja muokkaukset säilyvät" 'grep -q "Valmis:" $k/u1 && grep -q "Valmis:" $k/u2 && [ "$(cat $k/.local/share/tiimi/varmuuskopiot/*/.claude/skills/*/SKILL.md | grep -cx oma)" = "$(ls $k/.claude/skills/*/SKILL.md | wc -l)" ]' || { cat "$k/u1" "$k/u2"; return 1; }
}
testi_keskeytynyt() {
  local k mv u; k="$(koti keskeytynyt)"; mv="$(readlink "$k/ohjelmat/mv")"; rm "$k/ohjelmat/mv"
  printf '#!/bin/bash\n[ "${@: -1}" = "%s/.claude/tiimi/SAANNOT.md" ] && { kill -TERM $PPID; exit 1; }\nexec %s "$@"\n' "$k" "$mv" > "$k/ohjelmat/mv"; chmod +x "$k/ohjelmat/mv"
  aja "$k" >/dev/null
  ok "keskeytynyt asennus ei jätä väliaikaisia tiedostoja" '[ -e $k/.local/share/tiimi/agentit.mjs ] && [ ! -e $k/.local/bin/tiimi ] && [ -z "$(find $k -name "*.uusi.*")" ]' || { ls -l "$k/.local/share/tiimi/agentit.mjs" "$k/.local/bin/tiimi"; find "$k" -name "*.uusi.*"; return 1; }
  # Toinen signaali saapuu, kun siivous on jo kesken.
  rm "$k/ohjelmat/mv" "$k/ohjelmat/rm"; printf '#!/bin/bash\nexit 1\n' > "$k/ohjelmat/mv"
  printf '#!/bin/bash\nkill -TERM $PPID\nPATH=%q exec rm "$@"\n' "$PATH" > "$k/ohjelmat/rm"; chmod +x "$k/ohjelmat/"{mv,rm}
  mkdir "$k/tmp"; TMPDIR="$k/tmp" aja "$k" >/dev/null
  ok "signaali kesken siivouksen ei jätä väliaikaisia tiedostoja" '[ -z "$(find $k -name "*.uusi.*")$(ls -A $k/tmp)" ]' || { find "$k" -name "*.uusi.*"; ls -A "$k/tmp"; return 1; }
  rm "$k/ohjelmat/mv"; ln -s "$mv" "$k/ohjelmat/mv"; koneen_rm "$k"; aja "$k" --poista --kylla >/dev/null
  ok "keskeytyneen asennuksen voi poistaa" '[ ! -e $k/.local/share/tiimi ] && [ ! -e $k/.claude/skills ]' || { find "$k/.claude" "$k/.local"; return 1; }
}
testi_asetuskansio() {
  local k u; k="$(koti asetus)"; u="$(CLAUDE_CONFIG_DIR="$k/oma kansio/" aja "$k")"
  ok "vaihdettu asetuskansio: roolit, säännöt ja lisäosa sinne, ei mitään kansioon ~/.claude" '[ -x "$k/oma kansio/skills/muistivahti/vahti.sh" ] && [ -f "$k/oma kansio/tiimi/SAANNOT.md" ] && [ ! -e $k/.claude ] && grep -q "asetuskansiossa $k/oma kansio\." <<<"$u" && grep -qx "$k/oma kansio plugin marketplace add $k/oma kansio/tiimi/lisaosat" $k/kansiot.loki && ! grep -q "^oletus plugin" $k/kansiot.loki' || { echo "$u"; cat "$k/kansiot.loki"; return 1; }
  ok "vaihdettu asetuskansio: ohjeiden polut osoittavat sinne" 'grep -qF "~/oma kansio/tiimi/SAANNOT.md" "$k/oma kansio/skills/lisays/SKILL.md" && grep -qF "~/oma kansio/skills/muistivahti/vahti.sh" "$k/oma kansio/skills/muistivahti/SKILL.md" && [ "$(grep -rlF "~/.claude/" --include="*.md" "$k/oma kansio")" = "$k/oma kansio/skills/tiimi-alusta/pohja.md" ]' || { grep -rnF "~/.claude/" "$k/oma kansio"; return 1; }
  u="$(CLAUDE_CONFIG_DIR="$k/oma kansio" aja "$k")"; ok "vaihdettu asetuskansio: toinen ajo ei muuta mitään" 'grep -q "ajan tasalla" <<<"$u" && [ ! -e $k/.local/share/tiimi/varmuuskopiot ]' || { echo "$u"; return 1; }
  u="$(aja "$k")"; ok "päivitys ilman muuttujaa päivittää sen kansion, johon roolit on asennettu" 'grep -q "ajan tasalla" <<<"$u" && [ ! -e $k/.claude ]' || { echo "$u"; return 1; }
  echo oma > "$k/oma kansio/skills/oma.md"; u="$(aja "$k" --poista --kylla)"
  ok "vaihdettu asetuskansio: poisto ilman muuttujaa" '[ "$(cd "$k/oma kansio" && find . -type f)" = ./skills/oma.md ] && [ ! -e $k/.local/share/tiimi ] && grep -qx "$k/oma kansio plugin uninstall tiimi-agentit@tiimi --scope user" $k/kansiot.loki' || { echo "$u"; find "$k/oma kansio"; return 1; }
}
testi_asetuskansio_vaihtuu() {
  local k u; k="$(koti vaihtuu)"; aja "$k" >/dev/null; echo lisäys >> "$k/.claude/skills/lisays/SKILL.md"; u="$(CLAUDE_CONFIG_DIR="$k/.claude-tyo" aja "$k")"
  ok "kansio vaihtuu asennuksen jälkeen: roolit molempiin, ja se kerrotaan" '[ -f $k/.claude/tiimi/SAANNOT.md ] && [ -f $k/.claude-tyo/tiimi/SAANNOT.md ] && grep -qx "  $k/.claude" <<<"$u" && grep -qx "  $k/.claude-tyo" <<<"$u" && grep -qx "  tiimi paivita --poista" <<<"$u" && grep -q "Muokkaamasi tiedostot" <<<"$u" && tail -1 $k/.local/share/tiimi/varmuuskopiot/*/.claude/skills/lisays/SKILL.md | grep -qx lisäys' || { echo "$u"; return 1; }
  ok "kaksi kansiota: kummankin ohjeet osoittavat omaan kansioon" 'cmp -s $k/.claude/skills/lisays/SKILL.md $REPO/claude/skills/lisays/SKILL.md && grep -qF "~/.claude-tyo/tiimi/SAANNOT.md" $k/.claude-tyo/skills/lisays/SKILL.md' || return 1
  echo vanha > "$k/.claude/tiimi/SAANNOT.md"; echo vanha > "$k/.claude-tyo/tiimi/SAANNOT.md"; aja "$k" >/dev/null
  ok "kaksi kansiota: päivitys korjaa molemmat" 'cmp -s $k/.claude/tiimi/SAANNOT.md $REPO/claude/tiimi/SAANNOT.md && cmp -s $k/.claude-tyo/tiimi/SAANNOT.md $REPO/claude/tiimi/SAANNOT.md' || return 1
  aja "$k" --poista --kylla >/dev/null; ok "kaksi kansiota: poisto poistaa molemmista" '[ ! -e $k/.claude/skills ] && [ ! -e $k/.claude-tyo ] && [ ! -e $k/.local/bin/tiimi ] && grep -q "^oletus plugin uninstall" $k/kansiot.loki && grep -q "^$k/.claude-tyo plugin uninstall" $k/kansiot.loki' || { find "$k/.claude" "$k/.claude-tyo"; return 1; }
  k="$(koti siirretty)"; aja "$k" >/dev/null; mv "$k/.claude" "$k/uusi"; u="$(CLAUDE_CONFIG_DIR="$k/uusi" aja "$k")"
  ok "käyttäjä siirsi koko kansion: ei turhia varmuuskopioita eikä vanhaa kansiota takaisin" '[ ! -e $k/.claude ] && [ ! -e $k/.local/share/tiimi/varmuuskopiot ] && grep -qF "~/uusi/tiimi/SAANNOT.md" $k/uusi/skills/lisays/SKILL.md && ! grep -qF "$k/.claude/" $k/.local/share/tiimi/asennetut.sha256' || { echo "$u"; return 1; }
  k="$(koti kenoviiva)"; CLAUDE_CONFIG_DIR="$k/a\\b" aja "$k" >/dev/null; u="$(CLAUDE_CONFIG_DIR="$k/a\\b" aja "$k")"
  ok "kenoviiva kansion nimessä: toinen ajo ei muuta mitään" '[ -f "$k/a\\b/tiimi/SAANNOT.md" ] && grep -q "ajan tasalla" <<<"$u" && [ ! -e $k/.local/share/tiimi/varmuuskopiot ]' || { echo "$u"; return 1; }
  k="$(koti tilde)"; u="$(CLAUDE_CONFIG_DIR="~/.claude-tyo" aja "$k")"
  ok "laajentamaton ~: syy kerrotaan eikä mitään asenneta" 'grep -q "ei ole täysi polku: ~/.claude-tyo$" <<<"$u" && grep -q "^  export CLAUDE_CONFIG_DIR=" <<<"$u" && [ ! -e $k/.local/share/tiimi ] && [ ! -e $k/.claude ]' || { echo "$u"; return 1; }
  k="$(koti asetuksissa)"; mkdir "$k/.claude"; printf '{"env":{"CLAUDE_CONFIG_DIR":"%s/muu"}}' "$k" > "$k/.claude/settings.json"; u="$(aja "$k")"
  ok "muuttuja tiedostossa ~/.claude/settings.json" '[ -f $k/muu/tiimi/SAANNOT.md ] && [ ! -e $k/.claude/skills ]' || { echo "$u"; return 1; }
}

pidit=(); for t in uusi muokattu puuttuvat gemini vanha_versio katkennut paivita klooni erikoiset pitka_luettelo linkki_ja_kilpa keskeytynyt asetuskansio asetuskansio_vaihtuu; do "testi_$t" & pidit+=($!); done
viat=0; for p in "${pidit[@]}"; do wait "$p" || viat=$((viat + 1)); done
[ "$viat" = 0 ] && echo "Kaikki läpi." || { echo "Epäonnistuneita ryhmiä: $viat"; exit 1; }
