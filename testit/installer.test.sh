#!/usr/bin/env bash
# Asentimen testit tyhjissä kotihakemistoissa. Ei verkkoa, ei pääkäyttäjän oikeuksia, ei kosketa omiin ~/.claude- ja ~/.gemini-kansioihin.
# Aja: bash testit/installer.test.sh
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT

mkdir -p "$T/paketti/Tiimi-main"; (cd "$REPO" && tar cf - --exclude=.git .) | tar xf - -C "$T/paketti/Tiimi-main"
tar czf "$T/paketti.tar.gz" -C "$T/paketti" Tiimi-main

# koti <nimi>: tyhjä koti ja claude-jäljitelmä, joka kirjaa kutsut. Koneen omat claude ja agy eivät näy polussa.
koti() {
  local k="$T/$1" o; mkdir -p "$k/.local/bin" "$k/ohjelmat"
  for o in bash sh env cat cut awk sed grep sort head tail find tar gzip curl git node tmux ps free sha256sum mktemp mkdir mv cp rm rmdir dirname basename uname id date wc tr chmod setsid flock seq touch ls; do ln -s "$(command -v "$o")" "$k/ohjelmat/$o"; done
  printf '#!/bin/bash\n[ "$1" = --version ] && { echo "2.1.358 (Claude Code)"; exit; }\necho "$*" >> "%s/claude.loki"\n' "$k" > "$k/.local/bin/claude"; chmod +x "$k/.local/bin/claude"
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

pidit=(); for t in uusi muokattu puuttuvat gemini vanha_versio katkennut paivita; do "testi_$t" & pidit+=($!); done
viat=0; for p in "${pidit[@]}"; do wait "$p" || viat=$((viat + 1)); done
[ "$viat" = 0 ] && echo "Kaikki läpi." || { echo "Epäonnistuneita ryhmiä: $viat"; exit 1; }
