"""Connexions aux 3 bases. MongoDB est obligatoire ; Redis et Neo4j sont des
complements : s'ils sont indisponibles, l'application continue de fonctionner."""
import logging, os
import redis
from neo4j import GraphDatabase
from pymongo import MongoClient, GEOSPHERE

log = logging.getLogger("covoit")
def env(*suffixes):
    """Premiere variable non vide portant l'un de ces noms, avec ou sans prefixe Vercel."""
    return next((v for s in suffixes for k, v in sorted(os.environ.items()) if k.endswith(s) and v), None)


mongo = MongoClient(env("MONGO_URI", "MONGODB_URI") or "mongodb://localhost:27017", tz_aware=True,
                    serverSelectionTimeoutMS=6000)
db = mongo[os.getenv("MONGO_DB") or "emsi_covoit"]

_redis = redis.from_url(env("REDIS_URL", "KV_URL") or "redis://localhost:6379/0", decode_responses=True,
                        socket_timeout=3, socket_connect_timeout=3)
_neo = None


def cache(commande, *args, defaut=None, **kw):
    """cache('setex', cle, duree, valeur) : execute une commande Redis sans jamais casser la requete."""
    try:
        return getattr(_redis, commande)(*args, **kw)
    except redis.RedisError as e:
        log.warning("redis %s : %s", commande, e)
        return defaut


def graphe(requete, **params):
    """Execute une requete Cypher et renvoie une liste de dictionnaires ([] si Neo4j est absent)."""
    global _neo
    uri = os.getenv("NEO4J_URI")
    if not uri:
        return []
    try:
        if _neo is None:
            _neo = GraphDatabase.driver(uri, auth=(os.getenv("NEO4J_USER") or "neo4j", os.getenv("NEO4J_PASSWORD", "")),
                                        connection_timeout=4, max_transaction_retry_time=4)
        res = _neo.execute_query(requete, parameters_=params, database_=os.getenv("NEO4J_DATABASE") or None)
        return [r.data() for r in res.records]
    except Exception as e:
        log.warning("neo4j : %s", e)
        return []


# Campus EMSI de Rabat (coordonnees relevees sur OpenStreetMap, certaines approximatives)
CAMPUS = [
    ("agdal1", "EMSI Agdal 1", "Imm. 52, av. Omar Ben Khattab", -6.8465, 34.0040),
    ("agdal2", "EMSI Agdal 2", "Angle av. Oqbah, Agdal", -6.8457, 34.0062),
    ("souissi", "EMSI Souissi", "Angle rues Zerhoun et Ejoukak, Souissi", -6.8375, 33.9677),
    ("centre1", "EMSI Centre 1", "49, rue Patrice Lumumba", -6.8290, 34.0090),
    ("centre2", "EMSI Centre 2", "Rue Moulay Abdalhafid, Hassan", -6.8293, 34.0159),
    ("bouregreg", "EMSI Bouregreg", "13 bis, rue Abdelmoumen", -6.8292, 34.0232),
    ("hassan", "EMSI Hassan", "Angle av. Abou Inane et rue Haj Mohamed Rifai", -6.8324, 34.0173),
]


def point(lon, lat):
    return {"type": "Point", "coordinates": [lon, lat]}


_pret = False


def initialiser():
    """Index, campus et compte admin, crees une seule fois au premier appel."""
    global _pret
    if _pret:
        return
    from .core import hacher, maintenant
    db.utilisateurs.create_index("email", unique=True)
    db.trajets.create_index([("depart.geo", GEOSPHERE)])
    db.trajets.create_index([("statut", 1), ("date_depart", 1)])
    db.reservations.create_index([("trajet_id", 1), ("passager_id", 1)])
    db.messages.create_index([("reservation_id", 1), ("date", 1)])
    db.notifications.create_index([("user_id", 1), ("date", -1)])
    if not db.campus.count_documents({}):
        for cid, nom, adresse, lon, lat in CAMPUS:
            db.campus.update_one({"_id": cid}, {"$set": {"nom": nom, "adresse": adresse, "geo": point(lon, lat)}},
                                 upsert=True)
            graphe("MERGE (c:Campus {id:$id}) SET c.nom=$nom", id=cid, nom=nom)
    email, mdp = os.getenv("ADMIN_EMAIL"), os.getenv("ADMIN_PASSWORD")
    if email and mdp:
        db.utilisateurs.update_one({"email": email.lower()}, {"$setOnInsert": {
            "email": email.lower(), "mdp": hacher(mdp), "role": "admin", "nom": "Administrateur",
            "actif": True, "solde": 0, "profil_complet": True, "cree_le": maintenant()}}, upsert=True)
    _pret = True
