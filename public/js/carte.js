// Carte Leaflet : accueil, choix d'un point (epingle centrale), recherche d'adresse.
const RABAT = [34.008, -6.838];
const VILLES = { Rabat: [34.005, -6.845], 'Salé': [34.038, -6.800], 'Témara': [33.927, -6.912],
  'Kénitra': [34.261, -6.579], 'Skhirat': [33.852, -7.031] };
let campusListe = [];
// brouillon du trajet en cours de saisie (partage entre recherche et publication)
const brouillon = { depart: null, arrivee: null };

const chargerCampus = async () => campusListe = await api('/campus');
const lieuDeCampus = c => ({ nom: c.nom, ville: 'Rabat', lon: c.geo.coordinates[0], lat: c.geo.coordinates[1] });
const ll = lieu => lieu.geo ? [lieu.geo.coordinates[1], lieu.geo.coordinates[0]] : [lieu.lat, lieu.lon];
const icone = e => L.divIcon({ className: 'marq', html: e, iconSize: [34, 34] });

function creerCarte(id, centre = RABAT, zoom = 13, ecoles = true) {
  const carte = L.map(id, { zoomControl: false }).setView(centre, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(carte);
  if (ecoles) campusListe.forEach(c => L.marker(ll(c), { icon: icone('🏫') }).addTo(carte).bindTooltip(c.nom));
  auQuitter(() => carte.remove());
  return carte;
}

// Trace l'itineraire routier (OSRM), ou une ligne droite si le service ne repond pas
async function tracer(carte, a, b, v) {
  L.marker(a, { icon: icone('🟢') }).addTo(carte);
  L.marker(b, { icon: icone('🏁') }).addTo(carte);
  carte.fitBounds([a, b], { padding: [35, 35] });
  let points = [a, b];
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`,
      { signal: AbortSignal.timeout(5000) });
    points = (await r.json()).routes[0].geometry.coordinates.map(([x, y]) => [y, x]);
  } catch { /* ligne droite */ }
  if (v === version) L.polyline(points, { color: '#FDBF1E', weight: 5 }).addTo(carte);
}

const maPosition = () => new Promise((ok, ko) => {
  if (!navigator.geolocation) return ko(new Error('Localisation non disponible'));
  navigator.geolocation.getCurrentPosition(p => ok([p.coords.latitude, p.coords.longitude]),
    () => ko(new Error('Localisation refusée ou indisponible')), { enableHighAccuracy: true, timeout: 8000 });
});

// Envoie la position du conducteur tant que l'application est ouverte
setInterval(() => {
  if (moi?.role === 'conducteur' && localStorage.getItem('localisation') === 'oui' && !document.hidden)
    maPosition().then(([lat, lon]) => api('/position', { lat, lon })).catch(() => {});
}, 20000);

const cloche = () => html`<button class="ico" data-aller="notifications" aria-label="Notifications">🔔${moi.non_lues > 0 && html`<span class="badge">${moi.non_lues}</span>`}</button>`;

routes.accueil = async (_, v) => {
  brouillon.depuis = false;
  await chargerCampus(); if (v !== version) return;
  const lieux = moi.lieux || [];
  ecran(html`<div class="plein"><div id="carte"></div>
    <div class="sur haut"><button class="ico" data-aller="chercher/arrivee" aria-label="Rechercher">🔍</button>${cloche()}</div>
    <button class="sur ico" id="moiici" style="right:16px;bottom:310px" aria-label="Ma position">🎯</button>
    <div class="sur feuille">
      <div class="chips">${lieux.map((l, i) => html`<button class="chip" data-lieu="${i}">📍 ${l.nom}</button>`)}
        ${campusListe.map((c, i) => html`<button class="chip" data-campus="${i}">🏫 ${c.nom.replace('EMSI ', '')}</button>`)}</div>
      <button class="faux vide" data-aller="rechercher">🔎 Où allez-vous ?</button>
      <div class="ligne">${moi.role === 'conducteur'
        ? html`<button class="btn" data-aller="publier">➕ Publier un trajet</button>`
        : html`<button class="btn clair" data-aller="conducteur">🚘 Devenir conducteur</button>`}
        <button class="btn clair" data-aller="disponibles">Trajets disponibles</button></div>
      ${moi.role === 'conducteur'
        ? html`<button class="btn clair" data-aller="annonces">🙋 Passagers qui cherchent un trajet</button>`
        : html`<button class="btn" data-aller="annoncer">📣 Publier une annonce</button>`}
    </div></div>`, { nav: true });
  const carte = creerCarte('carte');
  const vers = l => { brouillon.arrivee = l; aller('rechercher'); };
  surClic('[data-campus]', b => vers(lieuDeCampus(campusListe[b.dataset.campus])));
  surClic('[data-lieu]', b => { const l = lieux[b.dataset.lieu]; vers({ nom: l.adresse, ville: '', lat: l.lat, lon: l.lon }); });

  let marqueurMoi; const voitures = L.layerGroup().addTo(carte);
  const localiser = async () => {
    const p = await maPosition(); if (v !== version) return;
    localStorage.setItem('localisation', 'oui');
    marqueurMoi?.remove();
    marqueurMoi = L.marker(p, { icon: icone('🧑‍🎓') }).addTo(carte);
    L.circle(p, { radius: 400, color: '#FDBF1E', weight: 0 }).addTo(voitures);
    carte.setView(p, 14);
    api('/position', { lat: p[0], lon: p[1] }).catch(() => {});
    (await api(`/conducteurs-proches?lat=${p[0]}&lon=${p[1]}`)).forEach(c =>
      v === version && L.marker([c.lat, c.lon], { icon: icone('🚕') }).addTo(voitures));
  };
  surClic('#moiici', localiser);
  const choix = localStorage.getItem('localisation');
  if (choix === 'oui') localiser().catch(() => {});
  else if (!choix) {
    modale(html`<div class="carte"><div class="bulle">📍</div><h2>Activer la localisation</h2>
      <p class="gris">Pour voir les conducteurs autour de vous et choisir votre départ.</p>
      <button class="btn" id="oui">Activer</button><button class="btn clair" id="non">Plus tard</button></div>`);
    surClic('#oui', async () => { fermerModale(); await localiser(); });
    surClic('#non', () => { localStorage.setItem('localisation', 'non'); fermerModale(); });
  }
};

// Choix d'un lieu : "depart" ou "arrivee" (brouillon), ou "favori"
function lieuChoisi(cible, lieu) {
  api('/recents', { ...lieu, nom: lieu.nom.slice(0, 200) }).catch(() => {});
  if (cible === 'favori') {
    modale(html`<div class="carte"><h3>Enregistrer ce lieu</h3><p class="gris">${lieu.nom}</p>
      <form id="fav"><input name="nom" placeholder="Maison, Stage…" required maxlength="30"><button class="btn">Enregistrer</button></form></div>`);
    surEnvoi('#fav', async d => {
      await api('/moi/lieux', { nom: d.nom, adresse: lieu.nom, lat: lieu.lat, lon: lieu.lon });
      toast('Lieu enregistré'); aller('profil');
    });
    return;
  }
  brouillon[cible] = lieu;
  history.back();
}

routes.chercher = async (cible, v) => {
  await chargerCampus();
  const recents = await api('/recents'); if (v !== version) return;
  // depuis l'accueil (loupe), on choisit une destination puis on ouvre la recherche de trajets
  const direct = !brouillon.depuis;
  const choisir = lieu => { if (direct && cible === 'arrivee') { brouillon.arrivee = lieu; aller('rechercher'); } else lieuChoisi(cible, lieu); };
  ecran(html`<div class="page">${entete(cible === 'depart' ? 'Point de départ' : cible === 'favori' ? 'Nouveau lieu' : 'Destination')}
    <form id="f" class="ligne" style="flex-direction:row"><input name="q" placeholder="Rechercher une adresse…" required minlength="2"><button class="btn petit fixe">🔍</button></form>
    <button class="faux" id="surcarte">🗺️ Choisir sur la carte (glisser jusqu’au point)</button>
    <div id="liste"></div></div>`);
  const rangee = (l, i, ic) => html`<div class="resultat" data-i="${i}"><span class="rond">${ic}</span><div><b>${l.nom}</b><span class="gris">${l.adresse || l.ville}</span></div></div>`;
  const montrer = (blocs) => {
    const tous = blocs.flatMap(b => b.lieux);
    let n = 0;
    $('#liste').innerHTML = echap(blocs.map(b => html`<div class="ligne"><h3>${b.titre}</h3>${b.extra}</div>${b.lieux.map(l => rangee(l, n++, b.icone))}`));
    surClic('[data-i]', el => { const l = tous[el.dataset.i]; choisir({ nom: l.nom, ville: l.ville || '', lat: l.lat, lon: l.lon }); });
    surClic('#vider', async () => { await api('/recents', null, 'DELETE'); afficher(); });
  };
  const campus = { titre: 'Campus EMSI Rabat', icone: '🏫', lieux: campusListe.map(c => ({ ...lieuDeCampus(c), adresse: c.adresse })) };
  montrer([campus, ...(recents.length ? [{ titre: 'Récents', icone: '🕘', lieux: recents, extra: html`<button class="lien fixe" id="vider">Tout effacer</button>` }] : [])]);
  surClic('#surcarte', () => { brouillon.direct = direct; location.replace('#/pointer/' + cible); });
  surEnvoi('#f', async d => {
    const res = await api('/geo/recherche?q=' + encodeURIComponent(d.q));
    if (v !== version) return;
    if (res.length) montrer([{ titre: `${res.length} résultat(s)`, icone: '📍', lieux: res }]);
    else $('#liste').innerHTML = echap(html`<div class="centre" style="display:flex;flex-direction:column;gap:10px"><div class="bulle">😫</div><h2>Introuvable</h2><p class="gris">Essayez un autre mot ou placez le point sur la carte.</p></div>`);
  });
};

routes.pointer = async (cible, v) => {
  await chargerCampus(); if (v !== version) return;
  const actuel = brouillon[cible];
  ecran(html`<div class="plein"><div id="carte"></div>
    <div class="sur epingle">📍</div>
    <div class="sur haut" style="justify-content:flex-start"><button class="ico" data-retour aria-label="Retour">←</button>
      <select id="ville" style="background:#fff;box-shadow:0 4px 14px #0002">${Object.keys(VILLES).map(n => html`<option>${n}</option>`)}</select></div>
    <div class="sur feuille choix">
      <div class="chips">${campusListe.map((c, i) => html`<button class="chip" data-campus="${i}">🏫 ${c.nom.replace('EMSI ', '')}</button>`)}</div>
      <p class="gris">Glissez la carte jusqu’à placer l’épingle sur votre point.</p>
      <b id="adresse">…</b>
      <button class="btn" id="ok">Confirmer ce point</button></div></div>`);
  if (actuel?.ville && VILLES[actuel.ville]) $('#ville').value = actuel.ville;
  const carte = creerCarte('carte', actuel ? ll(actuel) : VILLES.Rabat, actuel ? 16 : 14);
  let nom = '', campusExact = null, minuteur;
  const actualiser = () => {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      const c = carte.getCenter();
      campusExact = campusListe.find(x => carte.distance(c, ll(x)) < 40);
      try { nom = campusExact?.nom || (await api(`/geo/inverse?lat=${c.lat}&lon=${c.lng}`)).nom; }
      catch { nom = `Point ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`; }
      if (v === version) $('#adresse').textContent = nom;
    }, 600);
  };
  carte.on('movestart', () => { nom = ''; $('#adresse').textContent = '…'; });
  carte.on('moveend', actualiser); actualiser();
  auQuitter(() => clearTimeout(minuteur));
  $('#ville').onchange = e => carte.setView(VILLES[e.target.value], 14);
  surClic('[data-campus]', b => carte.setView(ll(campusListe[b.dataset.campus]), 17));
  surClic('#ok', () => {
    if (!nom) throw new Error('Patientez, adresse en cours de recherche…');
    const c = carte.getCenter();
    const lieu = { nom: nom.slice(0, 200), ville: $('#ville').value, lat: c.lat, lon: c.lng };
    if (brouillon.direct && cible === 'arrivee') { brouillon.arrivee = lieu; return location.replace('#/rechercher'); }
    lieuChoisi(cible, lieu);
  });
};
