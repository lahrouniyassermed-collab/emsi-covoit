// Ecrans d'accueil, inscription, connexion, mot de passe oublie, profil.
const DESSINS = [
  '<svg viewBox="0 0 200 150"><ellipse cx="100" cy="132" rx="90" ry="8" fill="#FFF6DC"/><path d="M35 90l20-38q4-8 14-8h62q10 0 14 8l20 38z" fill="#FDBF1E"/><path d="M58 82l13-27h25v27zM104 82V55h25l13 27z" fill="#fff"/><rect x="25" y="85" width="150" height="34" rx="12" fill="#FDBF1E"/><circle cx="55" cy="120" r="15" fill="#212121"/><circle cx="145" cy="120" r="15" fill="#212121"/><circle cx="82" cy="70" r="8" fill="#212121"/><circle cx="118" cy="70" r="8" fill="#212121"/></svg>',
  '<svg viewBox="0 0 200 150"><circle cx="100" cy="75" r="68" fill="#FFF6DC"/><path d="M40 115C60 60 100 130 160 40" stroke="#212121" stroke-width="3" stroke-dasharray="7" fill="none"/><path d="M160 12c-12 0-20 9-20 20 0 14 20 32 20 32s20-18 20-32c0-11-8-20-20-20z" fill="#FDBF1E"/><circle cx="160" cy="32" r="7" fill="#fff"/><circle cx="40" cy="115" r="12" fill="#FDBF1E" stroke="#212121" stroke-width="4"/></svg>',
  '<svg viewBox="0 0 200 150"><circle cx="100" cy="75" r="68" fill="#FFF6DC"/><g fill="#212121"><circle cx="65" cy="55" r="17"/><path d="M35 125q0-45 30-45t30 45z"/></g><g fill="#FDBF1E"><circle cx="132" cy="55" r="17"/><path d="M102 125q0-45 30-45t30 45z"/></g><path d="M88 25l8 9 16-18" stroke="#1a9d5a" stroke-width="6" fill="none"/></svg>',
];

routes.bienvenue = (etape = '0') => {
  const i = +etape;
  const textes = ['Le covoiturage des étudiants de l’EMSI Rabat', 'Choisissez votre départ sur la carte, arrivez à votre campus',
    'Voyagez entre étudiants, partagez les frais !'];
  ecran(html`<div class="page centre">
    <div class="intro" style="margin:auto;width:100%;display:flex;flex-direction:column;gap:30px">${brut(DESSINS[i])}<h1 style="font-size:26px">${textes[i]}</h1>
    <div class="points">${textes.map((_, k) => html`<i class="${k === i && 'actif'}"></i>`)}</div></div>
    <div class="bas"><button class="btn" id="suite">${i < 2 ? 'Suivant' : 'Commencer'}</button></div></div>`);
  surClic('#suite', () => {
    if (i < 2) return aller('bienvenue/' + (i + 1));
    localStorage.setItem('vu', '1'); aller('entrer');
  });
};

routes.entrer = () => ecran(html`<div class="page centre">
  <div style="margin:auto;width:100%">${brut(DESSINS[2])}<h1>Bienvenue sur<br>EMSI Covoit 👋</h1></div>
  <div class="bas"><button class="btn" data-aller="connexion">Se connecter</button>
  <button class="btn clair" data-aller="inscription">Créer un compte</button>
  <p class="gris">Réservé aux étudiants avec un email @emsi-edu.ma</p></div></div>`);

const champMdp = (name, libelle) => html`<div class="ligne"><input type="password" name="${name}" placeholder="${libelle}" minlength="6" required autocomplete="off"><button type="button" class="ico nu fixe" data-oeil aria-label="Afficher">👁️</button></div>`;
const activerYeux = () => surClic('[data-oeil]', b => { const i = b.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; });

