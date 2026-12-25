# Commandes NoSQL par fonctionnalité

Données de test chargées (`donnees_test.js` puis `donnees_test.cypher`). Ouvrir les consoles depuis le dossier du projet :

    docker compose exec mongo mongosh emsi_covoit
    docker compose exec neo4j cypher-shell -u neo4j -p covoit-local
    docker compose exec redis redis-cli

---

## 1. MongoDB — base principale (documents)

### Étudiants et profils
```js
db.utilisateurs.insertOne({ email: "demo@emsi-edu.ma", nom: "Demo", role: "etudiant", solde: 0, actif: true })
db.utilisateurs.findOne({ email: "demo@emsi-edu.ma" })
db.utilisateurs.updateOne({ email: "demo@emsi-edu.ma" }, { $set: { nom: "Demo EMSI", telephone: "0600000009" } })
db.utilisateurs.countDocuments({ role: "conducteur" })
db.utilisateurs.deleteOne({ email: "demo@emsi-edu.ma" })
```

### Recherche de trajets (géographique)
```js
db.trajets.createIndex({ "depart.geo": "2dsphere" })
db.trajets.find({ statut: "ouvert", places_libres: { $gt: 0 } })
db.trajets.find({ "depart.geo": { $geoWithin: { $centerSphere: [[-6.856, 34.001], 3 / 6378.1] } } })
db.trajets.find({ date_depart: { $gte: new Date() } }).sort({ date_depart: 1 }).limit(5)
db.trajets.find({}, { _id: 0, "depart.nom": 1, "arrivee.nom": 1, prix: 1 })
```

### Réservation sans surréservation (mise à jour atomique)
```js
const t = db.trajets.findOne({ statut: "ouvert", places_libres: { $gte: 1 } })
db.trajets.updateOne({ _id: t._id, places_libres: { $gte: 1 } }, { $inc: { places_libres: -1 } })
db.reservations.insertOne({ trajet_id: t._id, passager_id: ObjectId("660000000000000000000003"), places: 1, statut: "en_attente" })
db.reservations.updateOne({ trajet_id: t._id, statut: "en_attente" }, { $set: { statut: "acceptee" } })
db.reservations.find({ trajet_id: t._id })
```

### Portefeuille
```js
const omar = { _id: ObjectId("660000000000000000000003") }
db.utilisateurs.updateOne(omar, { $inc: { solde: 50 } })
db.utilisateurs.updateOne({ ...omar, solde: { $gte: 20 } }, { $inc: { solde: -20 } })
db.transactions.insertOne({ user_id: omar._id, montant: -20, libelle: "Demo", date: new Date() })
db.transactions.find({ user_id: omar._id }).sort({ date: -1 })
```

### Statistiques (agrégation)
```js
db.utilisateurs.aggregate([{ $group: { _id: "$role", nb: { $sum: 1 } } }])
db.trajets.aggregate([{ $group: { _id: "$arrivee.nom", nb: { $sum: 1 } } }, { $sort: { nb: -1 } }])
db.trajets.aggregate([{ $group: { _id: "$depart.ville", prix_moyen: { $avg: "$prix" } } }])
db.trajets.aggregate([{ $lookup: { from: "utilisateurs", localField: "conducteur_id", foreignField: "_id", as: "c" } }, { $project: { _id: 0, "depart.nom": 1, "c.nom": 1 } }])
```

---

## 2. Neo4j — relations entre étudiants (graphe)

### Créer les étudiants et leurs liens
```cypher
MERGE (a:Etudiant {id:'demo1'}) SET a.nom = 'Demo A';
MERGE (b:Etudiant {id:'demo2'}) SET b.nom = 'Demo B';
MATCH (a:Etudiant {id:'demo1'}), (b:Etudiant {id:'demo2'}) MERGE (a)-[r:A_VOYAGE_AVEC]->(b) ON CREATE SET r.nb = 1 ON MATCH SET r.nb = r.nb + 1;
MATCH (a:Etudiant {id:'demo1'}), (b:Etudiant {id:'demo2'}) MERGE (a)-[r:A_NOTE]->(b) SET r.note = 5;
MATCH (e:Etudiant) RETURN e.nom;
```

### Suggestions et confiance
```cypher
MATCH (:Etudiant {nom:'Nada Test'})-[:A_VOYAGE_AVEC]-(x) RETURN x.nom;
MATCH (:Etudiant {nom:'Nada Test'})-[:A_VOYAGE_AVEC*1..2]-(e) RETURN DISTINCT e.nom;
MATCH (m:Etudiant {nom:'Nada Test'})-[:A_VOYAGE_AVEC]-(ami)-[:A_VOYAGE_AVEC]-(s) WHERE s <> m AND NOT (m)-[:A_VOYAGE_AVEC]-(s) RETURN s.nom, count(DISTINCT ami) AS communs;
MATCH p = shortestPath((:Etudiant {nom:'Nada Test'})-[:A_VOYAGE_AVEC*]-(:Etudiant {nom:'Yassine Test'})) RETURN [n IN nodes(p) | n.nom] AS chemin;
```

### Statistiques
```cypher
MATCH (p)-[r:A_VOYAGE_AVEC]->(c) RETURN p.nom, c.nom, r.nb ORDER BY r.nb DESC LIMIT 5;
MATCH ()-[r:A_NOTE]->(c) RETURN c.nom, avg(r.note) AS moyenne, count(r) AS avis;
MATCH (e:Etudiant)-[:A_VOYAGE_AVEC]-() RETURN e.nom, count(*) AS liens ORDER BY liens DESC;
MATCH (e:Etudiant) WHERE e.id STARTS WITH 'demo' DETACH DELETE e;
```

---

## 3. Redis — données temporaires (clé-valeur)

### Position des conducteurs
```
GEOADD conducteurs -6.8465 34.0040 demo1
GEORADIUS conducteurs -6.84 34.00 5 km
SETEX enligne:demo1 90 "34.0040,-6.8465"
GET enligne:demo1
TTL enligne:demo1
```

### Mot de passe oublié et limite de tentatives
```
SETEX code:demo@emsi-edu.ma 900 1234
GET code:demo@emsi-edu.ma
INCR essais:demo@emsi-edu.ma
EXPIRE essais:demo@emsi-edu.ma 900
DEL code:demo@emsi-edu.ma essais:demo@emsi-edu.ma
```

### Adresses récentes
```
LPUSH recents:demo1 "EMSI Agdal 1"
LPUSH recents:demo1 "EMSI Souissi"
LTRIM recents:demo1 0 7
LRANGE recents:demo1 0 -1
DEL recents:demo1 enligne:demo1
ZREM conducteurs demo1
```
