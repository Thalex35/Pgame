# Football Pisale

Application web mobile-first pour suivre les matchs amicaux de **CLEETEAM** et **CHATEAM**.

- Site public sans connexion : accueil football, annuaire des équipes et joueurs, profils, matchs publiés et détails partageables.
- Administration protégée : tableau de bord dédié, gestion des équipes/joueurs/matchs, saisie des buts et passes, suggestion et choix manuel du Joueur du match.
- Enregistrement des matchs guidé : informations, score, détails par but, classement POTM, révision et publication.
- Score indicatif : `2 × buts + 1,5 × passes décisives`.
- En cas d'égalité, l'administrateur choisit manuellement le Joueur du match.
- Identité visuelle football commune au site public et à l'administration : navigation bleu marine, accents terrain verts, illustration locale de stade, interface responsive et thèmes clair/sombre sélectionnables depuis les deux interfaces.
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

Après avoir exécuté `20261211100000_admin_access_management.sql`, le propriétaire voit l'e-mail et l'état de chaque administrateur approuvé ou suspendu. Il peut réactiver, suspendre ou supprimer définitivement un compte administrateur. La suppression passe par une fonction SQL sécurisée réservée au propriétaire.

Après avoir exécuté `20261211103000_match_link_views.sql`, les fiches publiques comptabilisent les visiteurs uniques ayant ouvert le lien publié. Les administrateurs voient ce nombre dans la fiche du match et peuvent copier le lien ou le partager sur WhatsApp.

Après avoir exécuté `20261211111500_match_participants.sql`, l'administrateur peut sélectionner les joueurs présents pour chaque équipe dans le formulaire d'un match. La sélection est enregistrée avec le brouillon et les participants doivent appartenir à l'une des deux équipes.

Après avoir exécuté `20261211112000_public_match_participants.sql`, les présences des matchs publiés sont accessibles au site public et incluses dans le nombre de matchs joués de chaque joueur. Les buts, passes et points restent calculés à partir des événements du match.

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

1. L'administrateur crée un brouillon avec la date, les équipes distinctes et le lieu facultatif, puis coche les joueurs présents pour chaque équipe.
2. Il saisit le score final. Le site génère exactement une fiche par but, avec joueurs de l'équipe concernée, type de but et passe facultative.
3. Le buteur ne peut pas s'assister lui-même; une passe liée doit être faite par un autre joueur de la même équipe.
4. Les contributions sont classées avec la formule existante (`2 × buts + 1,5 × passes`). Les égalités sont affichées et le choix officiel du Joueur du match reste manuel.
5. L'administrateur vérifie le résumé et publie le match. Les statistiques publiques sont calculées depuis les événements publiés.
6. Après publication, le site affiche le lien permanent et les actions Copier, WhatsApp et Voir le match.

Chaque étape enregistre les changements dans le brouillon. Les brouillons et leurs statistiques restent privés; reprendre un brouillon permet de continuer à l'étape du score si ses scores n'ont pas encore été enregistrés.

Chaque match publié est accessible par `?match=<UUID>` à la racine du site, par exemple `https://votre-site.vercel.app/?match=<UUID>`. L'UUID existant du match est stable : modifier le match ne change donc pas son lien. Les URLs `?team=<UUID>` et `?player=<UUID>` ouvrent également les profils publics correspondants. Les routes de match ne renvoient que des matchs publiés; un brouillon n'est pas accessible publiquement.

Les migrations `20261209120000_phase1_integrity.sql`, `20261209143000_guided_match_workflow.sql`, `20261209160000_team_player_profiles.sql`, `20261210153212_player_starter_flag.sql`, `20261210164500_positions_installations_match_deletion.sql`, `20261211100000_admin_access_management.sql`, `20261211103000_match_link_views.sql`, `20261211111500_match_participants.sql` et `20261211112000_public_match_participants.sql` ajoutent les validations d'intégrité, le flux guidé, les champs facultatifs de logo d'équipe, photo et poste des joueurs, les fonctions d'administration, le suivi des vues, la sélection des joueurs présents et leur lecture publique sur les matchs publiés. La migration des profils crée aussi le bucket public `football-media`; seuls les administrateurs approuvés peuvent y téléverser, modifier ou supprimer des fichiers. Exécutez chaque migration une seule fois dans **Supabase → SQL Editor**, dans l'ordre de leur nom. Elles préservent les enregistrements existants; la première s'arrête sans supprimer de données si elle trouve des historiques invalides.

