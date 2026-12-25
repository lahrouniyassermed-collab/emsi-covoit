"""Parcours complet contre un serveur lance :  python tests/test_parcours.py http://localhost:8010"""
import json, sys, time, urllib.error, urllib.request
from datetime import datetime, timedelta, timezone

BASE = sys.argv[1] + "/api"
S = str(int(time.time()))


def api(chemin, corps=None, token=None, methode=None, attendu=200):
    req = urllib.request.Request(BASE + chemin, data=json.dumps(corps).encode() if corps is not None else None,
                                 method=methode or ("POST" if corps is not None else "GET"),
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            code, data = r.status, json.load(r)
    except urllib.error.HTTPError as e:
        code, data = e.code, json.load(e)
    assert code == attendu, f"{chemin} -> {code} (attendu {attendu}) : {data}"
    return data


def creer(nom, genre, tel):
    t = api("/inscription", {"email": f"{nom}{S}@emsi-edu.ma", "mdp": "secret123"})["token"]
    api("/moi", {"nom": f"{nom} {S}", "telephone": tel, "genre": genre}, t, "PUT")
    return t


adm = api("/connexion", {"email": "admin@emsi-edu.ma", "mdp": sys.argv[2]})["token"]
api("/inscription", {"email": "x@gmail.com", "mdp": "secret123"}, attendu=400)
cond, pas, autre = creer("cond", "homme", "0611111111"), creer("pas", "femme", "0622222222"), creer("tiers", "homme", "0633333333")
api("/admin/stats", token=pas, attendu=403)
api("/moi", token="faux", attendu=401)
assert len(api("/campus", token=pas)) >= 7

dep = {"nom": "Gare Agdal", "ville": "Rabat", "lat": 34.001, "lon": -6.856}
arr = {"nom": "EMSI Souissi", "ville": "Rabat", "lat": 33.9677, "lon": -6.8375}
trajet = {"depart": dep, "arrivee": arr, "places": 2, "prix": 15,
          "date_depart": (datetime.now(timezone.utc) + timedelta(hours=5)).isoformat()}
api("/trajets", trajet, cond, attendu=403)

api("/moi/conducteur", {"marque": "Dacia", "modele": "Logan", "couleur": "Gris", "immatriculation": "1-A-1",
                        "places": 3, "permis": "P1234"}, cond)
demande = [d for d in api("/admin/demandes", token=adm) if S in d["nom"]][0]
api(f"/admin/demandes/{demande['id']}/accepter", {}, adm)
tid = api("/trajets", trajet, cond)["id"]

q = f"/trajets/recherche?dlat={dep['lat']}&dlon={dep['lon']}&alat={arr['lat']}&alon={arr['lon']}"
assert any(t["id"] == tid for t in api(q, token=pas)), "trajet non trouve"
api(f"/trajets/{tid}/reserver", {"places": 1, "paiement": "portefeuille"}, pas, attendu=400)  # solde vide
assert api(f"/trajets/{tid}", token=pas)["places_libres"] == 2, "places non rendues"

api("/portefeuille/recharge", {"montant": 100}, pas)
rec = [x for x in api("/admin/recharges", token=adm) if S in x["etudiant"]][0]
api(f"/admin/recharges/{rec['id']}/accepter", {}, adm)
api(f"/admin/recharges/{rec['id']}/accepter", {}, adm, attendu=400)

api(f"/trajets/{tid}/reserver", {"places": 1, "paiement": "portefeuille"}, pas)
api(f"/trajets/{tid}/reserver", {"places": 2, "paiement": "especes"}, autre, attendu=400)  # surreservation
rid = api(f"/trajets/{tid}", token=cond)["reservations"][0]["id"]
api(f"/reservations/{rid}/accepter", {}, autre, attendu=403)
api(f"/reservations/{rid}/accepter", {}, cond)
api(f"/conversations/{rid}", {"texte": "<b>Salut</b>"}, pas)
assert api(f"/conversations/{rid}", token=cond)["messages"][0]["texte"] == "<b>Salut</b>"
api(f"/conversations/{rid}", token=autre, attendu=403)
assert len(api("/conversations", token=cond)) == 1

api("/position", {"lat": 34.001, "lon": -6.856}, cond)
assert api("/conducteurs-proches?lat=34.0&lon=-6.85", token=pas), "Redis GEO"
api(f"/trajets/{tid}/terminer", {}, cond, attendu=400)
api(f"/trajets/{tid}/demarrer", {}, cond)
assert api(f"/trajets/{tid}", token=pas)["position"]
api(f"/trajets/{tid}/terminer", {}, cond)
assert api("/portefeuille", token=cond)["solde"] == 15
assert api("/portefeuille", token=pas)["solde"] == 85
api(f"/reservations/{rid}/avis/donner", {"note": 5, "commentaire": "Parfait"}, pas)
api(f"/reservations/{rid}/avis/donner", {"note": 5}, pas, attendu=400)
cid = api("/moi", token=cond)["id"]
assert api(f"/etudiants/{cid}", token=pas)["note"] == 5

# annulation avec remboursement
t2 = api("/trajets", trajet, cond)["id"]
api(f"/trajets/{t2}/reserver", {"places": 1, "paiement": "portefeuille"}, pas)
api(f"/trajets/{t2}/annuler", {}, cond)
assert api("/portefeuille", token=pas)["solde"] == 85
assert len(api("/mes-trajets", token=pas)["passager"]) == 2  # avant les annonces

# annonces : le passager publie, un conducteur choisit
ann = {"depart": dep, "arrivee": arr, "places": 1, "prix": 10, "paiement": "portefeuille", "date_depart": trajet["date_depart"]}
api("/annonces", ann, pas)
assert api("/portefeuille", token=pas)["solde"] == 75
a1 = [a for a in api("/annonces", token=cond)["ouvertes"] if S in a["passager"]["nom"]][0]["id"]
api(f"/annonces/{a1}/choisir", {}, autre, attendu=403)
t3 = api(f"/annonces/{a1}/choisir", {}, cond)["trajet_id"]
api(f"/annonces/{a1}/choisir", {}, cond, attendu=400)
assert api(f"/trajets/{t3}", token=pas)["ma_reservation"]["statut"] == "acceptee"
api(f"/trajets/{t3}/annuler", {}, cond)
api("/annonces", ann, pas)
a2 = [a for a in api("/annonces", token=pas)["miennes"] if a["statut"] == "ouverte"][0]["id"]
assert api("/admin/annonces", token=adm)
api(f"/annonces/{a2}/annuler", {}, pas)
assert api("/portefeuille", token=pas)["solde"] == 85

# confidentialite : ni permis ni immatriculation pour un etudiant sans reservation
assert not {"permis", "immatriculation"} & set(api(f"/etudiants/{cid}", token=autre)["vehicule"])
assert "immatriculation" not in api(f"/trajets/{tid}", token=autre)["conducteur"]["vehicule"]

# lieux, recents, notifications, signalement, mot de passe oublie
api("/moi/lieux", {"nom": "Maison", "adresse": "Agdal", "lat": 34.0, "lon": -6.85}, pas)
api("/moi/lieux/Maison", token=pas, methode="DELETE")
api("/recents", dep, pas)
assert api("/recents", token=pas)[0]["nom"] == "Gare Agdal"
api("/recents", token=pas, methode="DELETE")
assert api("/notifications", token=pas)
api("/notifications", token=pas, methode="DELETE")
api("/signalements", {"motif": "Retard important", "cible_id": cid}, pas)
sig = api("/admin/signalements", token=adm)[0]
api(f"/admin/signalements/{sig['id']}", {"reponse": "Nous verifions"}, adm)
api("/oubli", {"email": f"tiers{S}@emsi-edu.ma"})
code = [c for c in api("/admin/codes", token=adm) if S in c["email"]][0]["code"]
api("/reinitialiser", {"email": f"tiers{S}@emsi-edu.ma", "mdp": "nouveau123", "code": code})
api("/moi", token=autre, attendu=401)

# administration
c = {"nom": "EMSI Test", "adresse": "Rabat", "lat": 34.0, "lon": -6.84}
api("/admin/campus", c, adm)
nouveau = [x for x in api("/campus", token=pas) if x["nom"] == "EMSI Test"][0]["id"]
api(f"/admin/campus/{nouveau}", c, adm, "PUT")
api(f"/admin/campus/{nouveau}", token=adm, methode="DELETE")
api("/admin/annonce", {"titre": "Info", "texte": "Bienvenue"}, adm)
assert api("/admin/utilisateurs?q=" + S, token=adm)
assert api("/admin/trajets", token=adm)
api(f"/admin/utilisateurs/{cid}/retirer-conducteur", {}, adm)
api(f"/admin/utilisateurs/{cid}/bloquer", {}, adm)
api("/moi", token=cond, attendu=403)
api(f"/admin/utilisateurs/{cid}/debloquer", {}, adm)
stats = api("/admin/stats", token=adm)
assert all(stats["services"].values()), stats["services"]
assert api("/suggestions", token=pas) is not None and stats["duos"], "Neo4j"
print("PARCOURS COMPLET OK")
