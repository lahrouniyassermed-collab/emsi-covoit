"""Lieux, trajets, reservations, messages, avis, signalements, positions."""
import json, math, urllib.parse, urllib.request
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime, BaseModel, Field
from .core import (db, erreur, etudiant, js, maintenant, mouvement, notifier, oid, public, trouver, utilisateur)
from .db import cache, graphe, point

r = APIRouter(prefix="/api")
ACTIVES = ["en_attente", "acceptee"]


class Lieu(BaseModel):
    nom: str = Field(min_length=1, max_length=200)
    ville: str = Field(default="", max_length=40)
    lat: float = Field(ge=27, le=36)
    lon: float = Field(ge=-13, le=-1)


class Trajet(BaseModel):
    depart: Lieu
    arrivee: Lieu
    date_depart: AwareDatetime
    places: int = Field(ge=1, le=7)
    prix: int = Field(ge=0, le=200)
    femmes_seulement: bool = False
    note: str = Field(default="", max_length=200)


def km(a_lat, a_lon, b_lat, b_lon):
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b_lon - a_lon) / 2) ** 2
    return round(12742 * math.asin(math.sqrt(h)), 1)


def lieu_doc(l: Lieu):
    return {"nom": l.nom, "ville": l.ville, "geo": point(l.lon, l.lat)}


def coords(lieu):
    lon, lat = lieu["geo"]["coordinates"]
    return lat, lon


# ---------- lieux ----------
@r.get("/campus")
def campus():
    return js(list(db.campus.find().sort("nom", 1)))


def nominatim(chemin, params):
    """OpenStreetMap, avec cache Redis d'un jour (respecte la politique d'usage)."""
    url = f"https://nominatim.openstreetmap.org/{chemin}?" + urllib.parse.urlencode(
        {**params, "format": "jsonv2", "accept-language": "fr"})
    deja = cache("get", "geo:" + url)
    if deja:
        return json.loads(deja)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "emsi-covoit-projet-etudiant/1.0"})
        with urllib.request.urlopen(req, timeout=6) as rep:
            data = json.load(rep)
    except Exception:
        erreur("Recherche d'adresse indisponible, placez le point sur la carte", 503)
    cache("setex", "geo:" + url, 86400, json.dumps(data))
    return data


@r.get("/geo/recherche")
def geo_recherche(q: str = Query(min_length=2, max_length=80), u=Depends(utilisateur)):
    res = nominatim("search", {"q": q, "countrycodes": "ma", "limit": 8, "viewbox": "-7.05,34.12,-6.70,33.88"})
    return [{"nom": x.get("name") or x["display_name"].split(",")[0], "adresse": x["display_name"],
             "lat": float(x["lat"]), "lon": float(x["lon"])} for x in res]


@r.get("/geo/inverse")
def geo_inverse(lat: float, lon: float, u=Depends(utilisateur)):
    x = nominatim("reverse", {"lat": round(lat, 5), "lon": round(lon, 5), "zoom": 18})
    return {"nom": ", ".join(x.get("display_name", "Point sur la carte").split(",")[:3])}


@r.get("/recents")
def recents(u=Depends(utilisateur)):
    return [json.loads(x) for x in cache("lrange", f"recents:{u['_id']}", 0, 7, defaut=[])]


@r.post("/recents")
def ajouter_recent(l: Lieu, u=Depends(utilisateur)):
    cle, val = f"recents:{u['_id']}", l.model_dump_json()
    cache("lrem", cle, 0, val)
    cache("lpush", cle, val)
    cache("ltrim", cle, 0, 7)
    return {"ok": True}


@r.delete("/recents")
def vider_recents(u=Depends(utilisateur)):
    cache("delete", f"recents:{u['_id']}")
    return {"ok": True}


