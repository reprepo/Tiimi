#!/usr/bin/env bash
# vahti.sh <nykyinen taso> [varoitusraja Mt] [hälytysraja Mt]
# Odottaa, kunnes muistin taso vaihtuu, tulostaa uuden tason ja päättyy. Tasot: OK, VARO, HALYTYS.
# Hälytyksen aikana päättyy viimeistään 2 minuutin ja muuten 30 minuutin päästä, vaikka taso ei vaihtuisi.
set -u
nyt="${1:-OK}"; varo="${2:-2500}"; halytys="${3:-1000}"
alku=$(date +%s); hyvia=0
katto=1800; [ "$nyt" = HALYTYS ] && katto=120
while :; do
  vapaa=$(awk '/^MemAvailable:/ {print int($2/1024)}' /proc/meminfo)
  if [ "$vapaa" -lt "$halytys" ]; then taso=HALYTYS
  elif [ "$vapaa" -lt "$varo" ]; then taso=VARO
  else taso=OK; fi
  # Paraneminen hyväksytään vasta, kun se on kestänyt minuutin (12 mittausta). Huononeminen heti.
  case "$nyt>$taso" in
    "OK>VARO"|"OK>HALYTYS"|"VARO>HALYTYS") break ;;
    "$taso>$taso") hyvia=0 ;;
    *) hyvia=$((hyvia + 1)); [ "$hyvia" -ge 12 ] && break ;;
  esac
  if [ $(( $(date +%s) - alku )) -ge "$katto" ]; then taso="$nyt"; break; fi
  sleep 5
done
echo "TASO $taso (oli $nyt): vapaana $vapaa Mt, swapia vapaana $(awk '/^SwapFree:/ {print int($2/1024)}' /proc/meminfo) Mt, $(date +%H:%M:%S)"
ps -eo pid,ppid,rss,etimes,args --sort=-rss | awk 'NR>1 && NR<=11 {printf "%s (vanhempi %s) %d Mt %d s ", $1, $2, $3/1024, $4; $1=$2=$3=$4=""; print substr($0,1,110)}'
