# EMSI Covoit — covoiturage entre étudiants de l'EMSI Rabat

FastAPI + interface web sans étape de build (`public/`) · MongoDB (principale) · Neo4j (réseau de confiance) · Redis (temps réel).

## Lancer sur un autre PC
Installer [Git](https://git-scm.com/downloads) et [Docker Desktop](https://www.docker.com/products/docker-desktop/) (le démarrer), puis :

    git clone <adresse-du-depot>
    cd emsi-covoit
    docker compose up -d --build
    docker compose exec mongo mongosh emsi_covoit /scripts/donnees_test.js
    docker compose exec neo4j cypher-shell -u neo4j -p covoit-local -f /scripts/donnees_test.cypher

Ouvrir http://localhost:8010

- Admin : `admin@emsi-edu.ma` / `admin-local-123`
- Conducteur : `yassine.test@emsi-edu.ma` / `test1234`
- Passager : `omar.test@emsi-edu.ma` / `test1234`

Arrêter : `docker compose down` (ajouter `-v` pour effacer les données).

## Déployer sur Vercel
1. Créer les bases gratuites : MongoDB Atlas (accès réseau 0.0.0.0/0), Upstash Redis, Neo4j Aura.
2. `npx vercel` puis ajouter les variables de `.env.example` (`vercel env add NOM production`).
3. `npx vercel --prod`. Le compte admin, les index et les campus sont créés au premier appel.

## Rôles
- **Admin** : demandes conducteur, étudiants, trajets, recharges, signalements, codes mot de passe, campus, annonces.
- **Passager** : publie une annonce (un conducteur le choisit), recherche (carte, campus, adresses), réservation, messagerie, portefeuille, avis.
- **Conducteur** : tout ce que fait un passager, plus publier, accepter, démarrer et terminer un trajet.

## Limites connues
- Pas d'envoi d'email ni de SMS : le code « mot de passe oublié » est remis par l'administration.
- Pas de paiement bancaire : la recharge est validée par l'administration après paiement sur place.
- La position du conducteur n'est envoyée que lorsque l'application est ouverte.
- Cartes et adresses : services publics OpenStreetMap / OSRM (usage modéré).
- Positions de certains campus approximatives : modifiables dans Administration › Campus.

## Scripts NoSQL
`db/donnees_test.js`, `db/requetes_metier.js`, `db/donnees_test.cypher`, `db/requetes_metier.cypher`, `db/requetes_redis.txt`
