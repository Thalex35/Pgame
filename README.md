# Football Pisale

Application web mobile-first pour suivre les matchs amicaux de **CLEETEAM** et **CHATEAM**.

- Site public sans connexion : accueil football, annuaire des équipes et joueurs, profils, matchs publiés et détails partageables.
- Administration protégée : tableau de bord dédié, gestion des équipes/joueurs/matchs, barème configurable, saisie des événements et invitations d'administrateurs.
- Enregistrement des matchs guidé : informations, score, détails par but, suggestions d'Homme du match, révision et publication.
- Barème configurable : présence, buts selon leur type, passes, Homme du match, cartons, clean sheets et plafond de points par joueur.
- Classement des joueurs triable par nombre de buts ou de passes décisives; les cartes mettent les buts en évidence.
- En cas d'égalité, l'administrateur choisit manuellement l'Homme du match.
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

Les demandes d'accès envoyées depuis le site sont enregistrées dans `access_requests`. Le propriétaire peut les approuver ou envoyer une invitation depuis **Gestion des accès**. L'invitation crée le compte Auth, accorde uniquement le rôle administrateur et envoie un lien de création de mot de passe.

Après avoir exécuté `20261211100000_admin_access_management.sql`, le propriétaire voit l'e-mail et l'état de chaque administrateur approuvé ou suspendu. Il peut réactiver, suspendre ou supprimer définitivement un compte administrateur. La suppression passe par une fonction SQL sécurisée réservée au propriétaire.

Après avoir exécuté `20261211103000_match_link_views.sql`, les fiches publiques comptabilisent les visiteurs uniques ayant ouvert le lien publié. Les administrateurs voient ce nombre dans la fiche du match et peuvent copier le lien ou le partager sur WhatsApp.

Après avoir exécuté `20261211111500_match_participants.sql`, l'administrateur peut sélectionner les joueurs présents pour chaque équipe dans le formulaire d'un match. La sélection est enregistrée avec le brouillon et les participants doivent appartenir à l'une des deux équipes.

Après avoir exécuté `20261211112000_public_match_participants.sql`, les présences des matchs publiés sont accessibles au site public et incluses dans le nombre de matchs joués de chaque joueur.

Après avoir exécuté `20261215150000_presence_scoring.sql`, chaque joueur sélectionné comme présent reçoit les points de présence configurés (6 par défaut). Les faits du match public présentent en liste à puces les buts par type, les passes décisives et les autres événements des trois meilleurs joueurs qui atteignent au moins 6,5 points; seuls leurs points totaux sont affichés, sans points détaillés par action. La présence et le titre d'Homme du match ne sont pas répétés dans ces lignes. La section est masquée si personne n'atteint ce seuil. La carte de l'Homme du match affiche les buts et passes seulement s'il en a, ainsi que son total de points.

Les migrations `20261211130000_scoring_rules_and_invites.sql` et `20261211135000_validate_scoring_events.sql` ajoutent le barème configurable, les événements de carton/clean sheet et leurs validations. Déployez également `supabase/functions/invite-admin` comme Edge Function `invite-admin`. Ajoutez `https://football-pisale.vercel.app/?invite=accept` aux URL de redirection autorisées dans **Authentication → URL Configuration**. Configurez un fournisseur SMTP pour l'envoi fiable des invitations en production; la fonction s'appuie sur le service d'e-mail Supabase Auth.

## 4. Lancer en local

Utilisez l'extension **Live Server** de VS Code ou un serveur statique local. N'ouvrez pas simplement `index.html` en `file://`, car le service worker et certaines fonctionnalités du navigateur nécessitent HTTP/HTTPS.

## Installer l'application

Après l'ouverture d'un match, Football Pisale propose l'installation. Chrome et Edge affichent leur boîte de dialogue native si le navigateur autorise l'installation; la personne doit toujours la confirmer. Si ce dialogue n'est pas disponible, le bouton affiche les étapes d'installation propres au navigateur. Sur iPhone/iPad, utilisez Safari puis **Partager → Sur l'écran d'accueil**; un site web ne peut pas installer une application sans l'accord du navigateur.

