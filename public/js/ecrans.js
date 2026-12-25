// Recherche, publication, detail d'un trajet, messages, portefeuille, profil, notifications.
const boutonLieu = (cible, libelle) => html`<button type="button" class="faux ${!brouillon[cible] && 'vide'}" data-choisir="${cible}">${cible === 'depart' ? '🟢' : '🏁'} ${brouillon[cible]?.nom || libelle}</button>`;
function activerLieux() {
  brouillon.depuis = false;
  surClic('[data-choisir]', b => { brouillon.depuis = true; brouillon.direct = false; aller('chercher/' + b.dataset.choisir); });
  surClic('#inverser', () => { [brouillon.depart, brouillon.arrivee] = [brouillon.arrivee, brouillon.depart]; afficher(); });
}
const selecteurs = () => html`<div class="ligne"><div style="display:flex;flex-direction:column;gap:10px">${boutonLieu('depart', 'Choisir le départ')}${boutonLieu('arrivee', 'Choisir l’arrivée')}</div><button type="button" class="ico fixe" id="inverser" aria-label="Inverser">⇅</button></div>`;
function lieuxRequis() {
  if (!brouillon.depart || !brouillon.arrivee) throw new Error('Choisissez le départ et l’arrivée');
}

const carteTrajet = t => html`<div class="carte clic" data-aller="trajet/${t.id}">
  <div class="ligne">${avatar(t.conducteur)}<div><b>${t.conducteur.nom}</b><div class="gris">${t.conducteur.note ? `⭐ ${t.conducteur.note} (${t.conducteur.nb_avis})` : 'Nouveau'} · ${t.conducteur.vehicule?.marque} ${t.conducteur.vehicule?.modele}</div></div><h3 class="fixe">${t.prix} DH</h3></div>
  <div class="route"><span>${t.depart.nom}</span><span>${t.arrivee.nom}</span></div>
  <div class="gris">🕒 ${dateFr(t.date_depart)} · ${t.distance_km} km · ${t.places_libres} place(s)</div>
  <div>${puce(t.statut)} ${t.ma_reservation && puce(t.ma_reservation.statut)} ${t.de_confiance && html`<span class="puce ok">🤝 Dans votre réseau</span>`} ${t.femmes_seulement && html`<span class="puce">👩 Entre étudiantes</span>`}</div></div>`;
const vide = (emoji, texte) => html`<div class="centre" style="display:flex;flex-direction:column;gap:14px;margin:30px 0"><div class="bulle">${emoji}</div><p class="gris">${texte}</p></div>`;

routes.rechercher = () => {
  ecran(html`<div class="page">${entete('Trouver un trajet')}
    <form id="f">${selecteurs()}
    <label class="champ">Date (facultatif)<input type="date" name="jour" value="${brouillon.jour}"></label>
    <label class="champ">Distance maximale<select name="rayon">${[1, 3, 5, 10].map(n => html`<option value="${n}" ${(brouillon.rayon || 3) == n && 'selected'}>${n} km</option>`)}</select></label>
    <button class="btn">Rechercher</button></form><div id="res" style="display:flex;flex-direction:column;gap:12px"></div></div>`, { nav: true });
  activerLieux();
  const chercher = async d => {
    lieuxRequis();
    Object.assign(brouillon, d);
    const { depart: a, arrivee: b } = brouillon;
    const res = await api('/trajets/recherche?' + new URLSearchParams({ dlat: a.lat, dlon: a.lon, alat: b.lat, alon: b.lon, ...d }));
    if (!$('#res')) return;
    $('#res').innerHTML = echap(res.length ? html`<h3>${res.length} trajet(s) trouvé(s)</h3>${res.map(carteTrajet)}` : html`${vide('😕', 'Aucun trajet. Publiez une annonce : un conducteur pourra vous choisir.')}<button class="btn clair" data-aller="annoncer">📣 Publier une annonce</button>`);
    surClic('[data-aller]', x => aller(x.dataset.aller), $('#res'));
  };
  surEnvoi('#f', chercher);
  if (brouillon.depart && brouillon.arrivee) faire(null, () => chercher(Object.fromEntries(new FormData($('#f')))));
};

