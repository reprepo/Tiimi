#!/usr/bin/env bash
# Asentaa /tiimi-komennon Linuxiin (myös WSL) jokaiseen ohjelmaan, joka koneelta löytyy: Claude Code ja Gemini
# (Antigravity CLI, komento agy).
#
#   curl -fsSL https://raw.githubusercontent.com/reprepo/Tiimi/main/installer.sh | bash
#
# Valinnat (putkesta ajettaessa: ... | bash -s -- --kylla):
#   --kylla    vastaa kyllä kaikkiin kysymyksiin
#   --poista   poista asennetut tiedostot ja lisäosa
#   --apua     tämä ohje
#
# Tiedostot menevät kansioihin ~/.claude, ~/.gemini, ~/.local/share/tiimi ja ~/.local/bin. Jos olet muokannut jotain
# niistä, vanha versio tallennetaan ensin kansioon ~/.local/share/tiimi/varmuuskopiot. Pääkäyttäjän oikeuksia käytetään vain puuttuvien
# ohjelmien asentamiseen, ja siihen kysytään lupa.

set -euo pipefail

SKRIPTI="${BASH_SOURCE[0]:-}" # tyhjä, kun asennin tulee putkesta. Funktion sisällä se ei olisi.
REPO="reprepo/Tiimi"
PAKETTI="${TIIMI_PAKETTI:-https://codeload.github.com/$REPO/tar.gz/refs/heads/main}"
NODE_VAHINTAAN=18
CLAUDE_VAHINTAAN="2.1.287" # agenttilistan lisäosa vaatii tämän

CLAUDEN="$HOME/.claude"
GEMININ="$HOME/.gemini"
TIIMI="$HOME/.local/share/tiimi"
LUETTELO="$TIIMI/asennetut.sha256" # mitä asennettiin: tästä näkee, onko käyttäjä muokannut tiedostoa
VANHA_LUETTELO="$CLAUDEN/tiimi/asennetut.sha256" # ensimmäisen version paikka
KYLLA=0
TMP=""; KESKEN="" # väliaikaiset: poistetaan, vaikka asennus keskeytyisi
CLAUDE=0; GEMINI=0 # mihin asennetaan

sano() { printf '%s\n' "$*"; }
virhe() { printf 'installer.sh: %s\n' "$*" >&2; exit 1; }
on() { command -v "$1" >/dev/null 2>&1; }
summa() { sha256sum "$1" | cut -d' ' -f1; }

# Asennin tulee usein putkesta, joten vastaus luetaan suoraan päätteeltä.
kysy() {
  [ "$KYLLA" = 1 ] && return 0
  local v=""
  { exec 3<>/dev/tty; } 2>/dev/null || return 1
  printf '%s [k/E] ' "$1" >&3; read -r v <&3 || true; exec 3>&-
  case "$v" in k|K|kyllä|y|Y) return 0 ;; *) return 1 ;; esac
}

versio_riittaa() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" = "$2" ]; } # versio_riittaa <on> <vähintään>

apua() {
  sano "Asentaa tai päivittää /tiimi-komennon Claude Codeen ja Geminiin (agy)."
  sano ""
  sano "Käyttö: installer.sh [valinnat]"
  sano "  --kylla    vastaa kyllä kaikkiin kysymyksiin"
  sano "  --poista   poista asennetut tiedostot ja lisäosa"
  sano "  --apua     tämä ohje"
}

# --- Tarvittavat ohjelmat -----------------------------------------------------------------------

paketinhallinta() { local p; for p in apt-get dnf pacman zypper apk; do if on "$p"; then echo "$p"; return; fi; done; }

asennuskomento() { # asennuskomento <paketinhallinta> <paketti>...
  local p="$1" sudo=""; shift
  [ "$(id -u)" = 0 ] || sudo="sudo "
  case "$p" in
    apt-get) echo "${sudo}apt-get update && ${sudo}apt-get install -y $*" ;;
    dnf) echo "${sudo}dnf install -y $*" ;;
    pacman) echo "${sudo}pacman -S --needed --noconfirm $*" ;;
    zypper) echo "${sudo}zypper --non-interactive install $*" ;;
    apk) echo "${sudo}apk add $*" ;;
  esac
}