# ---------- positions en direct (Redis GEO) ----------
class Position(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


@r.post("/position")
def envoyer_position(p: Position, u=Depends(etudiant)):
    if u["role"] == "conducteur":
        cache("geoadd", "conducteurs", [p.lon, p.lat, str(u["_id"])])
        cache("setex", f"enligne:{u['_id']}", 90, f"{p.lat},{p.lon}")
    return {"ok": True}


@r.get("/conducteurs-proches")
def conducteurs_proches(lat: float, lon: float, u=Depends(utilisateur)):
    ids = cache("georadius", "conducteurs", lon, lat, 5, unit="km", defaut=[])
    res = []
    for i in ids[:30]:
        pos = cache("get", f"enligne:{i}")
        if pos and i != str(u["_id"]):
            a, b = pos.split(",")
            res.append({"lat": float(a), "lon": float(b)})
    return res


# ---------- trajets ----------
def vue(t, u):
    c = db.utilisateurs.find_one({"_id": t["conducteur_id"]})
    mienne = db.reservations.find_one({"trajet_id": t["_id"], "passager_id": u["_id"]}, sort=[("date", -1)])
    pos = cache("get", f"enligne:{t['conducteur_id']}") if t["statut"] == "en_cours" else None
    conducteur = public(c)
    # immatriculation visible seulement par le conducteur et ses passagers
    if t["conducteur_id"] == u["_id"] or (mienne and mienne["statut"] in ACTIVES):
        conducteur["vehicule"]["immatriculation"] = c["vehicule"]["immatriculation"]
    return {**js(t), "conducteur": conducteur, "distance_km": km(*coords(t["depart"]), *coords(t["arrivee"])),
            "ma_reservation": js(mienne), "est_conducteur": t["conducteur_id"] == u["_id"],
            "position": [float(x) for x in pos.split(",")] if pos else None}


@r.post("/trajets")
def publier(d: Trajet, u=Depends(etudiant)):
    if u["role"] != "conducteur":
        erreur("Devenez conducteur pour publier un trajet", 403)
    if d.date_depart < maintenant():
        erreur("La date de depart est deja passee")
    if d.places > u["vehicule"]["places"]:
        erreur(f"Votre voiture a {u['vehicule']['places']} places passagers")
    if d.femmes_seulement and u.get("genre") != "femme":
        erreur("Option reservee aux conductrices")
    if km(d.depart.lat, d.depart.lon, d.arrivee.lat, d.arrivee.lon) < 0.2:
        erreur("Depart et arrivee trop proches")
    t = {**d.model_dump(exclude={"depart", "arrivee", "places"}), "depart": lieu_doc(d.depart),
         "arrivee": lieu_doc(d.arrivee), "places": d.places, "places_libres": d.places,
         "conducteur_id": u["_id"], "statut": "ouvert", "cree_le": maintenant()}
    ident = db.trajets.insert_one(t).inserted_id
    graphe("MERGE (e:Etudiant {id:$id}) SET e.nom=$nom", id=str(u["_id"]), nom=u["nom"])
    return {"id": str(ident)}


@r.get("/trajets/recherche")
def rechercher(dlat: float, dlon: float, alat: float, alon: float, jour: str = "",
               rayon: float = Query(3, ge=0.5, le=30), u=Depends(etudiant)):
    filtre = {"statut": "ouvert", "places_libres": {"$gt": 0}, "conducteur_id": {"$ne": u["_id"]},
              "date_depart": {"$gte": maintenant()},
              # index 2dsphere : departs dans un cercle de `rayon` km (6378.1 = rayon de la Terre)
              "depart.geo": {"$geoWithin": {"$centerSphere": [[dlon, dlat], rayon / 6378.1]}}}
    if u.get("genre") != "femme":
        filtre["femmes_seulement"] = False
    if jour:
        try:
            debut = datetime.fromisoformat(jour + "T00:00:00+01:00")  # heure du Maroc
        except ValueError:
            erreur("Date invalide")
        filtre["date_depart"] = {"$gte": max(debut, maintenant()), "$lt": debut + timedelta(days=1)}
    proches = {x["id"] for x in graphe("MATCH (:Etudiant {id:$id})-[:A_VOYAGE_AVEC*1..2]-(e:Etudiant) "
                                        "RETURN DISTINCT e.id AS id", id=str(u["_id"]))}
    res = []
    for t in db.trajets.find(filtre).sort("date_depart", 1).limit(100):
        if km(alat, alon, *coords(t["arrivee"])) <= rayon:
            res.append({**vue(t, u), "de_confiance": str(t["conducteur_id"]) in proches,
                        "ecart_km": km(dlat, dlon, *coords(t["depart"]))})
    res.sort(key=lambda x: not x["de_confiance"])
    return res


@r.get("/trajets/disponibles")
def disponibles(u=Depends(etudiant)):
    filtre = {"statut": "ouvert", "places_libres": {"$gt": 0}, "conducteur_id": {"$ne": u["_id"]},
              "date_depart": {"$gte": maintenant()}}
    if u.get("genre") != "femme":
        filtre["femmes_seulement"] = False
    return [vue(t, u) for t in db.trajets.find(filtre).sort("date_depart", 1).limit(30)]


@r.get("/mes-trajets")
def mes_trajets(u=Depends(etudiant)):
    ids = db.reservations.distinct("trajet_id", {"passager_id": u["_id"]})
    f = lambda q: [vue(t, u) for t in db.trajets.find(q).sort("date_depart", -1).limit(50)]
    return {"passager": f({"_id": {"$in": ids}}), "conducteur": f({"conducteur_id": u["_id"]})}


@r.get("/trajets/{ident}")
def detail(ident: str, u=Depends(etudiant)):
    t = trouver("trajets", ident)
    res = vue(t, u)
    if res["est_conducteur"]:
        res["reservations"] = [
            {**js(x), "passager": public(db.utilisateurs.find_one({"_id": x["passager_id"]}))}
            for x in db.reservations.find({"trajet_id": t["_id"]}).sort("date", 1)]
    return res


def liberer(resa, statut):
    """Annule/refuse une reservation une seule fois : places rendues et remboursement."""
    ok = db.reservations.update_one({"_id": resa["_id"], "statut": {"$in": ACTIVES}}, {"$set": {"statut": statut}})
    if not ok.modified_count:
        erreur("Cette reservation n'est plus modifiable")
    db.trajets.update_one({"_id": resa["trajet_id"]}, {"$inc": {"places_libres": resa["places"]}})
    if resa["paiement"] == "portefeuille":
        mouvement(resa["passager_id"], resa["montant"], "Remboursement reservation")


def annuler_trajet(t, motif):
    if not db.trajets.update_one({"_id": t["_id"], "statut": {"$in": ["ouvert", "en_cours"]}},
                                 {"$set": {"statut": "annule"}}).modified_count:
        erreur("Ce trajet ne peut plus etre annule")
    for x in db.reservations.find({"trajet_id": t["_id"], "statut": {"$in": ACTIVES}}):
        liberer(x, "annulee")
        notifier(x["passager_id"], "Trajet annule", motif, f"trajet/{t['_id']}")


def mon_trajet(ident, u):
    t = trouver("trajets", ident)
    if t["conducteur_id"] != u["_id"]:
        erreur("Ce n'est pas votre trajet", 403)
    return t


@r.post("/trajets/{ident}/annuler")
def annuler(ident: str, u=Depends(etudiant)):
    annuler_trajet(mon_trajet(ident, u), f"{u['nom']} a annule son trajet")
    return {"ok": True}


@r.post("/trajets/{ident}/demarrer")
def demarrer(ident: str, u=Depends(etudiant)):
    t = mon_trajet(ident, u)
    if not db.trajets.update_one({"_id": t["_id"], "statut": "ouvert"}, {"$set": {"statut": "en_cours"}}).modified_count:
        erreur("Ce trajet ne peut pas demarrer")
    for x in db.reservations.find({"trajet_id": t["_id"], "statut": "en_attente"}):
        liberer(x, "refusee")
        notifier(x["passager_id"], "Reservation refusee", "Le trajet a demarre sans confirmation", f"trajet/{ident}")
    for x in db.reservations.find({"trajet_id": t["_id"], "statut": "acceptee"}):
        notifier(x["passager_id"], "Le trajet a demarre", "Suivez votre conducteur sur la carte", f"trajet/{ident}")
    return {"ok": True}


@r.post("/trajets/{ident}/terminer")
def terminer(ident: str, u=Depends(etudiant)):
    t = mon_trajet(ident, u)
    if not db.trajets.update_one({"_id": t["_id"], "statut": "en_cours"}, {"$set": {"statut": "termine"}}).modified_count:
        erreur("Demarrez d'abord le trajet")
    for x in db.reservations.find({"trajet_id": t["_id"], "statut": "acceptee"}):
        db.reservations.update_one({"_id": x["_id"]}, {"$set": {"statut": "terminee"}})
        if x["paiement"] == "portefeuille" and x["montant"]:
            mouvement(u["_id"], x["montant"], "Paiement d'un passager")
        notifier(x["passager_id"], "Trajet termine", "Donnez une note a votre conducteur", f"trajet/{ident}")
        p = db.utilisateurs.find_one({"_id": x["passager_id"]})
        graphe("MERGE (c:Etudiant {id:$c}) SET c.nom=$cn MERGE (p:Etudiant {id:$p}) SET p.nom=$pn "
               "MERGE (p)-[r:A_VOYAGE_AVEC]->(c) ON CREATE SET r.nb=1 ON MATCH SET r.nb=r.nb+1",
               c=str(u["_id"]), cn=u["nom"], p=str(p["_id"]), pn=p["nom"])
    return {"ok": True}


# ---------- reservations ----------
class Reservation(BaseModel):
    places: int = Field(ge=1, le=7)
    paiement: str = Field(pattern="^(especes|portefeuille)$")


@r.post("/trajets/{ident}/reserver")
def reserver(ident: str, d: Reservation, u=Depends(etudiant)):
    if not u.get("profil_complet"):
        erreur("Completez d'abord votre profil")
    t = trouver("trajets", ident)
    if t["conducteur_id"] == u["_id"]:
        erreur("Vous etes le conducteur de ce trajet")
    if t["femmes_seulement"] and u.get("genre") != "femme":
        erreur("Trajet reserve aux etudiantes")
    if db.reservations.find_one({"trajet_id": t["_id"], "passager_id": u["_id"], "statut": {"$in": ACTIVES}}):
        erreur("Vous avez deja reserve ce trajet")
    # mise a jour atomique : impossible de depasser le nombre de places
    if not db.trajets.update_one({"_id": t["_id"], "statut": "ouvert", "places_libres": {"$gte": d.places}},
                                 {"$inc": {"places_libres": -d.places}}).modified_count:
        erreur("Plus assez de places disponibles")
    montant = t["prix"] * d.places
    try:
        if d.paiement == "portefeuille" and montant:
            mouvement(u["_id"], -montant, "Reservation d'un trajet")
    except Exception:
        db.trajets.update_one({"_id": t["_id"]}, {"$inc": {"places_libres": d.places}})
        raise
    db.reservations.insert_one({"trajet_id": t["_id"], "passager_id": u["_id"], "conducteur_id": t["conducteur_id"],
                                "places": d.places, "paiement": d.paiement, "montant": montant,
                                "statut": "en_attente", "date": maintenant()})
    notifier(t["conducteur_id"], "Nouvelle reservation", f"{u['nom']} demande {d.places} place(s)", f"trajet/{ident}")
    return {"ok": True}


def ma_resa(ident, u):
    x = trouver("reservations", ident)
    if u["_id"] not in (x["passager_id"], x["conducteur_id"]):
        erreur("Acces refuse", 403)
    return x


@r.post("/reservations/{ident}/{action}")
def agir(ident: str, action: str, u=Depends(etudiant)):
    x = ma_resa(ident, u)
    lien = f"trajet/{x['trajet_id']}"
    if action == "annuler" and u["_id"] == x["passager_id"]:
        if trouver("trajets", str(x["trajet_id"]))["statut"] != "ouvert":
            erreur("Le trajet a deja demarre")
        liberer(x, "annulee")
        notifier(x["conducteur_id"], "Reservation annulee", f"{u['nom']} a annule", lien)
    elif action == "refuser" and u["_id"] == x["conducteur_id"]:
        liberer(x, "refusee")
        notifier(x["passager_id"], "Reservation refusee", f"{u['nom']} a refuse votre demande", lien)
    elif action == "accepter" and u["_id"] == x["conducteur_id"]:
        if not db.reservations.update_one({"_id": x["_id"], "statut": "en_attente"},
                                          {"$set": {"statut": "acceptee"}}).modified_count:
            erreur("Cette reservation n'est plus en attente")
        notifier(x["passager_id"], "Reservation acceptee", f"{u['nom']} a confirme votre place", lien)
    else:
        erreur("Action impossible")
    return {"ok": True}


# ---------- messagerie (une conversation par reservation) ----------
class Message(BaseModel):
    texte: str = Field(min_length=1, max_length=500)


@r.get("/conversations")
def conversations(u=Depends(etudiant)):
    res = []
    for x in db.reservations.find({"$or": [{"passager_id": u["_id"]}, {"conducteur_id": u["_id"]}],
                                   "statut": {"$in": ACTIVES + ["terminee"]}}).sort("date", -1).limit(50):
        autre = x["conducteur_id"] if x["passager_id"] == u["_id"] else x["passager_id"]
        t = db.trajets.find_one({"_id": x["trajet_id"]})
        dernier = db.messages.find_one({"reservation_id": x["_id"]}, sort=[("date", -1)])
        res.append({"id": str(x["_id"]), "autre": public(db.utilisateurs.find_one({"_id": autre})),
                    "trajet": f"{t['depart']['nom']} → {t['arrivee']['nom']}", "dernier": js(dernier)})
    return res


@r.get("/conversations/{ident}")
def lire(ident: str, u=Depends(etudiant)):
    x = ma_resa(ident, u)
    autre = x["conducteur_id"] if x["passager_id"] == u["_id"] else x["passager_id"]
    return {"autre": public(db.utilisateurs.find_one({"_id": autre})), "trajet_id": str(x["trajet_id"]),
            "messages": [{**js(m), "moi": m["auteur_id"] == u["_id"]}
                         for m in db.messages.find({"reservation_id": x["_id"]}).sort("date", 1).limit(300)]}


@r.post("/conversations/{ident}")
def ecrire(ident: str, m: Message, u=Depends(etudiant)):
    x = ma_resa(ident, u)
    db.messages.insert_one({"reservation_id": x["_id"], "auteur_id": u["_id"], "texte": m.texte, "date": maintenant()})
    autre = x["conducteur_id"] if x["passager_id"] == u["_id"] else x["passager_id"]
    notifier(autre, "Nouveau message", f"{u['nom']} : {m.texte[:60]}", f"chat/{ident}")
    return {"ok": True}


# ---------- avis et signalements ----------
class Avis(BaseModel):
    note: int = Field(ge=1, le=5)
    commentaire: str = Field(default="", max_length=300)


@r.post("/reservations/{ident}/avis/donner")
def noter(ident: str, d: Avis, u=Depends(etudiant)):
    x = ma_resa(ident, u)
    if x["statut"] != "terminee":
        erreur("Le trajet doit etre termine")
    cible = x["conducteur_id"] if x["passager_id"] == u["_id"] else x["passager_id"]
    if db.avis.find_one({"reservation_id": x["_id"], "auteur_id": u["_id"]}):
        erreur("Vous avez deja note ce trajet")
    db.avis.insert_one({"reservation_id": x["_id"], "auteur_id": u["_id"], "auteur": u["nom"], "cible_id": cible,
                        **d.model_dump(), "date": maintenant()})
    db.utilisateurs.update_one({"_id": cible}, {"$inc": {"note_total": d.note, "note_nb": 1}})
    graphe("MATCH (a:Etudiant {id:$a}), (b:Etudiant {id:$b}) MERGE (a)-[r:A_NOTE]->(b) SET r.note=$n",
           a=str(u["_id"]), b=str(cible), n=d.note)
    return {"ok": True}


class Signalement(BaseModel):
    motif: str = Field(min_length=5, max_length=500)
    cible_id: str = ""


@r.post("/signalements")
def signaler(d: Signalement, u=Depends(etudiant)):
    db.signalements.insert_one({"auteur_id": u["_id"], "cible_id": oid(d.cible_id) if d.cible_id else None,
                                "motif": d.motif, "statut": "ouvert", "date": maintenant()})
    for a in db.utilisateurs.find({"role": "admin"}):
        notifier(a["_id"], "Signalement", d.motif[:60], "admin/signalements")
    return {"message": "Signalement envoye a l'administration"}


# ---------- annonces : le passager publie son besoin, un conducteur le choisit ----------
class Annonce(BaseModel):
    depart: Lieu
    arrivee: Lieu
    date_depart: AwareDatetime
    places: int = Field(ge=1, le=4)
    prix: int = Field(ge=0, le=200)
    paiement: str = Field(pattern="^(especes|portefeuille)$")
    femmes_seulement: bool = False
    note: str = Field(default="", max_length=200)


def vue_annonce(a):
    return {**js(a), "passager": public(db.utilisateurs.find_one({"_id": a["passager_id"]})),
            "distance_km": km(*coords(a["depart"]), *coords(a["arrivee"]))}


@r.post("/annonces")
def publier_annonce(d: Annonce, u=Depends(etudiant)):
    if not u.get("profil_complet"):
        erreur("Completez d'abord votre profil")
    if d.date_depart < maintenant():
        erreur("La date de depart est deja passee")
    if d.femmes_seulement and u.get("genre") != "femme":
        erreur("Option reservee aux etudiantes")
    if km(d.depart.lat, d.depart.lon, d.arrivee.lat, d.arrivee.lon) < 0.2:
        erreur("Depart et arrivee trop proches")
    if db.annonces.count_documents({"passager_id": u["_id"], "statut": "ouverte"}) >= 3:
        erreur("Vous avez deja 3 annonces ouvertes")
    montant = d.prix * d.places
    if d.paiement == "portefeuille" and montant:  # bloque maintenant, rembourse si annulation
        mouvement(u["_id"], -montant, "Annonce de trajet")
    db.annonces.insert_one({**d.model_dump(exclude={"depart", "arrivee"}), "depart": lieu_doc(d.depart),
                            "arrivee": lieu_doc(d.arrivee), "passager_id": u["_id"], "statut": "ouverte",
                            "cree_le": maintenant()})
    for c in db.utilisateurs.find({"role": "conducteur", "actif": True, "_id": {"$ne": u["_id"]}}, {"genre": 1}):
        if not d.femmes_seulement or c.get("genre") == "femme":
            notifier(c["_id"], "Un passager cherche un trajet", f"{d.depart.nom[:40]} → {d.arrivee.nom[:40]}", "annonces")
    return {"message": "Annonce publiee"}


@r.get("/annonces")
def annonces(u=Depends(etudiant)):
    miennes = db.annonces.find({"passager_id": u["_id"]}).sort("date_depart", -1).limit(30)
    autres = []
    if u["role"] == "conducteur":
        filtre = {"statut": "ouverte", "date_depart": {"$gte": maintenant()}, "passager_id": {"$ne": u["_id"]},
                  "places": {"$lte": u["vehicule"]["places"]}}
        if u.get("genre") != "femme":
            filtre["femmes_seulement"] = False
        autres = db.annonces.find(filtre).sort("date_depart", 1).limit(50)
    return {"miennes": [vue_annonce(a) for a in miennes], "ouvertes": [vue_annonce(a) for a in autres]}


def fermer_annonce(a):
    if not db.annonces.update_one({"_id": a["_id"], "statut": "ouverte"}, {"$set": {"statut": "annulee"}}).modified_count:
        erreur("Cette annonce n'est plus ouverte")
    if a["paiement"] == "portefeuille" and a["prix"]:
        mouvement(a["passager_id"], a["prix"] * a["places"], "Remboursement annonce")


@r.post("/annonces/{ident}/annuler")
def annuler_annonce(ident: str, u=Depends(etudiant)):
    a = trouver("annonces", ident)
    if a["passager_id"] != u["_id"]:
        erreur("Ce n'est pas votre annonce", 403)
    fermer_annonce(a)
    return {"ok": True}


@r.post("/annonces/{ident}/choisir")
def choisir_annonce(ident: str, u=Depends(etudiant)):
    """Le conducteur prend le passager : un trajet est cree avec la reservation deja acceptee."""
    a = trouver("annonces", ident)
    if u["role"] != "conducteur" or a["passager_id"] == u["_id"]:
        erreur("Action reservee a un autre conducteur", 403)
    if a["femmes_seulement"] and u.get("genre") != "femme":
        erreur("Annonce reservee aux conductrices")
    places = u["vehicule"]["places"]
    if a["places"] > places:
        erreur("Pas assez de places dans votre voiture")
    # mise a jour atomique : un seul conducteur peut prendre l'annonce
    if not db.annonces.update_one({"_id": a["_id"], "statut": "ouverte", "date_depart": {"$gte": maintenant()}},
                                  {"$set": {"statut": "prise"}}).modified_count:
        erreur("Cette annonce n'est plus disponible")
    trajet = db.trajets.insert_one({
        "depart": a["depart"], "arrivee": a["arrivee"], "date_depart": a["date_depart"], "places": places,
        "places_libres": places - a["places"], "prix": a["prix"], "femmes_seulement": a["femmes_seulement"],
        "note": a["note"], "conducteur_id": u["_id"], "statut": "ouvert", "cree_le": maintenant()}).inserted_id
    db.reservations.insert_one({"trajet_id": trajet, "passager_id": a["passager_id"], "conducteur_id": u["_id"],
                                "places": a["places"], "paiement": a["paiement"], "montant": a["prix"] * a["places"],
                                "statut": "acceptee", "date": maintenant()})
    notifier(a["passager_id"], "Un conducteur vous a choisi", f"{u['nom']} vous emmene", f"trajet/{trajet}")
    return {"trajet_id": str(trajet)}