const dansUneHeure = () => new Date(Date.now() + 3600e3 - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16);

routes.annoncer = () => {
  ecran(html`<div class="page">${entete('Publier une annonce')}
    <p class="gris">Indiquez votre besoin : un conducteur pourra vous choisir.</p><form id="f">${selecteurs()}
    <label class="champ">Date et heure<input type="datetime-local" name="date" value="${dansUneHeure()}" required></label>
    <div class="ligne"><label class="champ">Places<input type="number" name="places" min="1" max="4" value="1" required></label>
    <label class="champ">Prix proposé par place (DH)<input type="number" name="prix" min="0" max="200" value="10" required></label></div>
    <label class="champ">Paiement<select name="paiement"><option value="especes">Espèces</option><option value="portefeuille">Portefeuille (${moi.solde} DH)</option></select></label>
    <input name="note" placeholder="Remarque (point de rendez-vous…)" maxlength="200">
    ${moi.genre === 'femme' && html`<label class="case"><input type="checkbox" name="femmes_seulement"> Conductrices uniquement</label>`}
    <button class="btn">Publier l’annonce</button></form>
    <button class="lien" data-aller="annonces">Voir mes annonces</button></div>`, { nav: true });
  activerLieux();
  surEnvoi('#f', async d => {
    lieuxRequis();
    toast((await api('/annonces', { depart: brouillon.depart, arrivee: brouillon.arrivee, date_depart: new Date(d.date).toISOString(),
      places: +d.places, prix: +d.prix, paiement: d.paiement, note: d.note, femmes_seulement: !!d.femmes_seulement })).message);
    brouillon.depart = brouillon.arrivee = null;
    aller('annonces');
  });
};

const carteAnnonce = (a, boutons) => html`<div class="carte">
  <div class="ligne">${avatar(a.passager)}<div><b>${a.passager.nom}</b><div class="gris">🕒 ${dateFr(a.date_depart)}</div></div><h3 class="fixe">${a.prix} DH</h3></div>
  <div class="route"><span>${a.depart.nom}</span><span>${a.arrivee.nom}</span></div>
  <div class="gris">${a.distance_km} km · ${a.places} place(s) · ${a.paiement}${a.note && ' · ' + a.note}</div>
  <div>${puce(a.statut)} ${a.femmes_seulement && html`<span class="puce">👩 Conductrices</span>`}</div>${boutons}</div>`;

routes.annonces = async (_, v) => {
  const d = await api('/annonces'); if (v !== version) return;
  ecran(html`<div class="page">${entete('Annonces')}
    ${moi.role === 'conducteur' && html`<h3>Passagers qui cherchent</h3>${d.ouvertes.length
      ? d.ouvertes.map(a => carteAnnonce(a, html`<button class="btn" data-choisir-annonce="${a.id}">✅ Choisir ce passager</button>`))
      : html`<p class="gris">Aucune annonce pour le moment.</p>`}`}
    <h3>Mes annonces</h3>${d.miennes.length
      ? d.miennes.map(a => carteAnnonce(a, a.statut === 'ouverte' && html`<button class="btn rouge" data-annuler-annonce="${a.id}">Annuler l’annonce</button>`))
      : html`<p class="gris">Vous n’avez pas encore d’annonce.</p>`}
    <button class="btn clair" data-aller="annoncer">📣 Nouvelle annonce</button></div>`, { nav: true });
  surClic('[data-choisir-annonce]', b => confirmer('Prendre ce passager ?', async () => {
    const { trajet_id } = await api(`/annonces/${b.dataset.choisirAnnonce}/choisir`, null, 'POST');
    toast('Passager ajouté à votre trajet'); aller('trajet/' + trajet_id);
  }));
  surClic('[data-annuler-annonce]', b => confirmer('Annuler cette annonce ?', async () => {
    await api(`/annonces/${b.dataset.annulerAnnonce}/annuler`, null, 'POST'); afficher();
  }));
};

