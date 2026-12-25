// Espace administrateur.
const ONGLETS = { stats: 'Tableau de bord', demandes: 'Demandes conducteur', utilisateurs: 'Étudiants', trajets: 'Trajets', annonces: 'Annonces',
  recharges: 'Recharges', signalements: 'Signalements', codes: 'Codes', campus: 'Campus', annonce: 'Annonce' };

const act = (texte, chemin, style = '', methode = 'POST') => html`<button class="btn petit ${style}" data-act="${chemin}" data-m="${methode}">${texte}</button>`;

const VUES = {
  stats: d => html`<div class="stats">${Object.entries(d).filter(([, v]) => typeof v === 'number').map(([k, v]) => html`<div class="carte"><span class="gris">${k}</span><b>${v}</b></div>`)}</div>
    <div class="carte"><h3>Bases de données</h3><div>${Object.entries(d.services).map(([k, ok]) => html`<span class="puce ${ok ? 'ok' : 'non'}">${k} : ${ok ? 'connectée' : 'hors ligne'}</span> `)}</div></div>
    <div class="carte"><h3>Destinations populaires</h3>${d.destinations.map(x => html`<div class="ligne"><span>${x.nom}</span><b class="fixe">${x.n}</b></div>`)}</div>
    <div class="carte"><h3>Binômes les plus fréquents (Neo4j)</h3>${d.duos.map(x => html`<div class="ligne"><span>${x.passager} → ${x.conducteur}</span><b class="fixe">${x.nb}×</b></div>`)}</div>`,
  demandes: d => d.map(u => html`<div class="carte"><div class="ligne">${avatar(u)}<div><b>${u.nom}</b><div class="gris">${u.email} · ${u.telephone}</div></div></div>
    <p>${u.demande.marque} ${u.demande.modele} ${u.demande.couleur} · ${u.demande.immatriculation} · ${u.demande.places} places<br>Permis : ${u.demande.permis}</p>
    <div class="ligne">${act('Accepter', `/admin/demandes/${u.id}/accepter`)}${act('Refuser', `/admin/demandes/${u.id}/refuser`, 'rouge')}</div></div>`),
  utilisateurs: d => d.map(u => html`<div class="carte"><div class="ligne"><div><b>${u.nom || '(profil incomplet)'}</b><div class="gris">${u.email} · ${u.telephone || ''} · solde ${u.solde} DH</div></div>
    <span class="fixe"><span class="puce">${u.role}</span> ${!u.actif && html`<span class="puce non">bloqué</span>`}</span></div>
    <div class="ligne">${u.actif ? act('Bloquer', `/admin/utilisateurs/${u.id}/bloquer`, 'rouge') : act('Débloquer', `/admin/utilisateurs/${u.id}/debloquer`)}
    ${u.role === 'conducteur' && act('Retirer conducteur', `/admin/utilisateurs/${u.id}/retirer-conducteur`, 'clair')}</div></div>`),
  trajets: d => d.map(t => html`<div class="carte"><div class="ligne"><b>${t.conducteur}</b><span class="fixe">${puce(t.statut)}</span></div>
    <div class="route"><span>${t.depart.nom}</span><span>${t.arrivee.nom}</span></div>
    <div class="gris">${dateFr(t.date_depart)} · ${t.prix} DH · ${t.reservations} réservation(s)</div>
    ${['ouvert', 'en_cours'].includes(t.statut) && act('Annuler ce trajet', `/admin/trajets/${t.id}/annuler`, 'rouge')}</div>`),
  annonces: d => d.map(a => html`<div class="carte"><div class="ligne"><b>${a.passager.nom} · ${a.prix} DH</b><span class="fixe">${puce(a.statut)}</span></div>
    <div class="route"><span>${a.depart.nom}</span><span>${a.arrivee.nom}</span></div><div class="gris">${dateFr(a.date_depart)} · ${a.places} place(s)</div>
    ${a.statut === 'ouverte' && act('Retirer cette annonce', `/admin/annonces/${a.id}/annuler`, 'rouge')}</div>`),
  recharges: d => d.map(r => html`<div class="carte"><b>${r.etudiant} : ${r.montant} DH</b><div class="gris">${dateFr(r.date)}</div>
    <div class="ligne">${act('Valider (payé)', `/admin/recharges/${r.id}/accepter`)}${act('Refuser', `/admin/recharges/${r.id}/refuser`, 'rouge')}</div></div>`),
  signalements: d => d.map(s => html`<div class="carte"><div class="ligne"><b>${s.auteur}${s.cible && ' → ' + s.cible}</b><span class="fixe puce">${s.statut}</span></div><p>${s.motif}</p>
    ${s.reponse ? html`<p class="gris">Réponse : ${s.reponse}</p>` : html`<form data-rep="${s.id}"><input name="reponse" placeholder="Votre réponse" required minlength="2"><button class="btn petit">Répondre</button></form>`}</div>`),
  codes: d => html`<p class="gris">Remettez le code à l’étudiant après avoir vérifié son identité.</p>${d.map(c => html`<div class="carte"><b>${c.email}</b><h1>${c.code}</h1><span class="gris">expire dans ${Math.ceil(c.expire_dans / 60)} min</span></div>`)}`,
  campus: d => html`<div class="mini" id="mini"></div><p class="gris">Touchez la carte pour remplir la position.</p>
    <form id="nouveau" class="carte"><input type="hidden" name="id"><input name="nom" placeholder="Nom (EMSI …)" required><input name="adresse" placeholder="Adresse" required>
    <div class="ligne"><input name="lat" type="number" step="any" placeholder="Latitude" required><input name="lon" type="number" step="any" placeholder="Longitude" required></div><button class="btn">Enregistrer</button></form>
    ${d.map((c, i) => html`<div class="carte"><div class="ligne"><div><b>🏫 ${c.nom}</b><div class="gris">${c.adresse}</div></div>
      <button class="btn petit clair fixe" data-mod="${i}">Modifier</button><span class="fixe">${act('Supprimer', `/admin/campus/${c.id}`, 'rouge', 'DELETE')}</span></div></div>`)}`,
  annonce: () => html`<form id="annonce"><input name="titre" placeholder="Titre" required minlength="3" maxlength="60"><textarea name="texte" placeholder="Message à tous les étudiants" required minlength="3" maxlength="300"></textarea><button class="btn">Envoyer</button></form>`,
};