ohjelmat() {
  local -a puuttuu=()
  local o
  for o in git tmux node curl tar; do on "$o" || puuttuu+=("$([ "$o" = node ] && echo nodejs || echo "$o")"); done
  on find || puuttuu+=(findutils)
  on grep || puuttuu+=(grep)
  { on ps && on free; } || puuttuu+=("$(case "$(paketinhallinta)" in apt-get|zypper) echo procps ;; *) echo procps-ng ;; esac)")
  { on flock && on setsid; } || puuttuu+=(util-linux)
  if [ "${#puuttuu[@]}" -gt 0 ]; then
    local p k; p="$(paketinhallinta)"
    sano "Puuttuvat ohjelmat: ${puuttuu[*]}"
    [ -n "$p" ] || virhe "tunnettua paketinhallintaa ei löytynyt. Asenna ohjelmat itse ja aja asennin uudestaan."
    k="$(asennuskomento "$p" "${puuttuu[@]}")"
    sano "  $k"
    kysy "Asennetaanko ne nyt?" || virhe "asenna puuttuvat ohjelmat yllä olevalla komennolla ja aja asennin uudestaan."
    bash -c "$k" </dev/null || virhe "ohjelmien asennus epäonnistui. Aja komento itse ja sitten asennin uudestaan."
  fi
  local node_on; node_on="$(node --version 2>/dev/null || true)"; node_on="${node_on#v}"
  versio_riittaa "${node_on:-0}" "$NODE_VAHINTAAN" || virhe "Node.js $NODE_VAHINTAAN tai uudempi tarvitaan, koneella on ${node_on:-ei mitään}. Ohje: https://nodejs.org/en/download"
}

# Ohjelma, johon on jo asennettu, päivitetään, vaikka sen komento ei juuri nyt löytyisi polusta.
# Ei grep -q: se katkaisisi putken kesken pitkän luettelon, ja vastaus olisi väärä (pipefail).
asennettu_kansioon() { [ -f "$LUETTELO" ] && cut -c67- "$LUETTELO" | grep "^$1/" >/dev/null; }

kohteet() {
  export PATH="$HOME/.local/bin:$PATH"
  if on agy || asennettu_kansioon "$GEMININ"; then GEMINI=1; fi
  if on claude || asennettu_kansioon "$CLAUDEN" || [ "$GEMINI" = 0 ]; then CLAUDE=1; claude_code; fi
}

claude_code() {
  if ! on claude && ! asennettu_kansioon "$CLAUDEN"; then
    sano "Claude Codea tai Antigravity CLI:tä (agy) ei löydy."
    kysy "Asennetaanko Claude Code Anthropicin omalla asentimella (https://claude.ai/install.sh)?" || virhe "asenna Claude Code (curl -fsSL https://claude.ai/install.sh | bash) tai Antigravity CLI (https://antigravity.google) ja aja asennin uudestaan."
    curl -fsSL https://claude.ai/install.sh -o "$TMP/claude.sh" && bash "$TMP/claude.sh" </dev/null || virhe "Claude Coden asennus epäonnistui."
    hash -r; on claude || virhe "Claude Code asennettiin, mutta komentoa claude ei löydy. Avaa uusi terminaali ja aja asennin uudestaan."
  fi
  on claude || return 0
  local v; v="$(claude --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n1 || true)"
  if ! versio_riittaa "${v:-0}" "$CLAUDE_VAHINTAAN"; then
    sano "Huom: Claude Code on versio ${v:-tuntematon}. Agenttilista vaatii version $CLAUDE_VAHINTAAN. Päivitä: claude update"
  fi
}

# --- Tiedostot ----------------------------------------------------------------------------------

