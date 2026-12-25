"""Tout ce que l'administrateur gere."""
import re
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from .core import admin, db, erreur, js, maintenant, mouvement, notifier, trouver
from .db import cache, graphe, point
from .trajets import annuler_trajet, fermer_annonce, vue_annonce

r = APIRouter(prefix="/api/admin", dependencies=[Depends(admin)])


def nom(ident):
    u = db.utilisateurs.find_one({"_id": ident}) if ident else None
    return (u.get("nom") or u["email"]) if u else ""


@r.get("/stats")
def stats():
    revenus = list(db.reservations.aggregate([{"$match": {"statut": "terminee"}},
                                              {"$group": {"_id": None, "total": {"$sum": "$montant"}}}]))
    destinations = db.trajets.aggregate([{"$group": {"_id": "$arrivee.nom", "n": {"$sum": 1}}},
                                         {"$sort": {"n": -1}}, {"$limit": 5}])
    return {
        "Etudiants": db.utilisateurs.count_documents({"role": {"$ne": "admin"}}),
        "Conducteurs": db.utilisateurs.count_documents({"role": "conducteur"}),
        "Trajets": db.trajets.count_documents({}),
        "Reservations": db.reservations.count_documents({}),
        "Volume (DH)": revenus[0]["total"] if revenus else 0,
        "destinations": [{"nom": d["_id"], "n": d["n"]} for d in destinations],
        "duos": graphe("MATCH (p:Etudiant)-[r:A_VOYAGE_AVEC]->(c:Etudiant) "
                       "RETURN p.nom AS passager, c.nom AS conducteur, r.nb AS nb ORDER BY nb DESC LIMIT 5"),
        "services": {"MongoDB": True, "Redis": bool(cache("ping")), "Neo4j": bool(graphe("RETURN 1 AS ok"))},
    }


@r.get("/utilisateurs")
def utilisateurs(q: str = ""):
    f = {"role": {"$ne": "admin"}}
    if q:
        motif = {"$regex": re.escape(q), "$options": "i"}
        f["$or"] = [{"nom": motif}, {"email": motif}]
    return js(list(db.utilisateurs.find(f, {"photo": 0}).sort("cree_le", -1).limit(100)))


@r.post("/utilisateurs/{ident}/{action}")
def agir_utilisateur(ident: str, action: str):
    u = trouver("utilisateurs", ident)
    if u["role"] == "admin":
        erreur("Impossible sur un administrateur")
    if action in ("bloquer", "debloquer"):
        db.utilisateurs.update_one({"_id": u["_id"]}, {"$set": {"actif": action == "debloquer"}})
        if action == "bloquer":
            cache("delete", f"enligne:{ident}")
            for t in db.trajets.find({"conducteur_id": u["_id"], "statut": "ouvert"}):
                annuler_trajet(t, "Le conducteur a ete suspendu")
            for a in db.annonces.find({"passager_id": u["_id"], "statut": "ouverte"}):
                fermer_annonce(a)
    elif action == "retirer-conducteur":
        db.utilisateurs.update_one({"_id": u["_id"]}, {"$set": {"role": "etudiant"}, "$unset": {"demande": ""}})
        for t in db.trajets.find({"conducteur_id": u["_id"], "statut": "ouvert"}):
            annuler_trajet(t, "Le conducteur n'est plus autorise")
        notifier(u["_id"], "Statut conducteur retire", "Contactez l'administration")
    else:
        erreur("Action inconnue")
    return {"ok": True}


@r.get("/demandes")
def demandes():
    return js(list(db.utilisateurs.find({"demande.statut": "en_attente"})))


@r.post("/demandes/{ident}/{decision}")
def decider(ident: str, decision: str):
    u = trouver("utilisateurs", ident)
    d = u.get("demande")
    if not d or d["statut"] != "en_attente" or decision not in ("accepter", "refuser"):
        erreur("Demande deja traitee")
    if decision == "accepter":
        vehicule = {k: v for k, v in d.items() if k not in ("statut", "date")}
        db.utilisateurs.update_one({"_id": u["_id"]}, {"$set": {"role": "conducteur", "vehicule": vehicule,
                                                                 "demande.statut": "acceptee"}})
        notifier(u["_id"], "Vous etes conducteur !", "Publiez votre premier trajet", "publier")
    else:
        db.utilisateurs.update_one({"_id": u["_id"]}, {"$set": {"demande.statut": "refusee"}})
        notifier(u["_id"], "Demande refusee", "Verifiez vos informations et recommencez", "conducteur")
    return {"ok": True}