## 5. Déployer sur Vercel

1. Poussez le dossier vers un dépôt GitHub.
2. Dans Vercel, importez le dépôt.
3. Framework preset : **Other**.
4. Build command : vide / none. Output directory : `.`.
5. Déployez.

Le projet utilise `config.js` pour les identifiants publics Supabase. Vous pouvez aussi remplacer ce fichier par une étape de configuration adaptée à votre workflow de déploiement. La clé publique Supabase n'est pas un secret ; la sécurité repose sur les politiques RLS du fichier SQL.

## Fonctionnement des matchs

1. L'administrateur crée un brouillon avec la date, les équipes distinctes et le lieu facultatif, puis coche les joueurs présents pour chaque équipe.
2. Il saisit le score final. Le site génère exactement une fiche par but, avec joueurs de l'équipe concernée, type de but et passe facultative. Il peut aussi enregistrer les cartons et les joueurs récompensés pour un clean sheet.
3. Le buteur ne peut pas s'assister lui-même; une passe liée doit être faite par un autre joueur de la même équipe.
4. Les contributions utilisent le barème géré par le propriétaire; les égalités sont affichées et le choix officiel de l'Homme du match reste manuel.
5. L'administrateur vérifie le résumé et publie le match. Les statistiques publiques sont calculées depuis les événements publiés et les joueurs sélectionnés présents.
6. Après publication, le site affiche le lien permanent et les actions Copier, WhatsApp et Voir le match.

Chaque étape enregistre les changements dans le brouillon. Les brouillons et leurs statistiques restent privés; reprendre un brouillon permet de continuer à l'étape du score si ses scores n'ont pas encore été enregistrés.

Chaque match publié est accessible par `?match=<UUID>` à la racine du site, par exemple `https://votre-site.vercel.app/?match=<UUID>`. L'UUID existant du match est stable : modifier le match ne change donc pas son lien. Les URLs `?team=<UUID>` et `?player=<UUID>` ouvrent également les profils publics correspondants. Les routes de match ne renvoient que des matchs publiés; un brouillon n'est pas accessible publiquement.

Les migrations `20261209120000_phase1_integrity.sql`, `20261209143000_guided_match_workflow.sql`, `20261209160000_team_player_profiles.sql`, `20261210153212_player_starter_flag.sql`, `20261210164500_positions_installations_match_deletion.sql`, `20261211100000_admin_access_management.sql`, `20261211103000_match_link_views.sql`, `20261211111500_match_participants.sql`, `20261211112000_public_match_participants.sql`, `20261211130000_scoring_rules_and_invites.sql`, `20261211135000_validate_scoring_events.sql`, `20261212120000_own_goal_scoring.sql`, `20261215150000_presence_scoring.sql` et `20261216150000_monthly_award_selections.sql` ajoutent les validations d'intégrité, le flux guidé, les champs facultatifs de logo d'équipe, photo et poste des joueurs, les fonctions d'administration, le suivi des vues, la sélection des joueurs présents, leur lecture publique, le barème configurable, les validations des événements et l'enregistrement sécurisé des récompenses mensuelles confirmées. La migration des profils crée aussi le bucket public `football-media`; seuls les administrateurs approuvés peuvent y téléverser, modifier ou supprimer des fichiers. Exécutez chaque migration une seule fois dans **Supabase → SQL Editor**, dans l'ordre de leur nom. Elles préservent les enregistrements existants; la première s'arrête sans supprimer de données si elle trouve des historiques invalides.

## Administration