routes.admin = async (onglet, v) => {
  onglet = VUES[onglet] ? onglet : 'stats';
  const q = sessionStorage.getItem('q') || '';
  const data = onglet === 'annonce' ? [] : onglet === 'campus' ? await chargerCampus()
    : await api(`/admin/${onglet}${onglet === 'utilisateurs' ? '?q=' + encodeURIComponent(q) : ''}`);
  if (v !== version) return;
  ecran(html`<div class="page"><div class="entete"><h2>🛡️ Administration</h2>${cloche()}<button class="ico" id="mdp" aria-label="Mot de passe">🔒</button><button class="ico" id="sortir" aria-label="Déconnexion">⏻</button></div>
    <div class="chips">${Object.entries(ONGLETS).map(([k, n]) => html`<button class="chip ${k === onglet && 'actif'}" data-aller="admin/${k}">${n}</button>`)}</div>
    ${onglet === 'utilisateurs' && html`<form id="filtre" class="ligne" style="flex-direction:row"><input name="q" placeholder="Nom ou email" value="${q}"><button class="btn petit fixe">Filtrer</button></form>`}
    ${VUES[onglet](data)}
    ${Array.isArray(data) && !data.length && !['annonce', 'campus'].includes(onglet) && vide('✅', 'Rien à afficher.')}</div>`, { large: true });
  surClic('#sortir', deconnexion);
  surClic('#mdp', changerMdp);
  surClic('[data-act]', b => confirmer(`${b.textContent} : confirmer ?`, async () => { await api(b.dataset.act, null, b.dataset.m); toast('C’est fait'); afficher(); }));
  $$('[data-rep]').forEach(f => f.onsubmit = e => { e.preventDefault(); faire($('button', f), async () => { await api('/admin/signalements/' + f.dataset.rep, Object.fromEntries(new FormData(f))); afficher(); }); });
  if ($('#filtre')) surEnvoi('#filtre', d => { sessionStorage.setItem('q', d.q); afficher(); });
  if ($('#annonce')) surEnvoi('#annonce', async (d, f) => { toast((await api('/admin/annonce', d)).message); f.reset(); });
  if (onglet === 'campus') {
    const carte = creerCarte('mini'), f = $('#nouveau');
    let m;
    const placer = (lat, lon) => { f.lat.value = lat.toFixed(5); f.lon.value = lon.toFixed(5); m?.remove(); m = L.marker([lat, lon], { icon: icone('📍') }).addTo(carte); };
    carte.on('click', e => placer(e.latlng.lat, e.latlng.lng));
    surClic('[data-mod]', b => { const c = data[b.dataset.mod], [lat, lon] = ll(c); f.elements.id.value = c.id; f.nom.value = c.nom; f.adresse.value = c.adresse; placer(lat, lon); carte.setView([lat, lon], 16); scrollTo(0, 0); });
    surEnvoi('#nouveau', async ({ id, ...d }) => { await api('/admin/campus' + (id ? '/' + id : ''), { ...d, lat: +d.lat, lon: +d.lon }, id ? 'PUT' : 'POST'); toast('Campus enregistré'); afficher(); });
  }
};
