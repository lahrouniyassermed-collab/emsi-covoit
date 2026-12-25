// Outils : echappement HTML, appels API, navigation.
const $ = (s, p = document) => p.querySelector(s);
const $$ = (s, p = document) => [...p.querySelectorAll(s)];
let moi = null;

// html`...` echappe automatiquement toutes les valeurs inserees (protection XSS)
class Brut { constructor(s) { this.s = s; } toString() { return this.s; } }
const brut = s => new Brut(s);
const echap = v => v instanceof Brut ? v.s : Array.isArray(v) ? v.map(echap).join('')
  : v === false || v == null ? '' : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const html = (t, ...v) => brut(t.reduce((a, s, i) => a + s + (i < v.length ? echap(v[i]) : ''), ''));

const jetonStocke = () => localStorage.getItem('jeton') || sessionStorage.getItem('jeton');
function ouvrirSession({ token }, garder = true) {
  localStorage.removeItem('jeton'); sessionStorage.removeItem('jeton');
  (garder ? localStorage : sessionStorage).setItem('jeton', token);
}
function deconnexion() {
  localStorage.removeItem('jeton'); sessionStorage.removeItem('jeton'); moi = null; aller('entrer');
}

async function api(chemin, corps, methode) {
  const rep = await fetch('/api' + chemin, {
    method: methode || (corps ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(jetonStocke() && { Authorization: 'Bearer ' + jetonStocke() }) },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const data = await rep.json().catch(() => ({}));
  if (!rep.ok) {
    if (rep.status === 401) deconnexion();
    const d = data.detail;
    throw new Error(typeof d === 'string' ? d : d ? 'Champ invalide : ' + d.map(e => e.loc.at(-1)).join(', ') : 'Erreur serveur');
  }
  return data;
}

let minuteurToast;
function toast(texte) {
  const t = $('#toast'); t.textContent = texte; t.classList.add('on');
  clearTimeout(minuteurToast); minuteurToast = setTimeout(() => t.classList.remove('on'), 3500);
}

// Execute une action d'un bouton : le bloque pendant l'appel et affiche les erreurs
async function faire(bouton, action) {
  if (bouton) bouton.disabled = true;
  try { await action(); } catch (e) { toast(e.message); }
  finally { if (bouton) bouton.disabled = false; }
}
const surClic = (sel, fn, p = document) => $$(sel, p).forEach(b => b.onclick = e => {
  e.stopPropagation(); faire(b.tagName === 'BUTTON' ? b : null, () => fn(b, e));
});
const surEnvoi = (sel, fn) => { const f = $(sel); f.onsubmit = e => {
  e.preventDefault(); faire($('button[type=submit],button:not([type])', f), () => fn(Object.fromEntries(new FormData(f)), f));
}; };

function modale(contenu) { $('#modal').innerHTML = echap(contenu); return $('#modal'); }
const fermerModale = () => $('#modal').innerHTML = '';

// Navigation par "hash" : #/ecran/parametre
const routes = {};
let nettoyages = [];
const aller = r => location.hash === '#/' + r ? afficher() : location.hash = '#/' + r;
const retour = () => history.length > 1 ? history.back() : aller('accueil');
const auQuitter = fn => nettoyages.push(fn);
let version = 0;

function ecran(contenu, { nav = false, large = false } = {}) {
  const app = $('#app');
  app.className = large ? 'large' : '';
  const onglet = location.hash.split('/')[1] || 'accueil';
  const liens = [['accueil', '🏠', 'Accueil'], ['trajets', '🧾', 'Trajets'], ['messages', '💬', 'Messages'],
    ['portefeuille', '👛', 'Portefeuille'], ['profil', '👤', 'Profil']];
  app.innerHTML = echap(contenu) + (nav ? echap(html`<nav>${liens.map(([r, i, n]) =>
    html`<a href="#/${r}" class="${onglet === r && 'actif'}"><span>${i}</span>${n}</a>`)}</nav>`) : '');
  surClic('[data-retour]', retour, app);
  surClic('[data-aller]', b => aller(b.dataset.aller), app);
}
const entete = (titre, droite = '') => html`<div class="entete"><button class="ico nu" data-retour aria-label="Retour">←</button><h2>${titre}</h2>${droite}</div>`;

async function afficher() {
  const v = ++version;
  nettoyages.forEach(f => f()); nettoyages = []; fermerModale();
  let [, nom = 'accueil', param] = location.hash.split('/');
  const publics = ['bienvenue', 'entrer', 'connexion', 'inscription', 'oubli'];
  try {
    if (jetonStocke()) {
      moi = await api('/moi');
      if (v !== version) return;
      if (publics.includes(nom)) return aller(moi.role === 'admin' ? 'admin' : 'accueil');
      if (moi.role === 'admin' && !['admin', 'notifications'].includes(nom)) return aller('admin');
      if (moi.role !== 'admin' && nom === 'admin') return aller('accueil');
      if (!moi.profil_complet && nom !== 'profil-edition') return aller('profil-edition');
    } else if (!publics.includes(nom)) {
      return aller(localStorage.getItem('vu') ? 'entrer' : 'bienvenue');
    }
    await (routes[nom] || routes.accueil)(param && decodeURIComponent(param), v);
  } catch (e) {
    if (v !== version) return;
    toast(e.message);
    if (!$('#app').children.length || $('#app .tourne')) {
      ecran(html`<div class="page centre intro"><div class="bulle">😕</div><p>${e.message}</p><button class="btn" id="re">Réessayer</button></div>`);
      surClic('#re', afficher);
    }
  }
}

const dateFr = d => new Date(d).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const avatar = u => u?.photo ? html`<img class="rond" src="${u.photo}" alt="">` : html`<div class="rond">👤</div>`;
const STATUTS = { ouverte: ['Ouverte', ''], prise: ['Prise en charge', 'ok'], ouvert: ['Ouvert', ''], en_cours: ['En cours', 'ok'], termine: ['Terminé', 'ok'], annule: ['Annulé', 'non'],
  en_attente: ['En attente', ''], acceptee: ['Acceptée', 'ok'], refusee: ['Refusée', 'non'], annulee: ['Annulée', 'non'], terminee: ['Terminée', 'ok'] };
const puce = s => html`<span class="puce ${STATUTS[s]?.[1]}">${STATUTS[s]?.[0] || s}</span>`;

function demarrer() {
  addEventListener('hashchange', afficher);
  $('#app').innerHTML = '<div class="page centre intro"><div class="bulle">🚗</div><div class="tourne"></div></div>';
  setTimeout(afficher, 700);
}
