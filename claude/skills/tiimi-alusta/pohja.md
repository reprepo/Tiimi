## Tiimityö

Tässä projektissa työskentelee usein monta Claude Code -istuntoa rinnakkain (`/tiimi`): lisäykset,
bugijahti, katselmus, testaaja, siistijä, dokumentoija, suorituskykyvahti ja designer. Yleiset säännöt:
`~/.claude/tiimi/SAANNOT.md`. Tämä osio täsmentää ne tälle projektille.

### Haarat ja työpuut

- Päähaara: `<päähaara>`. Pääkopio (`<polku>`) pysyy puhtaana, siinä ei tehdä muutoksia.
- Työpuu: `git worktree add ../<repo>-<nimi> -b feat/<nimi> origin/<päähaara>`
- Riippuvuudet työpuuhun: `<komento, esim. ln -s ../<repo>/node_modules node_modules>`

### Testit

- Yksi tiedosto: `<komento>`
- Koko sarja: `<komento tai "ei testejä">` (vain merge-vuorolla: `tiimi vuoro ota "<istunnon nimi>" --odota 9`)
- Tyyppitarkistus: `<komento>`
- Suorituskyvyn mittaus: `<komento tai "ei mittaria">`

### Sovellus

- Käynnistys: `<komento ja osoite>`
- Kuvakaappaukset: `<miten otetaan ja mihin kansioon tallennetaan>`
- Käyttöliittymän vaatimukset: `<esim. pienin tuettu ikkunakoko>`

### Kuorma

- Rinnakkaisia toteuttavia tai metsästäviä aliagentteja enintään `<n>`.
- Vapaata muistia pidetään vähintään `<Mt>` Mt (`free -m`). Jos se alittuu, vähennä agentteja.

### Push

- Johtaja (istunto, jossa ajettiin `/tiimi`) yhdistää muiden valmiit haarat ja pushaa ne yhdellä pushilla, kun yhdistetyn version koko
  testisarja on vihreä. Lupaa ei kysytä erikseen. Muut roolit luovuttavat haaransa johtajalle eivätkä pushaa. Ilman johtajaa rooli
  kysyy luvan ennen pushia. `<tai käyttäjän valitsema muu sääntö>`
- `<mitä push laukaisee, esim. julkaisun>`

### Avoimet asiat

- Lista: `<tiedosto tai "ei listaa">`

### Tarkoitukselliset valinnat

Näitä ei raportoida bugeina eikä muuteta ilman käyttäjän pyyntöä:

- `<valinta ja missä se on koodissa>`

### Sudenkuopat

- `<projektin tunnetut ansat, jotka jokaisen agentin pitää tietää>`