# Tulostaa rivit "<lähde>\t<kohde>".
tiedostolista() {
  kansio "$1/yhteinen" "$TIIMI" || return 1
  if [ "$CLAUDE" = 1 ]; then kansio "$1/claude" "$CLAUDEN" || return 1; fi
  if [ "$GEMINI" = 1 ]; then kansio "$1/gemini" "$GEMININ" || return 1; fi
  printf '%s\t%s\n' "$1/bin/tiimi" "$HOME/.local/bin/tiimi" # viimeisenä: uusi komento tarvitsee uudet osat
}
kansio() {
  local f
  (cd "$1" && find . -type f -not -path '*/.claude-plugin/types/*' | sed 's|^\./||' | sort) | while IFS= read -r f; do printf '%s\t%s\n' "$1/$f" "$2/$f"; done
}

# Keskeytyneen asennuksen jälkeen luettelossa on samalle tiedostolle sekä vanha että uusi summa.
muokkaamaton() { [ -f "$LUETTELO" ] && grep -Fxq -- "$(summa "$1")  $1" "$LUETTELO"; }

VARMUUS=""
varmuuskopioi() {
  if [ -z "$VARMUUS" ]; then
    VARMUUS="$TIIMI/varmuuskopiot/$(date +%Y%m%d-%H%M%S)"
    if [ -e "$VARMUUS" ]; then VARMUUS+="-$$"; fi # toinen asennus samalla sekunnilla
  fi
  local kohde="$VARMUUS/${1#"$HOME"/}"
  mkdir -p "$(dirname "$kohde")"; cp -p "$1" "$kohde"
}

kerro_varmuuskopiot() { [ -z "$VARMUUS" ] || sano "Muokkaamasi tiedostot on tallennettu kansioon $VARMUUS"; }

# poista_asennettu <tiedosto>: käyttäjän muokkaama tiedosto varmuuskopioidaan ensin.
poista_asennettu() {
  [ -e "$1" ] || return 0
  if [ -d "$1" ]; then sano "Huom: tiedoston paikalla on kansio, jätetään: $1"; return 0; fi
  muokkaamaton "$1" || varmuuskopioi "$1"
  rm -f "$1"
}

siirra_luettelo() { if [ -f "$VANHA_LUETTELO" ]; then mkdir -p "$TIIMI"; [ -f "$LUETTELO" ] || cp "$VANHA_LUETTELO" "$LUETTELO"; rm -f "$VANHA_LUETTELO"; fi; }

asenna_tiedostot() {
  local lahde kohde paikka vanha uusi rivi maara=0 uusi_luettelo="$TMP/luettelo"
  : > "$uusi_luettelo"
  tiedostolista "$1" > "$TMP/lista" || virhe "asennettavien tiedostojen luettelo ei valmistunut."
  while IFS=$'\t' read -r lahde kohde; do
    [ ! -d "$kohde" ] || virhe "tiedoston paikalla on kansio: $kohde. Siirrä se muualle ja aja asennin uudestaan."
    paikka="${kohde%/*}"; while [ ! -e "$paikka" ] && [ ! -L "$paikka" ]; do paikka="${paikka%/*}"; done
    [ -d "$paikka" ] || virhe "kansion paikalla on tiedosto tai rikkinäinen linkki: $paikka. Siirrä se muualle ja aja asennin uudestaan."
  done < "$TMP/lista"
  mkdir -p "$TIIMI"
  while IFS=$'\t' read -r lahde kohde; do
    uusi="$(summa "$lahde")"; vanha=""; paikka="$kohde"
    if [ -e "$kohde" ]; then
      vanha="$(summa "$kohde")"; paikka="$(readlink -f "$kohde")" # linkki säilyy, ja sen kohde päivittyy
      if [ "$vanha" != "$uusi" ] && ! muokkaamaton "$kohde"; then varmuuskopioi "$kohde"; fi
    fi
    rivi="$uusi  $kohde"; printf '%s\n' "$rivi" >> "$uusi_luettelo"
    printf '%s\n' "$rivi" >> "$LUETTELO" # heti, jotta keskeytyneenkin asennuksen voi poistaa
    if [ "$vanha" != "$uusi" ] || { [ -x "$lahde" ] && [ ! -x "$paikka" ]; }; then
      mkdir -p "$(dirname "$paikka")"
      # Vaihto nimeämällä: käynnissä oleva tiimi lukee vanhan version loppuun.
      KESKEN="$paikka.uusi.$$"; cp -p "$lahde" "$KESKEN"; mv -f "$KESKEN" "$paikka"; KESKEN=""; maara=$((maara + 1))
    fi
  done < "$TMP/lista"
  # Uudesta versiosta poistuneet tiedostot.
  while IFS= read -r kohde; do
    grep -Fxq -- "$kohde" <(cut -c67- "$uusi_luettelo") || poista_asennettu "$kohde"
  done < <(cut -c67- "$LUETTELO")
  mv -f "$uusi_luettelo" "$LUETTELO"
  if [ "$maara" = 0 ]; then sano "Tiedostot olivat jo ajan tasalla."; else sano "Asennettu tai päivitetty $maara $([ "$maara" = 1 ] && echo tiedosto || echo tiedostoa)."; fi
  kerro_varmuuskopiot
}

