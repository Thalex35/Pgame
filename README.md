# Football Pisale

Application web mobile-first pour suivre les matchs amicaux de **CLEETEAM** et **CHATEAM**.

- Site public sans connexion : accueil, matchs publiés, profils simples, classements.
- Administration protégée : gestion des équipes/joueurs/matchs, saisie des buts et passes, choix manuel du Joueur du match.
- Score indicatif : `2 × buts + 1,5 × passes décisives`.
- En cas d'égalité, l'administrateur choisit manuellement le Joueur du match.
- Interface en français, thème clair/sombre, responsive et PWA de base.
- Stack volontairement simple : HTML, CSS, JavaScript natif, Supabase et Vercel.

## 1. Ouvrir le projet

Décompressez le ZIP puis ouvrez le dossier `football-pisale` dans VS Code.

## 2. Créer le projet Supabase

1. Créez un projet Supabase.
2. Ouvrez **SQL Editor** et exécutez tout le fichier `supabase/schema.sql`.
3. Dans **Project Settings → API**, copiez l'URL du projet et la clé publique `anon` (ou publishable).
4. Collez-les dans `config.js` :

```js
window.APP_CONFIG = {
  SUPABASE_URL: "https://VOTRE-PROJET.supabase.co",
  SUPABASE_ANON_KEY: "VOTRE_CLE_PUBLIQUE"
};
```

La clé publique est prévue pour être utilisée dans le navigateur. **N'ajoutez jamais la clé `service_role` au frontend.**

## 3. Créer le premier compte propriétaire

1. Dans Supabase, ouvrez **Authentication → Users** et créez/invitez le compte qui sera propriétaire (e-mail + mot de passe).
2. Copiez l'UUID de cet utilisateur.
3. Dans SQL Editor, exécutez la requête ci-dessous en remplaçant l'UUID :

```sql
insert into public.admin_users (user_id, role, approved)
values ('UUID_DU_COMPTE', 'owner', true);
```

Connectez-vous ensuite dans le site avec ce compte.

Les demandes d'accès envoyées depuis le site sont enregistrées dans `access_requests`. Le propriétaire peut approuver une demande depuis l'onglet **Accès**. Important : l'approbation autorise l'adresse e-mail, mais l'utilisateur doit aussi avoir un compte Supabase Auth créé avec cette adresse. Pour un premier MVP, créez/invitez les comptes depuis Supabase Auth.

## 4. Lancer en local

Utilisez l'extension **Live Server** de VS Code ou un serveur statique local. N'ouvrez pas simplement `index.html` en `file://`, car le service worker et certaines fonctionnalités du navigateur nécessitent HTTP/HTTPS.

## 5. Déployer sur Vercel

1. Poussez le dossier vers un dépôt GitHub.
2. Dans Vercel, importez le dépôt.
3. Framework preset : **Other**.
4. Build command : vide / none. Output directory : `.`.
5. Déployez.

Le projet utilise `config.js` pour les identifiants publics Supabase. Vous pouvez aussi remplacer ce fichier par une étape de configuration adaptée à votre workflow de déploiement. La clé publique Supabase n'est pas un secret ; la sécurité repose sur les politiques RLS du fichier SQL.

## Fonctionnement des matchs

1. Un administrateur crée un match en brouillon.
2. Il ajoute les buts et les passes décisives en sélectionnant le joueur concerné.
3. Le score des équipes est calculé à partir des buts saisis et de l'équipe du joueur.
4. Il peut choisir manuellement le Joueur du match, sans automatisme imposé.
5. Il publie le match. Le site public l'affiche et le lien direct du match peut être partagé sur WhatsApp.

**À vérifier pendant les tests :** les joueurs doivent être associés à la bonne équipe, et toutes les statistiques doivent être saisies avant publication.

## Structure

```text
football-pisale/
├── index.html
├── styles.css
├── app.js
├── config.js
├── manifest.webmanifest
├── sw.js
├── assets/
│   └── favicon.svg
└── supabase/
    └── schema.sql
```

## Limites connues du starter

- Le lien direct de match est partageable ; l'aperçu enrichi WhatsApp (Open Graph par match) nécessitera une route/page serveur dédiée.
- Le service worker met en cache les fichiers de l'application, mais les données Supabase nécessitent une connexion Internet. IndexedDB/offline-first pourra être ajouté dans une prochaine étape.
- Les demandes d'accès sont approuvées par le propriétaire, mais la création/invitation du compte Auth reste à faire dans Supabase. L'envoi automatique d'invitations nécessite une Edge Function sécurisée.
- Les images de joueurs, les photos et les notifications ne sont pas incluses dans ce MVP.
