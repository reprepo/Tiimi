---
name: tiimi-tila
description: "Näyttää agenttitiimin tilanteen projektissa: avoimet työpuut ja haarat, mikä on mergeämättä, päällekkäiset tiedostot, käynnissä olevat istunnot ja katselmuksen kohta. Vain lukee, ei muuta mitään. Käytä, kun käyttäjä kirjoittaa /tiimi-tila tai kysyy tiimin tai istuntojen tilannetta."
---

# Tiimin tila

Kerää tilanne ja näytä se tiiviisti. Tämä komento vain lukee: älä muokkaa, mergeä, poista tai pushaa mitään.
Ainoa sallittu muutos on `git fetch origin`. Älä aja `tiimi`-komennon muuttavia alikomentoja.

Jos `git remote` ei tulosta mitään, projektilla ei ole etärepoa: jätä `git fetch origin` pois ja käytä haaran
`origin/<päähaara>` tilalla haaraa `<päähaara>`.

## Kerää

1. `git fetch origin`, päähaaran nimi projektin `AGENTS.md`:n osiosta "Tiimityö" (muuten `origin/HEAD`).
2. `git worktree list`. Jokaisesta työpuusta:
   - haara (tai irrallinen), commitit päähaaran edellä ja jäljessä (`git rev-list --left-right --count`)
   - viimeisen commitin aika ja otsikko
   - onko commitoimattomia muutoksia (`git -C <polku> status --porcelain`)
   - muutetut tiedostot päähaaraan nähden (`git diff --name-only origin/<päähaara>...<haara>`)
3. Päällekkäisyydet: tiedostot, joita kaksi tai useampi mergeämätön haara muokkaa.
4. Haarat, jotka on jo mergetty päähaaraan mutta joiden työpuu on yhä olemassa.
5. Istunnot: `tiimi agentit`. Yhdistä istunnot työpuihin nimen perusteella, jos se onnistuu.
6. `tiimi tila`: tmux-ikkunat, tallennettu kokoonpano, merge-vuoron haltija, päätösjonon pituus ja muisti.
   `tiimi paatos lista` näyttää jonon kysymykset.
7. Seuraajaroolien kohdat: `git for-each-ref refs/tiimi/` ja jokaisesta, montako commitia päähaarassa on
   sen jälkeen (katselmoitu, testattu, siistitty, dokumentoitu, mitattu, suunniteltu).
8. Projektin avointen asioiden lista: otsikot ja montako kohtaa on auki.
9. Vapaa muisti (`free -m`), jos projektilla on muistiraja.

## Näytä

- Yksi taulukko työpuista: nimi, haara, edellä/jäljessä, viimeisin commit, likainen, omistaja.
- Sen alle vain se, mikä vaatii huomiota: päällekkäiset tiedostot, mergetyt mutta siivoamatta jääneet
  työpuut (`tiimi siivoa` listaa ne), yli vuorokauden koskemattomat haarat, roolien käsittelemättömät
  commitit, yli tunnin pidetty merge-vuoro, kaatuneet istunnot (kokoonpanossa mutta ei ikkunaa),
  päätösjonon kysymykset ja vähissä oleva muisti.
- Jos kaikki on kunnossa, sano se yhdellä rivillä.

Älä ehdota siivousta toisen istunnon työpuille. Kerro, kenen ne ovat, ja jätä päätös käyttäjälle.
