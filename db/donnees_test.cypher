// Neo4j : graphe de confiance entre etudiants (memes identifiants que MongoDB)
CREATE CONSTRAINT etudiant_id IF NOT EXISTS FOR (e:Etudiant) REQUIRE e.id IS UNIQUE;
MERGE (y:Etudiant {id:'660000000000000000000001'}) SET y.nom='Yassine Test';
MERGE (s:Etudiant {id:'660000000000000000000002'}) SET s.nom='Salma Test';
MERGE (o:Etudiant {id:'660000000000000000000003'}) SET o.nom='Omar Test';
MERGE (n:Etudiant {id:'660000000000000000000004'}) SET n.nom='Nada Test';
MATCH (p:Etudiant {nom:'Omar Test'}), (c:Etudiant {nom:'Yassine Test'}) MERGE (p)-[r:A_VOYAGE_AVEC]->(c) SET r.nb=4;
MATCH (p:Etudiant {nom:'Omar Test'}), (c:Etudiant {nom:'Salma Test'}) MERGE (p)-[r:A_VOYAGE_AVEC]->(c) SET r.nb=1;
MATCH (p:Etudiant {nom:'Nada Test'}), (c:Etudiant {nom:'Salma Test'}) MERGE (p)-[r:A_VOYAGE_AVEC]->(c) SET r.nb=2;