Après connexion avec un compte approuvé, l'administrateur arrive directement dans le tableau de bord. Les sections Équipes, Joueurs, Historique des matchs et Enregistrer un match utilisent les tables existantes. L'ajout et la modification des joueurs se font dans une fenêtre modale; la fiche enregistre le poste choisi et l'attribut titulaire/remplaçant. Le propriétaire peut gérer le barème, plafonner les points affichés par joueur et envoyer une invitation d'administration depuis Gestion des accès. Les nouveaux administrateurs définissent leur mot de passe depuis le lien d'invitation.

Les cartes et classements du tableau de bord sont calculés à partir des enregistrements Supabase. Les résultats et performances publiques excluent les brouillons. Le barème est lisible publiquement mais seul le propriétaire peut le modifier; les invitations ne peuvent attribuer que le rôle administrateur.

Le schéma enregistre les présences dans `match_participants`; les présences publiées alimentent le nombre de matchs joués et ajoutent 6 points (barème modifiable) au total du joueur. Les buts, passes, cartons et clean sheets sont calculés depuis les événements. Un but contre son camp est crédité au score de l'équipe adverse, mais n'augmente pas le compteur de buts du joueur; son auteur reçoit le nombre de points configuré par le propriétaire (−2 par défaut). Le plafond de score s'applique au total de points affiché pour un joueur dans les classements et les profils. Un clean sheet ne peut être attribué qu'à un joueur d'une équipe qui n'a concédé aucun but. Le barème par défaut est 6 points par présence, 2 points par but en jeu ouvert ou sur penalty/coup franc, 1 pour un corner, 1,5 pour une passe et un clean sheet, 5 pour l'Homme du match, −1 pour un carton jaune, −2 pour un carton rouge, avec un maximum de 10 points. Les faits de match publics listent pour les trois meilleurs joueurs ayant au moins 6,5 points chaque but avec son type et son passeur, chaque passe décisive et les autres événements, sans afficher leurs points individuels; seule leur somme est affichée. La présence et la mention Homme du match ne sont pas répétées. La section est masquée si personne n'atteint le seuil. La carte de l'Homme du match indique ses buts, passes et points. Les biographies d'équipe et un calendrier de rencontres à venir ne sont pas pris en charge.

## Structure

```text
football-pisale/
├── index.html
├── package.json
├── package-lock.json
├── styles.css
├── admin.css
├── design-system.css
├── football-redesign.css
├── app.js
├── config.js
├── api/
│   └── match-preview.js
├── manifest.webmanifest
├── sw.js
├── assets/
│   ├── favicon.svg
│   ├── app-icon-192.png
│   ├── app-icon-512.png
│   ├── social-preview.png
│   └── stadium-banner.svg
└── supabase/
    ├── schema.sql
    ├── migrations/
    │   ├── 20261209120000_phase1_integrity.sql
    │   ├── 20261209143000_guided_match_workflow.sql
    │   ├── 20261209160000_team_player_profiles.sql
    │   ├── 20261210153212_player_starter_flag.sql
    │   ├── 20261210164500_positions_installations_match_deletion.sql
    │   ├── 20261211100000_admin_access_management.sql
    │   ├── 20261211103000_match_link_views.sql
    │   ├── 20261211111500_match_participants.sql
    │   ├── 20261211112000_public_match_participants.sql
    │       ├── 20261211130000_scoring_rules_and_invites.sql
    └── 20261211135000_validate_scoring_events.sql
    └── functions/
        └── invite-admin/
            └── index.ts
```

## Limites connues du starter