## Administration

Après connexion avec un compte approuvé, l'administrateur arrive directement dans le tableau de bord. Les sections Équipes, Joueurs, Historique des matchs et Enregistrer un match utilisent les tables existantes. L'ajout et la modification des joueurs se font dans une fenêtre modale; la fiche enregistre le poste choisi et l'attribut titulaire/remplaçant. La gestion des accès reste réservée au propriétaire; il peut approuver les demandes et révoquer les autres accès.

Les cartes et classements du tableau de bord sont calculés à partir des enregistrements Supabase. Les résultats et performances publiques excluent les brouillons. La recommandation du Joueur du match utilise `2 × buts + 1,5 × passes`; les ex æquo sont tous affichés et le choix officiel reste manuel.

Le schéma enregistre les présences dans `match_participants`; les présences publiées alimentent le nombre de matchs joués des joueurs, tandis que les buts, passes et points sont calculés depuis les événements. Les biographies d'équipe et un calendrier de rencontres à venir ne sont pas pris en charge. Les logos et photos sont facultatifs; en leur absence, l'application affiche un badge d'équipe SVG avec une icône de football et un avatar à initiales. Les icônes d'interface utilisent des pictogrammes emoji natifs; le projet est en JavaScript natif et n'ajoute pas de dépendance d'icônes à l'exécution. La migration du flux guidé ajoute les types de but pris en charge (jeu ouvert, penalty, coup franc et corner) et lie facultativement une passe décisive à son but, sans changer la formule de points.

## Structure

```text
football-pisale/
├── index.html
├── styles.css
├── admin.css
├── design-system.css
├── football-redesign.css
├── app.js
├── config.js
├── manifest.webmanifest
├── sw.js
├── assets/
│   ├── favicon.svg
│   └── stadium-banner.svg
└── supabase/
    ├── schema.sql
    └── migrations/
        ├── 20261209120000_phase1_integrity.sql
        ├── 20261209143000_guided_match_workflow.sql
        ├── 20261209160000_team_player_profiles.sql
        ├── 20261210153212_player_starter_flag.sql
        ├── 20261210164500_positions_installations_match_deletion.sql
        ├── 20261211100000_admin_access_management.sql
        ├── 20261211103000_match_link_views.sql
        ├── 20261211111500_match_participants.sql
        └── 20261211112000_public_match_participants.sql
```

## Limites connues du starter

- Le lien direct de match est partageable ; l'aperçu enrichi WhatsApp (Open Graph par match) n'est pas généré par l'application statique. Il nécessitera une route/page serveur ou une fonction Vercel qui fournit des métadonnées propres au match.
- Le service worker met en cache les fichiers de l'application, mais les données Supabase nécessitent une connexion Internet. IndexedDB/offline-first pourra être ajouté dans une prochaine étape.
- Les demandes d'accès sont approuvées par le propriétaire, mais la création/invitation du compte Auth reste à faire dans Supabase. L'envoi automatique d'invitations nécessite une Edge Function sécurisée.
- Les logos et photos nécessitent l'application de la migration `20261209160000_team_player_profiles.sql`; titulaire/remplaçant nécessite `20261210153212_player_starter_flag.sql`. Les images envoyées depuis le formulaire sont redimensionnées à 1280 pixels maximum et converties en WebP lorsque le navigateur le permet. Lorsqu'une image gérée par l'application est remplacée ou supprimée, l'ancien fichier est également supprimé du stockage.
