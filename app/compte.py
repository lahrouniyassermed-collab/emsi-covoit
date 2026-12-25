"""Inscription, connexion, profil, mot de passe oublie, demande conducteur, portefeuille, notifications."""
import os, re, secrets
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from .core import (db, erreur, etudiant, hacher, jeton, js, maintenant, notifier, public, utilisateur, verifier)
from .db import cache, graphe, point

r = APIRouter(prefix="/api")


class Identifiants(BaseModel):
    email: str = Field(max_length=120)
    mdp: str = Field(min_length=6, max_length=100)


class Profil(BaseModel):
    nom: str = Field(min_length=3, max_length=60)
    surnom: str = Field(default="", max_length=30)
    naissance: str = Field(default="", max_length=10)
    telephone: str = Field(pattern=r"^(\+212|0)[5-7]\d{8}$")
    genre: str = Field(pattern="^(homme|femme)$")
    photo: str = Field(default="", max_length=120_000, pattern=r"^(data:image/(jpeg|png);base64,[A-Za-z0-9+/=]+)?$")


class Reinit(Identifiants):
    code: str


class Vehicule(BaseModel):
    marque: str = Field(min_length=2, max_length=30)
    modele: str = Field(min_length=1, max_length=30)
    couleur: str = Field(min_length=2, max_length=20)
    immatriculation: str = Field(min_length=4, max_length=20)
    places: int = Field(ge=1, le=7)
    permis: str = Field(min_length=4, max_length=30)


class Lieu(BaseModel):
    nom: str = Field(min_length=1, max_length=30)
    adresse: str = Field(max_length=200)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


def session(u):
    return {"token": jeton(u), "user": js(u)}


def limiter(cle, maximum, duree):
    """Limite de tentatives avec un compteur Redis qui expire."""
    n = cache("incr", cle, defaut=0)
    if n == 1:
        cache("expire", cle, duree)
    if n > maximum:
        erreur("Trop de tentatives, reessayez dans quelques minutes", 429)


@r.post("/inscription")
def inscription(d: Identifiants):
    email = d.email.strip().lower()
    domaine = os.getenv("EMAIL_DOMAIN", "emsi-edu.ma")
    if not re.fullmatch(rf"[a-z0-9._-]+@{re.escape(domaine)}", email):
        erreur(f"Utilisez votre email etudiant @{domaine}")
    u = {"email": email, "mdp": hacher(d.mdp), "role": "etudiant", "nom": "", "actif": True, "solde": 0,
         "profil_complet": False, "cree_le": maintenant()}
    try:
        u["_id"] = db.utilisateurs.insert_one(u).inserted_id
    except DuplicateKeyError:
        erreur("Cet email a deja un compte")
    return session(u)


@r.post("/connexion")
def connexion(d: Identifiants):
    email = d.email.strip().lower()
    limiter(f"essais:{email}", 8, 900)
    u = db.utilisateurs.find_one({"email": email})
    if not u or not verifier(d.mdp, u["mdp"]):
        erreur("Email ou mot de passe incorrect")
    if not u.get("actif", True):
        erreur("Compte bloque par l'administrateur", 403)
    cache("delete", f"essais:{email}")
    return session(u)


class Email(BaseModel):
    email: str = Field(max_length=120)


@r.post("/oubli")
def oubli(d: Email):
    """Le code (valable 15 min dans Redis) est remis a l'etudiant par l'administration."""
    email = d.email.strip().lower()
    limiter(f"oubli:{email}", 3, 900)
    if db.utilisateurs.find_one({"email": email}):
        code = f"{secrets.randbelow(10000):04d}"
        if not cache("setex", f"code:{email}", 900, code):
            erreur("Service momentanement indisponible", 503)
        for a in db.utilisateurs.find({"role": "admin"}):
            notifier(a["_id"], "Mot de passe oublie", f"{email} demande un code", "admin/codes")
    return {"message": "Demande envoyee. Recuperez le code aupres de l'administration."}


@r.post("/reinitialiser")
def reinitialiser(d: Reinit):
    email = d.email.strip().lower()
    limiter(f"essaiscode:{email}", 5, 900)
    if not d.code or cache("get", f"code:{email}") != d.code:
        erreur("Code incorrect ou expire")
    db.utilisateurs.update_one({"email": email}, {"$set": {"mdp": hacher(d.mdp)}})
    cache("delete", f"code:{email}", f"essais:{email}", f"essaiscode:{email}")
    return session(db.utilisateurs.find_one({"email": email}))


@r.get("/moi")
def moi(u=Depends(utilisateur)):
    return {**js(u), "non_lues": db.notifications.count_documents({"user_id": u["_id"], "lu": False})}


@r.put("/moi")
def modifier_profil(p: Profil, u=Depends(utilisateur)):
    db.utilisateurs.update_one({"_id": u["_id"]}, {"$set": {**p.model_dump(), "profil_complet": True}})
    graphe("MERGE (e:Etudiant {id:$id}) SET e.nom=$nom", id=str(u["_id"]), nom=p.nom)
    return moi(db.utilisateurs.find_one({"_id": u["_id"]}))


