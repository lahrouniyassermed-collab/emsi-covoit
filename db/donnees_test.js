// Donnees de test MongoDB :  mongosh "<MONGO_URI>/emsi_covoit" db/donnees_test.js
// Mot de passe de tous les comptes de test : test1234
const mdp = "a1b2c3d4$" + require("crypto").pbkdf2Sync("test1234", "a1b2c3d4", 200000, 32, "sha256").toString("hex");
const pt = (lon, lat) => ({ type: "Point", coordinates: [lon, lat] });
const dans = h => new Date(Date.now() + h * 3600e3);
const ids = [1, 2, 3, 4].map(i => ObjectId("66000000000000000000000" + i));

db.utilisateurs.deleteMany({ _id: { $in: ids } });
db.trajets.deleteMany({ conducteur_id: { $in: ids } });
db.reservations.deleteMany({ conducteur_id: { $in: ids } });
db.utilisateurs.createIndex({ email: 1 }, { unique: true });
db.trajets.createIndex({ "depart.geo": "2dsphere" });

const etudiant = (i, email, nom, genre, extra) => ({
  _id: ids[i], email, mdp, nom, genre, role: "etudiant", actif: true, solde: 100, profil_complet: true,
  telephone: "060000000" + i, surnom: "", naissance: "2003-01-01", photo: "", cree_le: new Date(), ...extra });
const voiture = (marque, modele, imm) => ({ role: "conducteur",
  vehicule: { marque, modele, couleur: "Blanc", immatriculation: imm, places: 3, permis: "TEST-" + imm } });

db.utilisateurs.insertMany([
  etudiant(0, "yassine.test@emsi-edu.ma", "Yassine Test", "homme", voiture("Dacia", "Logan", "1234-A-1")),
  etudiant(1, "salma.test@emsi-edu.ma", "Salma Test", "femme", voiture("Renault", "Clio", "5678-B-1")),
  etudiant(2, "omar.test@emsi-edu.ma", "Omar Test", "homme"),
  etudiant(3, "nada.test@emsi-edu.ma", "Nada Test", "femme"),
]);

const trajet = (c, depart, arrivee, h, prix) => ({ conducteur_id: ids[c], depart, arrivee, date_depart: dans(h),
  places: 3, places_libres: 3, prix, femmes_seulement: false, note: "", statut: "ouvert", cree_le: new Date() });
const lieu = (nom, lon, lat, ville = "Rabat") => ({ nom, ville, geo: pt(lon, lat) });

db.trajets.insertMany([
  trajet(0, lieu("Gare Rabat Agdal", -6.8560, 34.0010), lieu("EMSI Souissi", -6.8375, 33.9677), 24, 12),
  trajet(0, lieu("Bab Lamrissa, Salé", -6.8160, 34.0330, "Salé"), lieu("EMSI Agdal 1", -6.8465, 34.0040), 30, 10),
  trajet(1, lieu("Témara centre", -6.9120, 33.9270, "Témara"), lieu("EMSI Centre 1", -6.8290, 34.0090), 48, 20),
]);
print("Donnees de test inserees : 4 etudiants, 3 trajets");
