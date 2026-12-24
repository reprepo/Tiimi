# Tiimi

`/tiimi` käynnistää Claude Codessa kokonaisen agenttitiimin yhdellä komennolla. Jokainen rooli on oma Claude-istuntonsa,
joka työskentelee omassa git-työpuussaan. Istunto, jossa annoit komennon, on tiimin johtaja: se kysyy aloituskysymykset,
yhdistää työt, julkaisee ne sääntöjesi mukaan ja kokoaa raportit.

Komennot, kysymykset ja raportit ovat suomeksi.

## Lataus

Aja tämä Linuxin terminaalissa (myös Windowsin WSL:ssä):

```bash
curl -fsSL https://raw.githubusercontent.com/reprepo/Tiimi/main/installer.sh | bash
```

Komento lataa uusimman version ja asentaa sen. Jos jokin tarvittava ohjelma puuttuu, asennin näyttää asennuskomennon ja
kysyy luvan. Haluatko lukea asentimen ensin?

```bash
curl -fsSL https://raw.githubusercontent.com/reprepo/Tiimi/main/installer.sh -o installer.sh
less installer.sh
bash installer.sh
```

### Mitä tarvitaan

- Linux tai WSL
- [Claude Code](https://code.claude.com/docs) ja siihen kirjautuminen (agenttilista vaatii version 2.1.287 tai uudemman)
- git, tmux, curl ja Node.js 18 tai uudempi
- muistia noin 700 Mt jokaista yhtä aikaa käynnissä olevaa istuntoa kohti

### Mitä asennin tekee

- kopioi komennon tiedostoon `~/.local/bin/tiimi` ja roolit, säännöt ja agenttilistan kansioon `~/.claude`
- lisää agenttilistan Claude Coden lisäosaksi (`tiimi-agentit`)
- tallentaa muokkaamasi tiedostot kansioon `~/.claude/tiimi/varmuuskopiot`, ennen kuin korvaa ne

## Käyttö

Avaa projektisi kansio (sen pitää olla git-repo), käynnistä `claude` ja kirjoita:

| Komento | Mitä se tekee |
| --- | --- |
| `/tiimi` | kysyy kokoonpanon ja aiheet ja käynnistää tiimin |
| `/tiimi jatka` | palauttaa istunnot, jos kone tai istunto kaatui |
| `/tiimi raportti` | kokoaa yhden raportin koko tiimin työstä |
| `/tiimi päätökset` | kysyy sinulta valinnat, jotka agentit jättivät odottamaan |
| `/tiimi siivoa` | poistaa valmiit työpuut luvallasi |
| `/tiimi lopeta` | sulkee tiimin; keskeneräinen työ jää talteen |
| `/agentit` | avaa ja tiivistää agenttilistan |
| `/tiimi-tila` | näyttää työpuut, haarat ja istunnot |

Ensimmäisellä kerralla `/tiimi-alusta` tutkii projektin ja kirjaa sen `CLAUDE.md`-tiedostoon testikomennot, pushsäännön ja
koneen rajat. `/tiimi` ajaa sen itse, jos osio puuttuu.

Yhden roolin voi käynnistää myös yksin kirjoittamalla sen komennon.

| Rooli | Tehtävä |
| --- | --- |
| `/lisays` | rakentaa uusia ominaisuuksia |
| `/bugijahti` | etsii, toistaa ja korjaa bugeja metsästäjäagenttien avulla |
| `/katselmus` | lukee jokaisen uuden muutoksen ja korjaa löydetyt virheet |
| `/testaaja` | kokeilee muutokset oikeassa sovelluksessa |
| `/designer` | parantaa käyttöliittymää |
| `/siistija` | yksinkertaistaa koodia |
| `/dokumentoija` | pitää dokumentit ajan tasalla |
| `/suorituskykyvahti` | mittaa nopeuden jokaisen pushin jälkeen |
| `/muistivahti` | estää muistin loppumisen |

## Agenttilista

Johtajan istunnossa syöttörivin yläpuolella on rivi, josta näet tiimin tilan. Avattuna se näyttää kaikki istunnot ja niiden
aliagentit:

```
Tiimi lisays-2 odottaa sinua · 2 töissä · 1 odottaa · 1 aliagentti  [ Piilota ]
! lisays-2           odottaa sinua: lupapyyntö  2 min   muokkasi tiedostoa kauppa.ts
● katselmus          töissä         nyt     Vertaa kahta korjausta
● bugijahti          töissä         1 min   käynnisti aliagentin: Verkkopelin metsästys
  └ ● Verkkopelin metsästys  töissä nyt · ajaa testiä
○ dokumentoija       odottaa        8 min   Dokumentit ovat ajan tasalla
```

| Näppäin | Mitä tapahtuu |
| --- | --- |
| `ctrl+x tab` | siirtyy listaan, jossa nuolet valitsevat agentin ja Enter avaa sen |
| `r` / `t` | agentin raportit / työvaiheet |
| `v` / `u` | vanhempi / uudempi raportti |
| `a` | avaa agentin oman istunnon, jossa voit lukea ja kirjoittaa |
| `Ctrl-b d` | palaa agentin istunnosta johtajan luo |
| `Esc` | sulkee lukunäkymän |

Saat ilmoituksen, kun agentti odottaa sinua, istunto kaatuu, uusi raportti valmistuu tai sinulle tulee päätettävää. Lista
vain lukee istuntojen lokeja omalta koneeltasi: se ei häiritse agentteja, kuluta tokeneita eikä lähetä mitään verkkoon.

Jos syöttörivillä on tekstiä, lukunäkymä avautuu ilman näppäimistöä: siirry siihen näppäimillä `ctrl+x tab`.

## Hyvä tietää

- Jokainen istunto kuluttaa Claude-tilauksesi käyttörajaa. Iso tiimi kuluttaa sen nopeasti: aloita kahdella tai kolmella roolilla.
- Istunnot käynnistyvät Claude Coden `auto`-lupatilassa, eli ne ajavat komentoja kysymättä joka kerta. Käytä tiimiä
  projekteissa, joissa se sopii sinulle.
- Agentit pushaavat vain projektin `CLAUDE.md`-tiedostoon kirjatun pushsäännön mukaan.

## Päivitys ja poisto

```bash
tiimi paivita            # hakee ja asentaa uusimman version
tiimi paivita --poista   # poistaa komennon ja roolit
```

## Kehitys

```bash
node --test testit/                                      # agenttien tilan lukeminen
bash testit/installer.test.sh                            # asennin tyhjissä kotihakemistoissa
claude plugin test claude/tiimi/lisaosat/tiimi-agentit   # agenttilista
```

Kansio `claude/` vastaa kansiota `~/.claude`. Kloonatusta reposta ajettu `./installer.sh` asentaa kloonin omat tiedostot.