lisaosa() {
  if { claude plugin marketplace add "$CLAUDEN/tiimi/lisaosat" && claude plugin install tiimi-agentit@tiimi --scope user; } >"$TMP/lisaosa" 2>&1 </dev/null; then
    sano "Agenttilista asennettu."
  else
    sano "Huom: agenttilistaa ei voitu asentaa. Muu tiimi toimii ilman sitä. Claude Coden viesti:"; tail -n 3 "$TMP/lisaosa"
    sano "Yritä uudestaan: claude plugin marketplace add $CLAUDEN/tiimi/lisaosat && claude plugin install tiimi-agentit@tiimi"
  fi
}

tilarivi() {
  if node "$TIIMI/tilarivi.mjs" --asenna 2>"$TMP/tilarivi"; then sano "Gemini: tiimin tila näkyy johtajan tilarivillä. Oma tilarivisi säilyy sen yläpuolella."
  else sano "Huom: Geminin tilariviä ei voitu lisätä: $(cat "$TMP/tilarivi")"; fi
}

polku() {
  case ":$ALKUPERAINEN_PATH:" in *":$HOME/.local/bin:"*) return 0 ;; esac
  local rc="$HOME/.bashrc" rivi='export PATH="$HOME/.local/bin:$PATH"'
  case "${SHELL:-}" in */zsh) rc="$HOME/.zshrc" ;; esac
  if ! grep -Fxq -- "$rivi" "$rc" 2>/dev/null; then
    sano "Kansio ~/.local/bin ei ole komentopolussa."
    if kysy "Lisätäänkö se tiedostoon $rc?"; then printf '\n%s\n' "$rivi" >> "$rc"; else sano "Lisää itse: $rivi"; return 0; fi
  fi
  sano "Avaa uusi terminaali, jotta komento tiimi löytyy."
}

poista() {
  siirra_luettelo
  [ -f "$LUETTELO" ] || virhe "asennusta ei löytynyt ($LUETTELO puuttuu)."
  kysy "Poistetaanko /tiimi-komento ja sen roolit?" || { sano "Ei poistettu. Poisto kysymättä: --poista --kylla"; return 0; }
  export PATH="$HOME/.local/bin:$PATH"
  if on claude; then
    claude plugin uninstall tiimi-agentit@tiimi --scope user >/dev/null 2>&1 </dev/null || true
    claude plugin marketplace remove tiimi >/dev/null 2>&1 </dev/null || true
  fi
  if [ -f "$TIIMI/tilarivi.mjs" ] && on node; then node "$TIIMI/tilarivi.mjs" --poista || true; fi
  rm -rf "$TIIMI/johtajat" "$TIIMI/uusin-versio"
  local kohde
  while IFS= read -r kohde; do
    [ -e "$kohde" ] || continue
    poista_asennettu "$kohde"; rmdir -p --ignore-fail-on-non-empty "$(dirname "$kohde")" 2>/dev/null || true
  done < <(cut -c67- "$LUETTELO")
  rm -f "$LUETTELO"; rmdir "$TIIMI" 2>/dev/null || true
  sano "Poistettu. Projektien ohjetiedostoihin (CLAUDE.md, AGENTS.md) ei koskettu."
  kerro_varmuuskopiot
}