- Les liens directs de match gardent leur format `/?match=<id>`. Les liens copiés ou partagés depuis l'application passent par une fonction Vercel qui fournit aux robots sociaux un aperçu Open Graph avec les équipes, la date et une image personnalisée du score final; les événements restent à découvrir sur la fiche. Les visiteurs sont redirigés vers le lien direct. Si le domaine de production change, définissez `PUBLIC_SITE_URL` dans les variables d'environnement Vercel.
- Le service worker met en cache les fichiers de l'application, mais les données Supabase nécessitent une connexion Internet. IndexedDB/offline-first pourra être ajouté dans une prochaine étape.
- Les invitations par e-mail nécessitent la fonction Edge déployée, une URL de redirection autorisée dans Supabase Auth et un fournisseur SMTP configuré pour l'envoi en production.
- Les logos et photos nécessitent l'application de la migration `20261209160000_team_player_profiles.sql`; titulaire/remplaçant nécessite `20261210153212_player_starter_flag.sql`. Les images envoyées depuis le formulaire sont redimensionnées à 1280 pixels maximum et converties en WebP lorsque le navigateur le permet. Lorsqu'une image gérée par l'application est remplacée ou supprimée, l'ancien fichier est également supprimé du stockage.

## Résumé mensuel

La page publique **Mois** affiche toujours le mois en cours (données jusqu'à aujourd'hui, calendrier Europe/Paris) ainsi que les mois précédents contenant des matchs publiés. Les statistiques et les trois catégories de candidats du mois en cours restent provisoires. Pour les mois terminés, le propriétaire peut sélectionner un ou plusieurs gagnants par catégorie et confirmer les récompenses officielles; les candidats automatiques ne deviennent jamais officiels sans confirmation. Les visiteurs peuvent consulter les statistiques finales et le statut des récompenses. Les badges sur les noms indiquent uniquement les récompenses officielles cumulées (avec un multiplicateur après plusieurs victoires). Les archives sont accessibles par `?month=YYYY-MM`. Appliquez `supabase/migrations/20261216150000_monthly_award_selections.sql` pour activer le stockage et la confirmation des récompenses.

## Notifications push

Appliquez `supabase/migrations/20261229130000_web_push_notifications.sql`, puis déployez la fonction Edge `push-notifications`.

Configurez les secrets Supabase suivants :

```text
VAPID_PUBLIC_KEY
VAPID_PRIVATE_KEY
VAPID_SUBJECT=mailto:administrateur@votre-domaine.fr
PUSH_CRON_SECRET
```

Ajoutez la même valeur publique `VAPID_PUBLIC_KEY` dans `window.APP_CONFIG.VAPID_PUBLIC_KEY` de `config.js`. Ne placez jamais `VAPID_PRIVATE_KEY` ni `PUSH_CRON_SECRET` dans le frontend.

La fonction Edge enregistre les abonnements, désactive les appareils, envoie les notifications de match/joueur et traite les campagnes mensuelles. Les abonnements expirés (404/410) sont désactivés et les livraisons sont enregistrées dans Supabase.

Configurez quotidiennement un pg_cron ou une tâche planifiée Supabase appelant la fonction Edge `push-notifications` avec l'action `monthly_summary`. La fonction vérifie la date calculée Europe/Paris, l'existence de la publication mensuelle et l'unicité de la campagne avant tout envoi.

Les notifications Web Push nécessitent HTTPS et un navigateur/service worker compatible. Sur iPhone/iPad, les notifications push nécessitent iOS/iPadOS 16.4 ou plus récent, Safari, et l'installation du PWA sur l'écran d'accueil.

Les campagnes sont réclamées atomiquement par la base. Les campagnes `failed` sont réessayables; `sent` et `partial` ne le sont pas automatiquement afin d'éviter les doublons. Les échecs temporaires d'une campagne `partial` ne sont donc pas réessayés. Une nouvelle tentative d'une campagne `failed` ne renvoie pas aux appareils déjà livrés ou expirés; elle réessaie uniquement les abonnements en échec qui sont encore actifs. Les tentatives successives sont conservées dans `notification_delivery_attempts`, tandis que `notification_deliveries` conserve le résultat actuel par appareil. Une campagne `sending` possède un bail de dix minutes, renouvelé pendant l'envoi; après expiration, une nouvelle tentative peut reprendre la campagne en ignorant les livraisons déjà réussies ou expirées.
