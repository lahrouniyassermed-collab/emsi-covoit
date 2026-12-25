// B1. Binomes les plus frequents
MATCH (p:Etudiant)-[r:A_VOYAGE_AVEC]->(c:Etudiant)
RETURN p.nom AS passager, c.nom AS conducteur, r.nb AS nb ORDER BY nb DESC LIMIT 5;

// B2. Etudiants a suggerer a Nada (contacts de ses contacts)
MATCH (moi:Etudiant {nom:'Nada Test'})-[:A_VOYAGE_AVEC]-(ami)-[:A_VOYAGE_AVEC]-(s:Etudiant)
WHERE s <> moi AND NOT (moi)-[:A_VOYAGE_AVEC]-(s)
RETURN s.nom AS suggestion, count(DISTINCT ami) AS communs ORDER BY communs DESC;

// B3. Conducteurs de confiance (a 1 ou 2 liens)
MATCH (:Etudiant {nom:'Nada Test'})-[:A_VOYAGE_AVEC*1..2]-(e:Etudiant) RETURN DISTINCT e.nom;

// B4. Meilleures notes recues
MATCH ()-[r:A_NOTE]->(c:Etudiant) RETURN c.nom, round(avg(r.note), 1) AS moyenne, count(r) AS avis ORDER BY moyenne DESC;

// B5. Plus court chemin entre deux etudiants
MATCH p = shortestPath((:Etudiant {nom:'Nada Test'})-[:A_VOYAGE_AVEC*]-(:Etudiant {nom:'Yassine Test'}))
RETURN [n IN nodes(p) | n.nom] AS chemin;
