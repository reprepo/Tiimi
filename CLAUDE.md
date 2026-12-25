# Tiimi

`/tiimi` käynnistää Claude Codessa tai Geminissä (Antigravity CLI) agenttitiimin, jonka jokainen rooli on oma istuntonsa
tmuxissa ja omassa git-työpuussaan. Käyttöohje: `README.md`. Koodi, kommentit, ohjeet ja commit-viestit ovat suomeksi.

| Polku | Sisältö |
| --- | --- |
| `bin/tiimi` | komento (bash): käynnistys, merge-vuoro, päätösjono, viestit, raskaiden ajojen jono |
| `yhteinen/` | lokien lukijat, tilarivi ja `tiimi katso` (Node, ei riippuvuuksia); asentuu kansioon `~/.local/share/tiimi` |
| `claude/` | roolit, säännöt ja agenttilistan lisäosa; vastaa kansiota `~/.claude` |
| `gemini/` | tuotetaan kansiosta `claude/`, ei muokata käsin; vastaa kansiota `~/.gemini` |
| `installer.sh` | asennin, päivitys ja poisto |

## Tiimityö

Tässä projektissa työskentelee usein monta Claude Code -istuntoa rinnakkain (`/tiimi`): lisäykset,
bugijahti, katselmus, testaaja, siistijä, dokumentoija, suorituskykyvahti ja designer. Yleiset säännöt:
`~/.claude/tiimi/SAANNOT.md`. Tämä osio täsmentää ne tälle projektille.

### Haarat ja työpuut

- Päähaara: `main`. Pääkopio (`git worktree list`, ensimmäinen rivi) pysyy puhtaana, siinä ei tehdä muutoksia.
- Työpuu: `git worktree add ../tiimi-<nimi> -b feat/<nimi> origin/main`
- Riippuvuuksia ei ole, joten työpuuhun ei tarvitse linkittää eikä asentaa mitään.

### Testit

- Yksi tiedosto: `node --test testit/agentit.test.mjs`
- Komento `bin/tiimi`: aiheittain omissa tiedostoissaan (`komento`, `ajojono`, `sisakkaiset-ajot`, `kaynnistys`, `jatka`, `ruudut`,
  `lopeta`, `katso`, `lukot`), esimerkiksi `node --test testit/jatka.test.mjs`. `komento` sisältää vuoron, päätösjonon, selaimen ja
  siivouksen, `paivitys` käynnistää tiimin aiemmilla julkaisuilla ja jatkaa sitä uudella, ja `etarepo` ajaa sääntöjen komennot
  repossa, jolla ei ole etärepoa. `palvelin` testaa tiimin oman tmux-palvelimen, `rinnakkaiset-ajot` ajot saman ajon sisällä,
  `versio` komennon `tiimi --versio` ja tiedon uudemmasta versiosta, `repo` repon luomisen ja salaisuuden siirron ja `purku`
  tiimin luoman repon purkamisen. Kansion `yhteinen/` testejä ovat lisäksi `esitys` (näkymien tekstit) ja `gemini`
  (Gemini-tiimin tila ja tilarivi). Testit käyttävät väliaikaista kotihakemistoa, omaa tmux-palvelinta ja claude-jäljitelmää,
  joten ne voi ajaa tiimin ollessa käynnissä. Yhteiset apurit: `testit/ymparisto.mjs`.
- Koko sarja (noin puoli minuuttia): `node --test testit/ && bash testit/installer.test.sh && claude plugin test claude/tiimi/lisaosat/tiimi-agentit`
- Tyyppitarkistusta ei ole. Bash-tiedostoille `bash -n <tiedosto>`.
- Kansion `claude/` muutoksen jälkeen aina `node tyokalut/gemini-roolit.mjs`, ja molemmat kansiot samaan committiin.
  Testi epäonnistuu, jos `gemini/` on jäljessä.
- Tiedoston `yhteinen/esitys.mjs` muutoksen jälkeen aina `node tyokalut/lisaosan-esitys.mjs`: agenttilistan lisäosa käyttää kopiota.
- GitHub Actions ajaa testit jokaisesta pushista mainiin ja jokaisesta pull requestista Node.js:n versioilla 18 ja 24.
- Suorituskyvyn mittaus: ei mittaria.

### Sovellus