routes.disponibles = async (_, v) => {
  const res = await api('/trajets/disponibles'); if (v !== version) return;
  ecran(html`<div class="page">${entete('Trajets disponibles')}${res.length ? res.map(carteTrajet) : vide('🚗', 'Aucun trajet proposé pour le moment.')}</div>`, { nav: true });
};

routes.publier = async () => {
  if (moi.role !== 'conducteur') return aller('conducteur');
  const dans1h = new Date(Date.now() + 3600e3 - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  ecran(html`<div class="page">${entete('Publier un trajet')}<form id="f">${selecteurs()}
    <label class="champ">Date et heure<input type="datetime-local" name="date" value="${dans1h}" required></label>
    <div class="ligne"><label class="champ">Places<input type="number" name="places" min="1" max="${moi.vehicule.places}" value="${moi.vehicule.places}" required></label>
    <label class="champ">Prix par place (DH)<input type="number" name="prix" min="0" max="200" value="10" required></label></div>
    <input name="note" placeholder="Remarque (point de rendez-vous…)" maxlength="200">
    ${moi.genre === 'femme' && html`<label class="case"><input type="checkbox" name="femmes_seulement"> Réservé aux étudiantes</label>`}
    <button class="btn">Publier</button></form></div>`, { nav: true });
  activerLieux();
  surEnvoi('#f', async d => {
    lieuxRequis();
    const { id } = await api('/trajets', { depart: brouillon.depart, arrivee: brouillon.arrivee,
      date_depart: new Date(d.date).toISOString(), places: +d.places, prix: +d.prix, note: d.note, femmes_seulement: !!d.femmes_seulement });
    brouillon.depart = brouillon.arrivee = null;
    toast('Trajet publié'); aller('trajet/' + id);
  });
};

function demanderAvis(resaId) {
  modale(html`<div class="carte"><h2>Votre note</h2><div class="etoiles">${[1, 2, 3, 4, 5].map(n => html`<button type="button" data-n="${n}" class="on">★</button>`)}</div>
    <form id="av"><textarea name="commentaire" placeholder="Commentaire (facultatif)" maxlength="300"></textarea><button class="btn">Envoyer</button></form>
    <button class="lien" id="x">Fermer</button></div>`);
  let note = 5;
  surClic('[data-n]', b => { note = +b.dataset.n; $$('[data-n]').forEach(s => s.classList.toggle('on', s.dataset.n <= note)); });
  surClic('#x', fermerModale);
  surEnvoi('#av', async d => { await api(`/reservations/${resaId}/avis/donner`, { note, ...d }); fermerModale(); toast('Merci pour votre avis'); });
}

function signaler(cibleId) {
  modale(html`<div class="carte"><h2>Signaler</h2><form id="sg"><textarea name="motif" placeholder="Décrivez le problème" required minlength="5" maxlength="500"></textarea><button class="btn">Envoyer</button></form><button class="lien" id="x">Annuler</button></div>`);
  surClic('#x', fermerModale);
  surEnvoi('#sg', async d => { toast((await api('/signalements', { ...d, cible_id: cibleId || '' })).message); fermerModale(); });
}

function confirmer(question, action) {
  modale(html`<div class="carte"><h3>${question}</h3><button class="btn" id="o">Oui, confirmer</button><button class="btn clair" id="n">Non</button></div>`);
  surClic('#n', fermerModale);
  surClic('#o', async () => { await action(); fermerModale(); });
}

async function voirProfil(id) {
  const p = await api('/etudiants/' + id);
  modale(html`<div class="carte"><div class="centre" style="display:flex;flex-direction:column;gap:6px">${avatar(p)}<h2>${p.nom}</h2>
    <p>${p.note ? `⭐ ${p.note} / 5 · ${p.nb_avis} avis` : 'Pas encore d’avis'}</p>
    ${p.connaissances.length > 0 && html`<p class="puce ok">🤝 Connaît : ${p.connaissances.join(', ')}</p>`}</div>
    ${p.avis.map(a => html`<p class="gris">${'★'.repeat(a.note)} ${a.auteur} : ${a.commentaire}</p>`)}
    <button class="btn rouge" id="sig">Signaler</button><button class="btn clair" id="x">Fermer</button></div>`);
  surClic('#x', fermerModale);
  surClic('#sig', () => signaler(id));
}

routes.trajet = async (id, v) => {
  await chargerCampus();
  const t = await api('/trajets/' + id); if (v !== version) return;
  const r = t.ma_reservation, c = t.conducteur, active = r && ['en_attente', 'acceptee'].includes(r.statut);
  const action = (texte, chemin, style = '', question = '') => html`<button class="btn ${style}" data-do="${chemin}" data-q="${question}">${texte}</button>`;
  ecran(html`<div class="page">${entete('Détail du trajet', puce(t.statut))}
    <div class="mini" id="mini"></div>
    <div class="carte"><div class="route"><span>${t.depart.nom}</span><span>${t.arrivee.nom}</span></div>
      <div class="gris">🕒 ${dateFr(t.date_depart)} · ${t.distance_km} km · ${t.places_libres}/${t.places} places libres · <b>${t.prix} DH</b></div>
      ${t.note && html`<p>📝 ${t.note}</p>`}
      <a class="lien" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=${ll(t.depart).join(',')}&destination=${ll(t.arrivee).join(',')}">🧭 Itinéraire GPS</a></div>
    <div class="carte clic" id="cond"><div class="ligne">${avatar(c)}<div><b>${c.nom}</b><div class="gris">${c.note ? '⭐ ' + c.note : 'Nouveau'} · ${c.vehicule?.marque} ${c.vehicule?.modele} ${c.vehicule?.couleur}<br>${(active || t.est_conducteur) && c.vehicule?.immatriculation}</div></div><span class="fixe">›</span></div></div>

    ${t.est_conducteur ? html`
      <h3>Passagers</h3>
      ${t.reservations.length ? t.reservations.map(x => html`<div class="carte">
        <div class="ligne clic" data-profil="${x.passager.id}">${avatar(x.passager)}<div><b>${x.passager.nom}</b><div class="gris">${x.places} place(s) · ${x.montant} DH · ${x.paiement}</div></div><span class="fixe">${puce(x.statut)}</span></div>
        ${['en_attente', 'acceptee', 'terminee'].includes(x.statut) && html`<div class="ligne">
          ${x.statut === 'en_attente' && html`<button class="btn petit" data-do="/reservations/${x.id}/accepter">Accepter</button>`}
          ${x.statut !== 'terminee' && t.statut === 'ouvert' && html`<button class="btn petit rouge" data-do="/reservations/${x.id}/refuser">Refuser</button>`}
          ${x.statut === 'terminee' && html`<button class="btn petit" data-avis="${x.id}">⭐ Noter</button>`}
          <button class="btn petit clair" data-aller="chat/${x.id}">💬 Message</button></div>`}</div>`) : html`<p class="gris">Aucune demande pour le moment.</p>`}
      <div class="bas">${t.statut === 'ouvert' && action('▶️ Démarrer le trajet', `/trajets/${id}/demarrer`, '', 'Démarrer ? Les demandes en attente seront refusées.')}
        ${t.statut === 'en_cours' && action('🏁 Terminer le trajet', `/trajets/${id}/terminer`, '', 'Confirmer la fin du trajet ?')}
        ${['ouvert', 'en_cours'].includes(t.statut) && action('Annuler le trajet', `/trajets/${id}/annuler`, 'rouge', 'Annuler ce trajet ?')}</div>`
    : html`
      ${r && html`<div class="carte"><div class="ligne"><b>Ma réservation : ${r.places} place(s), ${r.montant} DH</b><span class="fixe">${puce(r.statut)}</span></div></div>`}
      <div class="bas">
        ${!active && r?.statut !== 'terminee' && t.statut === 'ouvert' && t.places_libres > 0 && html`<form id="resa">
          <div class="ligne"><label class="champ">Places<select name="places">${Array.from({ length: t.places_libres }, (_, i) => html`<option>${i + 1}</option>`)}</select></label>
          <label class="champ">Paiement<select name="paiement"><option value="especes">Espèces</option><option value="portefeuille">Portefeuille (${moi.solde} DH)</option></select></label></div>
          <button class="btn">Réserver</button></form>`}
        ${r && ['en_attente', 'acceptee', 'terminee'].includes(r.statut) && html`<button class="btn clair" data-aller="chat/${r.id}">💬 Contacter le conducteur</button>`}
        ${r?.statut === 'terminee' && html`<button class="btn" data-avis="${r.id}">⭐ Noter le conducteur</button>`}
        ${active && t.statut === 'ouvert' && action('Annuler ma réservation', `/reservations/${r.id}/annuler`, 'rouge', 'Annuler votre réservation ?')}
      </div>`}
  </div>`);
  const carte = creerCarte('mini');
  tracer(carte, ll(t.depart), ll(t.arrivee), v);
  if (t.position) L.marker(t.position, { icon: icone('🚕') }).addTo(carte).bindTooltip('Conducteur');
  if (t.statut === 'en_cours' && !t.est_conducteur) {
    const m = setInterval(() => !document.hidden && !$('#modal').innerHTML && afficher(), 20000);
    auQuitter(() => clearInterval(m));
  }
  surClic('#cond', () => voirProfil(c.id));
  surClic('[data-profil]', b => voirProfil(b.dataset.profil));
  surClic('[data-avis]', b => demanderAvis(b.dataset.avis));
  surClic('[data-do]', b => {
    const go = async () => { await api(b.dataset.do, null, 'POST'); toast('C’est fait'); afficher(); };
    return b.dataset.q ? confirmer(b.dataset.q, go) : go();
  });
  if ($('#resa')) surEnvoi('#resa', async d => { await api(`/trajets/${id}/reserver`, { places: +d.places, paiement: d.paiement }); toast('Demande envoyée au conducteur'); afficher(); });
};

routes.trajets = async (onglet, v) => {
  const d = await api('/mes-trajets'); if (v !== version) return;
  const actif = onglet || (moi.role === 'conducteur' ? 'conducteur' : 'passager');
  ecran(html`<div class="page"><h2>Mes trajets</h2>
    <div class="chips"><button class="chip ${actif === 'passager' && 'actif'}" data-aller="trajets/passager">Passager</button>
    <button class="chip ${actif === 'conducteur' && 'actif'}" data-aller="trajets/conducteur">Conducteur</button></div>
    ${d[actif]?.length ? d[actif].map(carteTrajet) : vide('🧾', 'Aucun trajet ici.')}</div>`, { nav: true });
};

routes.messages = async (_, v) => {
  const liste = await api('/conversations'); if (v !== version) return;
  ecran(html`<div class="page"><h2>Messages</h2>${liste.length ? liste.map(c => html`<div class="resultat" data-aller="chat/${c.id}">${avatar(c.autre)}
    <div><b>${c.autre.nom}</b><span class="gris">${c.trajet}<br>${c.dernier?.texte || 'Démarrer la conversation'}</span></div></div>`)
    : vide('💬', 'Les conversations apparaissent après une réservation.')}</div>`, { nav: true });
};

routes.chat = async (id, v) => {
  const c = await api('/conversations/' + id); if (v !== version) return;
  ecran(html`<div class="page">${entete(c.autre.nom, html`<button class="ico" data-aller="trajet/${c.trajet_id}" aria-label="Voir le trajet">🚗</button>`)}
    <div id="fil" style="display:flex;flex-direction:column;gap:8px;padding-bottom:20px"></div>
    <form id="f" style="position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:430px;flex-direction:row;background:#fff;padding:10px">
    <input name="texte" placeholder="Votre message…" required maxlength="500" autocomplete="off"><button class="btn petit">Envoyer</button></form></div>`);
  let nb = -1;
  const peindre = messages => {
    if (!$('#fil') || messages.length === nb) return;
    nb = messages.length;
    $('#fil').innerHTML = echap(messages.map(m => html`<div class="msg ${m.moi && 'moi'}">${m.texte}<small>${dateFr(m.date)}</small></div>`));
    scrollTo(0, document.body.scrollHeight);
  };
  peindre(c.messages);
  const recharger = async () => { const x = await api('/conversations/' + id); if (v === version) peindre(x.messages); };
  const m = setInterval(() => !document.hidden && recharger().catch(() => {}), 4000);
  auQuitter(() => clearInterval(m));
  surEnvoi('#f', async (d, f) => { await api('/conversations/' + id, d); f.reset(); await recharger(); });
};

routes.portefeuille = async (_, v) => {
  const p = await api('/portefeuille'); if (v !== version) return;
  ecran(html`<div class="page"><h2>Portefeuille</h2>
    <div class="carte" style="background:var(--j)"><span>Solde disponible</span><h1>${p.solde} DH</h1></div>
    <form id="f" class="ligne" style="flex-direction:row"><input type="number" name="montant" min="10" max="1000" placeholder="Montant (DH)" required><button class="btn petit fixe">Recharger</button></form>
    <p class="gris">La recharge est validée par l’administration après paiement sur place.</p>
    ${p.recharges.filter(r => r.statut !== 'acceptee').map(r => html`<div class="ligne"><span>Recharge ${r.montant} DH</span><span class="fixe">${puce(r.statut)}</span></div>`)}
    <h3>Historique</h3>${p.transactions.length ? p.transactions.map(t => html`<div class="resultat"><span class="rond">${t.montant > 0 ? '⬇️' : '⬆️'}</span><div><b>${t.libelle}</b><span class="gris">${dateFr(t.date)}</span></div><b style="color:var(--${t.montant > 0 ? 'v' : 'r'})">${t.montant > 0 ? '+' : ''}${t.montant} DH</b></div>`) : html`<p class="gris">Aucune opération.</p>`}
  </div>`, { nav: true });
  surEnvoi('#f', async d => { toast((await api('/portefeuille/recharge', { montant: +d.montant })).message); afficher(); });
};

routes.profil = async (_, v) => {
  const sugg = await api('/suggestions'); if (v !== version) return;
  const lieux = moi.lieux || [];
  ecran(html`<div class="page"><h2>Mon profil</h2>
    <div class="centre" style="display:flex;flex-direction:column;gap:4px">${avatar(moi)}<h3>${moi.nom}</h3><span class="gris">${moi.email}</span>
    <span class="puce">${moi.role === 'conducteur' ? '🚘 Conducteur' : '🎓 Passager'} ${moi.note_nb ? `· ⭐ ${(moi.note_total / moi.note_nb).toFixed(1)}` : ''}</span></div>
    <button class="faux" data-aller="profil-edition">✏️ Modifier mes informations</button>
    <button class="faux" data-aller="conducteur">🚘 ${moi.role === 'conducteur' ? 'Mon véhicule' : 'Devenir conducteur'}</button>
    <button class="faux" data-aller="annonces">📣 ${moi.role === 'conducteur' ? 'Annonces' : 'Mes annonces'}</button>
    <button class="faux" data-aller="notifications">🔔 Notifications</button>
    <button class="faux" id="mdp">🔒 Changer le mot de passe</button>
    <button class="faux" id="loc">📍 Localisation : ${localStorage.getItem('localisation') === 'oui' ? 'activée' : 'désactivée'}</button>
    <button class="faux" id="sig">🚩 Signaler un problème</button>
    <div class="ligne"><h3>Mes lieux</h3><button class="lien fixe" id="ajout">+ Ajouter</button></div>
    ${lieux.map((l, i) => html`<div class="ligne"><div><b>📍 ${l.nom}</b><div class="gris">${l.adresse}</div></div><button class="ico fixe" data-suppr="${i}" aria-label="Supprimer">🗑️</button></div>`)}
    ${sugg.length > 0 && html`<h3>Étudiants à découvrir</h3>${sugg.map(s => html`<div class="resultat" data-profil="${s.id}"><span class="rond">🤝</span><div><b>${s.nom}</b><span class="gris">${s.communs} contact(s) en commun</span></div></div>`)}`}
    <button class="btn rouge" id="sortir">Se déconnecter</button></div>`, { nav: true });
  surClic('#sortir', deconnexion);
  surClic('#sig', () => signaler());
  surClic('#ajout', () => { brouillon.depuis = true; brouillon.direct = false; aller('chercher/favori'); });
  surClic('[data-suppr]', async b => { await api('/moi/lieux/' + encodeURIComponent(lieux[b.dataset.suppr].nom), null, 'DELETE'); afficher(); });
  surClic('[data-profil]', b => voirProfil(b.dataset.profil));
  surClic('#loc', async () => {
    if (localStorage.getItem('localisation') === 'oui') localStorage.setItem('localisation', 'non');
    else { await maPosition(); localStorage.setItem('localisation', 'oui'); }
    afficher();
  });
  surClic('#mdp', changerMdp);
};

function changerMdp() {
  modale(html`<div class="carte"><h3>Changer le mot de passe</h3><form id="m"><input type="password" name="ancien" placeholder="Ancien" required><input type="password" name="nouveau" placeholder="Nouveau (6 min.)" minlength="6" required><button class="btn">Valider</button></form><button class="lien" id="x">Annuler</button></div>`);
  surClic('#x', fermerModale);
  surEnvoi('#m', async d => { ouvrirSession(await api('/moi/mot-de-passe', d, 'PUT'), !!localStorage.getItem('jeton')); fermerModale(); toast('Mot de passe modifié'); });
}

routes.conducteur = () => {
  const d = moi.role === 'conducteur' ? moi.vehicule : moi.demande || {};
  const champs = [['marque', 'Marque (Dacia…)'], ['modele', 'Modèle'], ['couleur', 'Couleur'], ['immatriculation', 'Immatriculation'], ['permis', 'N° de permis']];
  ecran(html`<div class="page">${entete(moi.role === 'conducteur' ? 'Mon véhicule' : 'Devenir conducteur')}
    ${d.statut === 'en_attente' ? vide('⏳', 'Votre demande est en cours de vérification par l’administration.') : html`
    ${d.statut === 'refusee' && html`<p class="puce non">Demande précédente refusée : corrigez et renvoyez.</p>`}
    <p class="gris">Sans voiture, vous restez passager. Conducteur, vous pouvez aussi réserver comme passager.</p>
    <form id="f">${champs.map(([n, l]) => html`<input name="${n}" placeholder="${l}" value="${d[n]}" required>`)}
    <label class="champ">Places passagers<input type="number" name="places" min="1" max="7" value="${d.places || 3}" required></label>
    <button class="btn">${moi.role === 'conducteur' ? 'Enregistrer' : 'Envoyer la demande'}</button></form>`}</div>`);
  if ($('#f')) surEnvoi('#f', async x => { toast((await api('/moi/conducteur', { ...x, places: +x.places })).message); afficher(); });
};

routes.notifications = async (_, v) => {
  const liste = await api('/notifications'); if (v !== version) return;
  const jour = d => { const j = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
    return j === 0 ? 'Aujourd’hui' : j === 1 ? 'Hier' : new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); };
  let dernier;
  ecran(html`<div class="page">${entete('Notifications', liste.length > 0 && html`<button class="lien" id="vider">Tout effacer</button>`)}
    ${liste.length ? liste.map(n => { const j = jour(n.date), titre = j !== dernier; dernier = j;
      return html`${titre && html`<h3>${j}</h3>`}<div class="carte ${n.lien && 'clic'}" ${n.lien && brut(`data-aller="${echap(n.lien)}"`)}><div class="ligne"><span class="rond fixe">🔔</span><div><b>${n.titre}</b> ${!n.lu && html`<span class="puce">nouveau</span>`}<div class="gris">${n.texte}</div></div></div></div>`; })
      : vide('🔕', 'Aucune notification.')}</div>`);
  surClic('#vider', async () => { await api('/notifications', null, 'DELETE'); afficher(); });
};
