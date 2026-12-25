"""Outils partages : mots de passe, jetons, droits, conversion JSON, notifications."""
import hashlib, hmac, os, secrets
from datetime import datetime, timedelta, timezone
import jwt
from bson import ObjectId
from fastapi import Depends, Header, HTTPException
from .db import db

SECRET = os.getenv("JWT_SECRET") or "secret-de-developpement-a-remplacer-en-production"
if os.getenv("VERCEL") and not os.getenv("JWT_SECRET"):
    raise RuntimeError("JWT_SECRET obligatoire en production")


def maintenant():
    return datetime.now(timezone.utc)


def erreur(message, code=400):
    raise HTTPException(code, message)


def hacher(mdp, sel=None):
    sel = sel or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", mdp.encode(), sel.encode(), 200_000).hex()
    return f"{sel}${h}"


def verifier(mdp, hache):
    return hmac.compare_digest(hacher(mdp, hache.split("$")[0]), hache)


def jeton(user):
    return jwt.encode({"sub": str(user["_id"]), "v": user["mdp"][:8], "exp": maintenant() + timedelta(days=7)},
                      SECRET, algorithm="HS256")


def oid(valeur):
    if not ObjectId.is_valid(valeur):
        erreur("Identifiant invalide", 404)
    return ObjectId(valeur)


def trouver(collection, ident):
    doc = db[collection].find_one({"_id": oid(ident)})
    if not doc:
        erreur("Introuvable", 404)
    return doc


def utilisateur(authorization: str = Header(default="")):
    try:
        p = jwt.decode(authorization.removeprefix("Bearer "), SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        erreur("Veuillez vous reconnecter", 401)
    u = db.utilisateurs.find_one({"_id": ObjectId(p["sub"])})
    if not u or u["mdp"][:8] != p["v"]:  # mot de passe change => anciens jetons refuses
        erreur("Veuillez vous reconnecter", 401)
    if not u.get("actif", True):
        erreur("Compte bloque par l'administrateur", 403)
    return u


def admin(u=Depends(utilisateur)):
    if u["role"] != "admin":
        erreur("Reserve a l'administrateur", 403)
    return u


def etudiant(u=Depends(utilisateur)):
    if u["role"] == "admin":
        erreur("Reserve aux etudiants", 403)
    return u


def js(x):
    """Document Mongo -> JSON (ObjectId et dates en texte, _id renomme en id)."""
    if isinstance(x, dict):
        return {("id" if k == "_id" else k): js(v) for k, v in x.items() if k != "mdp"}
    if isinstance(x, list):
        return [js(v) for v in x]
    if isinstance(x, ObjectId):
        return str(x)
    if isinstance(x, datetime):
        return x.isoformat()
    return x


def notifier(user_id, titre, texte, lien=""):
    db.notifications.insert_one({"user_id": user_id, "titre": titre, "texte": texte, "lien": lien,
                                 "lu": False, "date": maintenant()})


def mouvement(user_id, montant, libelle):
    """Credite (montant>0) ou debite le portefeuille. Le debit est refuse si le solde est insuffisant."""
    filtre = {"_id": user_id}
    if montant < 0:
        filtre["solde"] = {"$gte": -montant}
    if not db.utilisateurs.update_one(filtre, {"$inc": {"solde": montant}}).modified_count:
        erreur("Solde insuffisant dans votre portefeuille")
    db.transactions.insert_one({"user_id": user_id, "montant": montant, "libelle": libelle, "date": maintenant()})


def public(u):
    """Ce qu'un autre etudiant a le droit de voir."""
    return {"id": str(u["_id"]), "nom": u.get("nom", ""), "photo": u.get("photo", ""), "genre": u.get("genre", ""),
            "note": round(u["note_total"] / u["note_nb"], 1) if u.get("note_nb") else None,
            "nb_avis": u.get("note_nb", 0),
            # jamais le permis ni l'immatriculation dans la vue publique
            "vehicule": {k: v for k, v in u["vehicule"].items() if k in ("marque", "modele", "couleur")}
            if u.get("vehicule") else None}