class Mdp(BaseModel):
    ancien: str
    nouveau: str = Field(min_length=6, max_length=100)


@r.put("/moi/mot-de-passe")
def changer_mdp(d: Mdp, u=Depends(utilisateur)):
    if not verifier(d.ancien, u["mdp"]):
        erreur("Ancien mot de passe incorrect")
    db.utilisateurs.update_one({"_id": u["_id"]}, {"$set": {"mdp": hacher(d.nouveau)}})
    return session(db.utilisateurs.find_one({"_id": u["_id"]}))


@r.post("/moi/lieux")
def ajouter_lieu(l: Lieu, u=Depends(etudiant)):
    db.utilisateurs.update_one({"_id": u["_id"]}, {"$pull": {"lieux": {"nom": l.nom}}})
    db.utilisateurs.update_one({"_id": u["_id"]}, {"$push": {"lieux": l.model_dump()}})
    return {"ok": True}


@r.delete("/moi/lieux/{nom}")
def supprimer_lieu(nom: str, u=Depends(etudiant)):
    db.utilisateurs.update_one({"_id": u["_id"]}, {"$pull": {"lieux": {"nom": nom}}})
    return {"ok": True}


@r.post("/moi/conducteur")
def devenir_conducteur(v: Vehicule, u=Depends(etudiant)):
    if not u.get("profil_complet"):
        erreur("Completez d'abord votre profil")
    if u["role"] == "conducteur":
        db.utilisateurs.update_one({"_id": u["_id"]}, {"$set": {"vehicule": v.model_dump()}})
        return {"message": "Vehicule mis a jour"}
    db.utilisateurs.update_one({"_id": u["_id"]}, {"$set": {
        "demande": {**v.model_dump(), "statut": "en_attente", "date": maintenant()}}})
    for a in db.utilisateurs.find({"role": "admin"}):
        notifier(a["_id"], "Demande conducteur", f"{u['nom']} veut devenir conducteur", "admin/demandes")
    return {"message": "Demande envoyee a l'administration"}


@r.get("/etudiants/{ident}")
def voir_etudiant(ident: str, u=Depends(utilisateur)):
    from .core import trouver
    autre = trouver("utilisateurs", ident)
    avis = db.avis.find({"cible_id": autre["_id"]}).sort("date", -1).limit(10)
    communs = graphe("MATCH (:Etudiant {id:$moi})-[:A_VOYAGE_AVEC]-(c:Etudiant)-[:A_VOYAGE_AVEC]-(:Etudiant {id:$lui}) "
                     "RETURN DISTINCT c.nom AS nom LIMIT 5", moi=str(u["_id"]), lui=ident)
    return {**public(autre), "avis": js(list(avis)), "connaissances": [c["nom"] for c in communs]}


@r.get("/suggestions")
def suggestions(u=Depends(etudiant)):
    """Neo4j : etudiants avec qui mes partenaires de trajet ont deja voyage."""
    return graphe("MATCH (moi:Etudiant {id:$id})-[:A_VOYAGE_AVEC]-(ami)-[:A_VOYAGE_AVEC]-(s:Etudiant) "
                  "WHERE s <> moi AND NOT (moi)-[:A_VOYAGE_AVEC]-(s) "
                  "RETURN s.id AS id, s.nom AS nom, count(DISTINCT ami) AS communs ORDER BY communs DESC LIMIT 5",
                  id=str(u["_id"]))


@r.get("/portefeuille")
def portefeuille(u=Depends(etudiant)):
    return {"solde": u.get("solde", 0),
            "transactions": js(list(db.transactions.find({"user_id": u["_id"]}).sort("date", -1).limit(50))),
            "recharges": js(list(db.recharges.find({"user_id": u["_id"]}).sort("date", -1).limit(10)))}


class Recharge(BaseModel):
    montant: int = Field(ge=10, le=1000)


@r.post("/portefeuille/recharge")
def recharger(d: Recharge, u=Depends(etudiant)):
    if db.recharges.find_one({"user_id": u["_id"], "statut": "en_attente"}):
        erreur("Vous avez deja une recharge en attente")
    db.recharges.insert_one({"user_id": u["_id"], "montant": d.montant, "statut": "en_attente", "date": maintenant()})
    for a in db.utilisateurs.find({"role": "admin"}):
        notifier(a["_id"], "Recharge demandee", f"{u.get('nom') or u['email']} : {d.montant} DH", "admin/recharges")
    return {"message": "Demande envoyee. Payez a l'administration pour la valider."}


@r.get("/notifications")
def notifications(u=Depends(utilisateur)):
    liste = js(list(db.notifications.find({"user_id": u["_id"]}).sort("date", -1).limit(60)))
    db.notifications.update_many({"user_id": u["_id"], "lu": False}, {"$set": {"lu": True}})
    return liste


@r.delete("/notifications")
def vider_notifications(u=Depends(utilisateur)):
    db.notifications.delete_many({"user_id": u["_id"]})
    return {"ok": True}