siivoa() { # toinen signaali ei saa katkaista siivousta
  trap '' HUP INT TERM
  [ -z "$KESKEN" ] || rm -f "$KESKEN"
  [ -z "$TMP" ] || rm -rf "$TMP"
}

# --- Pääohjelma ---------------------------------------------------------------------------------

# Kaikki on funktioissa, ja main ajetaan viimeisellä rivillä: katkennut lataus ei tee mitään.
main() {
  local toiminto="asenna"
  while [ $# -gt 0 ]; do
    case "$1" in
      --kylla) KYLLA=1 ;;
      --poista) toiminto="poista" ;;
      --apua|-h|--help) apua; return 0 ;;
      *) virhe "tuntematon valinta: $1. Valinnat: --apua" ;;
    esac; shift
  done
  [ "$(uname -s)" = Linux ] || virhe "tämä asennin on Linuxille. Windowsissa käytä WSL:ää."
  ALKUPERAINEN_PATH="$PATH"
  trap siivoa EXIT; trap 'siivoa; exit 129' HUP; trap 'siivoa; exit 130' INT; trap 'siivoa; exit 143' TERM
  TMP="$(mktemp -d)"
  if [ "$toiminto" = poista ]; then poista; return 0; fi

  siirra_luettelo
  ohjelmat
  kohteet
  local lahde=""
  # Kloonatusta reposta ajettuna asennetaan sen tiedostot, muuten ladataan uusin versio.
  if [ -n "$SKRIPTI" ] && [ -f "$(dirname "$SKRIPTI")/bin/tiimi" ]; then
    lahde="$(CDPATH= cd "$(dirname "$SKRIPTI")" && pwd)"
  else
    sano "Ladataan uusin versio…"
    mkdir "$TMP/repo"
    curl -fsSL "$PAKETTI" -o "$TMP/repo.tar.gz" || virhe "lataus epäonnistui: $PAKETTI"
    tar -xzf "$TMP/repo.tar.gz" -C "$TMP/repo" --strip-components=1 || virhe "ladattu paketti on viallinen."
    lahde="$TMP/repo"
  fi
  [ -f "$lahde/claude/skills/tiimi/SKILL.md" ] && [ -f "$lahde/gemini/config/skills/tiimi/SKILL.md" ] || virhe "paketista puuttuu tiedostoja."
  exec 9<"$HOME"; flock -n 9 || { sano "Odotetaan, että toinen asennus valmistuu."; flock 9; }
  asenna_tiedostot "$lahde"
  exec 9<&-
  if [ "$CLAUDE" = 1 ] && on claude; then lisaosa; fi
  if [ "$GEMINI" = 1 ]; then tilarivi; fi
  polku
  sano ""
  local komennot="claude"; if [ "$GEMINI" = 1 ]; then if [ "$CLAUDE" = 1 ]; then komennot="claude tai agy"; else komennot="agy"; fi; fi
  sano "Valmis: tiimi $(cat "$TIIMI/VERSIO") on asennettu."
  sano "Avaa projektisi kansio, käynnistä $komennot ja kirjoita /tiimi."
  if [ "$CLAUDE" = 1 ]; then sano "Jos Claude Code on jo auki, kirjoita siihen ensin /reload-plugins."; fi
  if [ "$GEMINI" = 1 ]; then sano "Jos Gemini (agy) on jo auki, kirjoita siihen ensin /skills reload."; fi
}

main "$@"