function formulaireAuth(titre, bouton, chemin, pied) {
  ecran(html`<div class="page">${entete('')}<h1>${titre}</h1>
    <form id="f"><input type="email" name="email" placeholder="prenom.nom@emsi-edu.ma" required autocomplete="username">
    ${champMdp('mdp', 'Mot de passe (6 caractères min.)')}
    <label class="case"><input type="checkbox" name="garder" checked> Se souvenir de moi</label>
    <button class="btn">${bouton}</button></form>${pied}</div>`);
  activerYeux();
  surEnvoi('#f', async d => { ouvrirSession(await api(chemin, d), !!d.garder); aller('accueil'); });
}
routes.connexion = () => formulaireAuth('Connectez-vous à votre compte', 'Se connecter', '/connexion',
  html`<button class="lien" data-aller="oubli">Mot de passe oublié ?</button><div class="bas centre"><button class="lien" data-aller="inscription">Pas de compte ? S’inscrire</button></div>`);
routes.inscription = () => formulaireAuth('Créez votre compte', 'S’inscrire', '/inscription',
  html`<div class="bas centre"><button class="lien" data-aller="connexion">Déjà un compte ? Se connecter</button></div>`);

routes.oubli = () => {
  ecran(html`<div class="page">${entete('Mot de passe oublié')}
    <p>Demandez un code, récupérez-le auprès de l’administration (valable 15 min), puis choisissez un nouveau mot de passe.</p>
    <form id="a"><input type="email" name="email" placeholder="Votre email EMSI" required><button class="btn clair">1. Demander un code</button></form>
    <form id="b"><input name="code" placeholder="Code à 4 chiffres" inputmode="numeric" maxlength="4" required>
    ${champMdp('mdp', 'Nouveau mot de passe')}<button class="btn">2. Valider</button></form></div>`);
  activerYeux();
  surEnvoi('#a', async d => toast((await api('/oubli', d)).message));
  surEnvoi('#b', async d => {
    const email = $('#a [name=email]').value;
    if (!email) throw new Error('Saisissez votre email en haut');
    ouvrirSession(await api('/reinitialiser', { ...d, email }));
    toast('Mot de passe modifié'); aller('accueil');
  });
};

// Reduit la photo a 200 px avant l'envoi
const reduire = fichier => new Promise((ok, ko) => {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'), m = Math.min(img.width, img.height);
    c.width = c.height = 200;
    c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 200, 200);
    URL.revokeObjectURL(img.src); ok(c.toDataURL('image/jpeg', .8));
  };
  img.onerror = () => ko(new Error('Image illisible'));
  img.src = URL.createObjectURL(fichier);
});

routes['profil-edition'] = () => {
  let photo = moi.photo || '';
  ecran(html`<div class="page">${moi.profil_complet ? entete('Modifier le profil') : html`<h2>Complétez votre profil</h2>`}
    <label class="centre" style="display:flex;flex-direction:column;cursor:pointer;gap:6px">
      <img id="apercu" class="rond" style="width:110px;height:110px" src="${photo || 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E'}" alt="">
      <span class="lien">📷 Choisir une photo</span><input type="file" accept="image/*" id="photo" hidden></label>
    <form id="f"><input name="nom" placeholder="Nom complet" value="${moi.nom}" required minlength="3">
    <input name="surnom" placeholder="Surnom (facultatif)" value="${moi.surnom}">
    <label class="champ">Date de naissance<input type="date" name="naissance" value="${moi.naissance}"></label>
    <input name="telephone" type="tel" placeholder="Téléphone (06XXXXXXXX)" value="${moi.telephone}" required pattern="(\\+212|0)[5-7][0-9]{8}">
    <select name="genre" required><option value="">Genre</option>${['homme', 'femme'].map(g => html`<option value="${g}" ${moi.genre === g && 'selected'}>${g}</option>`)}</select>
    <button class="btn">Continuer</button></form>
    ${!moi.profil_complet && html`<button class="lien" id="sortir">Se déconnecter</button>`}</div>`);
  $('#photo').onchange = e => e.target.files[0] && faire(null, async () => $('#apercu').src = photo = await reduire(e.target.files[0]));
  surClic('#sortir', deconnexion);
  surEnvoi('#f', async d => {
    const premiere = !moi.profil_complet;
    await api('/moi', { ...d, photo }, 'PUT');
    if (!premiere) { toast('Profil mis à jour'); return aller('profil'); }
    modale(html`<div class="carte"><div class="bulle">🎉</div><h2>Félicitations !</h2><p class="gris">Votre compte est prêt.</p><div class="tourne"></div></div>`);
    setTimeout(() => aller('accueil'), 1500);
  });
};
