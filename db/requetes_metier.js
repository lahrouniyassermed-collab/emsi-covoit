// Requetes metier MongoDB :  mongosh "<MONGO_URI>/emsi_covoit" db/requetes_metier.js
const titre = t => print("\n=== " + t + " ===");

titre("B1. Trajets ouverts, les plus proches dans le temps");
printjson(db.trajets.find({ statut: "ouvert", date_depart: { $gte: new Date() } },
  { _id: 0, "depart.nom": 1, "arrivee.nom": 1, date_depart: 1, prix: 1 }).sort({ date_depart: 1 }).limit(5).toArray());

titre("B2. Departs a moins de 3 km de EMSI Agdal 1 (index 2dsphere)");
printjson(db.trajets.find({ "depart.geo": { $geoWithin: { $centerSphere: [[-6.8465, 34.0040], 3 / 6378.1] } } },
  { _id: 0, "depart.nom": 1, "arrivee.nom": 1 }).toArray());

titre("B3. Nombre d'etudiants par role");
printjson(db.utilisateurs.aggregate([{ $group: { _id: "$role", nb: { $sum: 1 } } }]).toArray());

titre("B4. Destinations les plus demandees");
printjson(db.trajets.aggregate([{ $group: { _id: "$arrivee.nom", nb: { $sum: 1 } } },
  { $sort: { nb: -1 } }, { $limit: 5 }]).toArray());

titre("B5. Gains des conducteurs (reservations terminees)");
printjson(db.reservations.aggregate([{ $match: { statut: "terminee" } },
  { $group: { _id: "$conducteur_id", total: { $sum: "$montant" }, passagers: { $sum: "$places" } } },
  { $lookup: { from: "utilisateurs", localField: "_id", foreignField: "_id", as: "c" } },
  { $project: { _id: 0, conducteur: { $first: "$c.nom" }, total: 1, passagers: 1 } },
  { $sort: { total: -1 } }]).toArray());

titre("B6. Demandes conducteur en attente");
printjson(db.utilisateurs.find({ "demande.statut": "en_attente" }, { _id: 0, nom: 1, email: 1 }).toArray());

titre("B7. Trajets avec des places libres (prix moyen par ville de depart)");
printjson(db.trajets.aggregate([{ $match: { places_libres: { $gt: 0 } } },
  { $group: { _id: "$depart.ville", prix_moyen: { $avg: "$prix" }, trajets: { $sum: 1 } } }]).toArray());

titre("B8. Annonces de passagers encore ouvertes");
printjson(db.annonces.find({ statut: "ouverte" }, { _id: 0, "depart.nom": 1, "arrivee.nom": 1, prix: 1 }).toArray());
