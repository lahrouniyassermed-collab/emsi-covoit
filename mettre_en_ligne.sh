#!/usr/bin/env bash
# Envoie les variables de .env.cloud a Vercel puis redeploie.
set -e
cd "$(dirname "$0")"
while IFS='=' read -r nom valeur; do
  valeur=${valeur%$'\r'}
  [[ -z "$nom" || "$nom" == \#* || -z "$valeur" ]] && continue
  npx -y vercel@latest env add "$nom" --environment production --force --value "$valeur" --yes </dev/null >/dev/null 2>&1 || { echo "echec $nom"; exit 1; }
  echo "variable $nom envoyee"
done < .env.cloud
npx -y vercel@latest --prod --yes