- Komentorivityökalu. Kehitysversiota kokeillaan aina erillisessä väliaikaisessa repossa ja omalla tmux-palvelimella:

  ```bash
  TYOPUU="$PWD"; KOE="$(mktemp -d)"; git init -q -b main "$KOE/koe"; cd "$KOE/koe"; git commit -q --allow-empty -m alku
  env -u TMUX TMUX_TMPDIR="$KOE" TIIMI_OSAT="$TYOPUU/yhteinen" "$TYOPUU/bin/tiimi" tila
  tmux -S "$KOE/tmux-$(id -u)/tiimi" kill-server; cd "$TYOPUU"; rm -rf "$KOE"   # lopuksi, tässä järjestyksessä
  ```

  `--kuiva` näyttää käynnistyksen käynnistämättä. Oikeat istunnot kuluttavat käyttörajaa: käytä niiden tilalla jäljitelmää
  (`TIIMI_CLAUDE=<skripti>`, `TIIMI_AGY=<skripti>`), jos kokeilu ei vaadi oikeaa mallia.
- Asenninta kokeillaan vain tyhjässä kotihakemistossa niin kuin `testit/installer.test.sh` tekee.
- Kuvakaappaukset: terminaalinäkymät tekstinä komennolla `tmux capture-pane -p`, väliaikaiseen kansioon, ei repoon.
- Käyttöliittymän vaatimukset: näkymien pitää toimia 80 merkin levyisessä terminaalissa.

### Kuorma

- Rinnakkaisia toteuttavia tai metsästäviä aliagentteja enintään 2.
- Vapaata muistia pidetään vähintään 2000 Mt (`tiimi muisti 2000`). Jos se alittuu, vähennä agentteja.

### Push

- Vain johtaja (`/tiimi`) yhdistää työt ja pushaa ne kerralla, kun koko testisarja on vihreä. Lupaa ei kysytä erikseen.
  Muut roolit eivät pushaa, vaan luovuttavat valmiin haaran johtajalle. Jos johtajaa ei ole, työ jää omaan haaraan ja siitä
  kerrotaan käyttäjälle.
- Push päähaaraan on julkaisu: asennuskomento ja `tiimi paivita` hakevat aina uusimman mainin. Repo on julkinen.
- Johtaja nostaa tiedoston `yhteinen/VERSIO` numeroa, kun käyttäjälle muuttuu jotain.

### Avoimet asiat

- Lista: `AVOIMET.md` pääkopion juuressa. Se on paikallinen: sitä ei commitoida eikä pushata, eikä se näy työpuissa.
  Polku mistä tahansa työpuusta: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/AVOIMET.md"`.
  Tämä on ainoa tiedosto, jota pääkopiossa saa muokata.

### Tarkoitukselliset valinnat

Näitä ei raportoida bugeina eikä muuteta ilman käyttäjän pyyntöä:

- Komennot, valinnat, tunnisteet ja tulosteet ovat suomeksi.
- Ei npm-riippuvuuksia eikä käännösvaihetta: `yhteinen/` toimii pelkällä Node.js 18:lla.
- Yhdessä repossa on kerrallaan yksi tiimi, ja kaikki sen istunnot käyttävät samaa ohjelmaa.
- Claude-istunnot käynnistyvät `auto`-lupatilassa.

### Sudenkuopat

- Tämä tiimi pyörii koneelle asennetulla versiolla. Älä aja kehityksen aikana komentoja `./installer.sh` tai `tiimi paivita`
  omaan kotihakemistoon äläkä muokkaa kansioita `~/.claude`, `~/.gemini` tai `~/.local/share/tiimi`: se vaihtaa työkalun
  käynnissä olevien istuntojen alta. Repon muutos ei vaikuta tiimiin ennen asennusta.
- `tiimi lopeta`, `tiimi vuoro pakota-vapautus`, `tiimi paatos tyhjenna` ja `tmux kill-server` osuvat tähän tiimiin, jos ne
  ajetaan tämän repon työpuussa tai oletuspalvelimella. Kokeile niitä vain erillisessä repossa (yllä).
- Pelkkää `tmux kill-server` ei ajeta koskaan, ei myöskään skriptin EXIT-ansassa. Jos `TMUX_TMPDIR` osoittaa poistettuun
  kansioon, tmux siirtyy hiljaa oletuspalvelimelle ja komento kaataa koko tiimin (näin kävi 25.12.2026). Kokeilupalvelin suljetaan
  valinnalla `-S` ja ennen kansion poistamista.
- tmuxin asetusta `destroy-unattached` ei saa käyttää: tmux 3.6 kaatuu siihen satunnaisesti ja vie mukanaan koko tiimin.
- Tiimi on omalla tmux-palvelimellaan (`tmux -L tiimi`), ja agentin omat tmux-komennot menevät kolmannelle palvelimelle. Kiellot
  ovat silti voimassa: ennen versiota 1.4.0 käynnistetty tiimi on oletuspalvelimella, ja käyttäjän omat istunnot ovat siellä aina.
- `bin/tiimi` ja `installer.sh` ajetaan `set -euo pipefail` -tilassa: epäonnistuva `grep` putkessa lopettaa skriptin.
