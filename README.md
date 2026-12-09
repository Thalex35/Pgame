# Football Pisale

Application web mobile-first pour suivre les matchs amicaux de **CLEETEAM** et **CHATEAM**.

- Site public sans connexion : accueil football, annuaire des équipes et joueurs, profils, matchs publiés et détails partageables.
- Administration protégée : tableau de bord dédié, gestion des équipes/joueurs/matchs, saisie des buts et passes, suggestion et choix manuel du Joueur du match.
- Score indicatif : `2 × buts + 1,5 × passes décisives`.
- En cas d'égalité, l'administrateur choisit manuellement le Joueur du match.
- Identité visuelle football commune au site public et à l'administration, interface responsive, thème clair/sombre et PWA de base.
- Stack volontairement simple : HTML, CSS, JavaScript natif, Supabase et Vercel.

## 1. Ouvrir le projet

Décompressez le ZIP puis ouvrez le dossier `football-pisale` dans VS Code.

## 2. Créer le projet Supabase

1. Créez un projet Supabase.
2. Ouvrez **SQL Editor** et exécutez tout le fichier `supabase/schema.sql`.
3. Exécutez ensuite chaque fichier de `supabase/migrations/` une seule fois, dans l'ordre de son nom. Pour une base existante, n'exécutez pas à nouveau `schema.sql` pour appliquer une mise à jour.
4. Dans **Project Settings → API**, copiez l'URL du projet et la clé publique `anon` (ou publishable).
5. Collez-les dans `config.js` :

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
2. Les brouillons et leurs statistiques sont visibles uniquement dans l'administration. Un administrateur peut reprendre un brouillon après rechargement.
3. Il ajoute les buts et les passes décisives en sélectionnant un joueur des deux équipes du match.
4. Le score des équipes et les statistiques publiques sont calculés à partir des événements des matchs publiés.
5. Le Joueur du match est facultatif pour permettre de publier un 0–0 sans statistique. S'il est choisi, il doit avoir au moins une statistique enregistrée dans ce match.
6. Il publie le match. Le site affiche un panneau de confirmation avec l'URL permanente, les actions Copier, WhatsApp et Voir le match.

Chaque match publié est accessible par `?match=<UUID>` à la racine du site, par exemple `https://votre-site.vercel.app/?match=<UUID>`. L'UUID existant du match est stable : modifier le match ne change donc pas son lien. Les URLs `?team=<UUID>` et `?player=<UUID>` ouvrent également les profils publics correspondants. Les routes de match ne renvoient que des matchs publiés; un brouillon n'est pas accessible publiquement.

La migration `20261209120000_phase1_integrity.sql` ajoute des contraintes sûres et des validations de base de données pour les doublons, les joueurs participant à un match, le POTM et les brouillons publiés. Elle vérifie les éventuels doublons/historiques invalides et s'arrête sans supprimer de données si elle en trouve. Exécutez-la dans **Supabase → SQL Editor** avant d'utiliser ces nouvelles validations.

## Administration

Après connexion avec un compte approuvé, l'administrateur arrive directement dans le tableau de bord. Les sections Équipes, Joueurs, Historique des matchs et Enregistrer un match utilisent les tables existantes. La gestion des accès reste réservée au propriétaire; il peut approuver les demandes et révoquer les autres accès.

Les cartes et classements du tableau de bord sont calculés à partir des enregistrements Supabase. Les résultats et performances publiques excluent les brouillons. La recommandation du Joueur du match utilise `2 × buts + 1,5 × passes`; les ex æquo sont tous affichés et le choix officiel reste manuel.

Le schéma actuel ne stocke ni les présences sans événement, ni l'association d'une passe à un but précis, ni les logos/biographies d'équipe, les photos de joueurs, les types de buts ou un calendrier de rencontres à venir. L'interface n'invente pas ces données : elle utilise des badges à initiales, et le profil indique que le nombre de matchs est basé sur les matchs où le joueur a un événement enregistré. Les passes restent des événements distincts et ne peuvent pas être reliées à un but individuel avec le schéma actuel.

## Structure

```text
football-pisale/
├── index.html
├── styles.css
├── admin.css
├── design-system.css
├── app.js
├── config.js
├── manifest.webmanifest
├── sw.js
├── assets/
│   └── favicon.svg
└── supabase/
    ├── schema.sql
    └── migrations/
        └── 20261209120000_phase1_integrity.sql
```

## Limites connues du starter

- Le lien direct de match est partageable ; l'aperçu enrichi WhatsApp (Open Graph par match) n'est pas généré par l'application statique. Il nécessitera une route/page serveur ou une fonction Vercel qui fournit des métadonnées propres au match.
- Le service worker met en cache les fichiers de l'application, mais les données Supabase nécessitent une connexion Internet. IndexedDB/offline-first pourra être ajouté dans une prochaine étape.
- Les demandes d'accès sont approuvées par le propriétaire, mais la création/invitation du compte Auth reste à faire dans Supabase. L'envoi automatique d'invitations nécessite une Edge Function sécurisée.
- Les images de joueurs, les photos et les notifications ne sont pas incluses dans ce MVP.