@r.get("/trajets")
def trajets():
    return [{**js(t), "conducteur": nom(t["conducteur_id"]),
             "reservations": db.reservations.count_documents({"trajet_id": t["_id"]})}
            for t in db.trajets.find().sort("date_depart", -1).limit(100)]


@r.post("/trajets/{ident}/annuler")
def annuler(ident: str):
    t = trouver("trajets", ident)
    annuler_trajet(t, "Annule par l'administration")
    notifier(t["conducteur_id"], "Trajet annule", "Annule par l'administration", f"trajet/{ident}")
    return {"ok": True}


@r.get("/annonces")
def annonces():
    return [vue_annonce(a) for a in db.annonces.find().sort("date_depart", -1).limit(100)]


@r.post("/annonces/{ident}/annuler")
def annuler_annonce(ident: str):
    a = trouver("annonces", ident)
    fermer_annonce(a)
    notifier(a["passager_id"], "Annonce retiree", "Retiree par l'administration", "annonces")
    return {"ok": True}


@r.get("/recharges")
def recharges():
    return [{**js(x), "etudiant": nom(x["user_id"])} for x in db.recharges.find({"statut": "en_attente"})]


@r.post("/recharges/{ident}/{decision}")
def recharge(ident: str, decision: str):
    x = trouver("recharges", ident)
    statut = {"accepter": "acceptee", "refuser": "refusee"}.get(decision) or erreur("Decision inconnue")
    if not db.recharges.update_one({"_id": x["_id"], "statut": "en_attente"},
                                   {"$set": {"statut": statut}}).modified_count:
        erreur("Deja traitee")
    if statut == "acceptee":
        mouvement(x["user_id"], x["montant"], "Recharge validee")
    notifier(x["user_id"], f"Recharge {statut}", f"{x['montant']} DH", "portefeuille")
    return {"ok": True}


@r.get("/signalements")
def signalements():
    return [{**js(s), "auteur": nom(s["auteur_id"]), "cible": nom(s.get("cible_id"))}
            for s in db.signalements.find().sort("date", -1).limit(100)]


class Reponse(BaseModel):
    reponse: str = Field(min_length=2, max_length=500)


@r.post("/signalements/{ident}")
def traiter(ident: str, d: Reponse):
    s = trouver("signalements", ident)
    db.signalements.update_one({"_id": s["_id"]}, {"$set": {"statut": "traite", "reponse": d.reponse}})
    notifier(s["auteur_id"], "Reponse de l'administration", d.reponse)
    return {"ok": True}


@r.get("/codes")
def codes():
    """Codes de reinitialisation en cours (cles Redis a duree limitee)."""
    res = []
    for cle in cache("keys", "code:*", defaut=[]):
        res.append({"email": cle[5:], "code": cache("get", cle), "expire_dans": cache("ttl", cle)})
    return res


class Campus(BaseModel):
    nom: str = Field(min_length=3, max_length=60)
    adresse: str = Field(min_length=3, max_length=150)
    lat: float = Field(ge=33.8, le=34.15)
    lon: float = Field(ge=-7.1, le=-6.6)


def doc_campus(c):
    return {"nom": c.nom, "adresse": c.adresse, "geo": point(c.lon, c.lat)}


@r.post("/campus")
def ajouter_campus(c: Campus):
    db.campus.insert_one({"_id": f"c{int(maintenant().timestamp() * 1000)}", **doc_campus(c)})
    return {"ok": True}


@r.put("/campus/{ident}")
def modifier_campus(ident: str, c: Campus):
    if not db.campus.update_one({"_id": ident}, {"$set": doc_campus(c)}).matched_count:
        erreur("Introuvable", 404)
    return {"ok": True}


@r.delete("/campus/{ident}")
def supprimer_campus(ident: str):
    db.campus.delete_one({"_id": ident})
    return {"ok": True}


class Annonce(BaseModel):
    titre: str = Field(min_length=3, max_length=60)
    texte: str = Field(min_length=3, max_length=300)


@r.post("/annonce")
def annonce(a: Annonce):
    n = 0
    for u in db.utilisateurs.find({"role": {"$ne": "admin"}, "actif": True}, {"_id": 1}):
        notifier(u["_id"], a.titre, a.texte)
        n += 1
    return {"message": f"Annonce envoyee a {n} etudiant(s)"}
