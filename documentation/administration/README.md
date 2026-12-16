# Panneau d'administration privé Etheria

## Objectif

Application web privée, indépendante de Discord, destinée au propriétaire du projet et aux développeurs autorisés. Elle utilise le backend central et la même base PostgreSQL que le bot. Le navigateur n'accède jamais directement à PostgreSQL.

## Fonctions implémentées

### Accès et sécurité
- Authentification privée, sans inscription publique.
- Rôles owner et developer, vérifiés côté serveur.
- Espace propriétaire réservé : gestion des comptes, réinitialisation des mots de passe, export de configuration et restauration d'états antérieurs.
- Mots de passe hachés avec scrypt et sel aléatoire.
- Sessions HttpOnly, SameSite Strict, cookie signé, jeton CSRF, limitation des tentatives de connexion et en-têtes de sécurité.
- Les secrets et mots de passe ne sont jamais renvoyés au navigateur ni enregistrés dans Git.

### Supervision et statistiques
- État du serveur et de PostgreSQL, latence, volumes de tables.
- Comptes, personnages actifs/décédés, compagnons et transactions.
- Joueurs actifs sur 7 jours et total des Teas en circulation, sans modification des soldes.
- Activité quotidienne sur 14 jours : créations de comptes, personnages et transactions.
- Consultation des joueurs et inspection du schéma.
- Diagnostics de présence des tables, RLS et état de préparation des sauvegardes.

### Administration du monde
- Lecture, pause/reprise et réglage explicite de la vitesse de l’horloge mondiale, avec conservation du temps écoulé, contrôle de révision et journalisation.
- Affichage de l’année, du cycle, du jour et de l’heure Etheria depuis le compteur mondial persistant.
- Création, modification, publication et archivage de lois internationales, nationales et locales.
- Gestion du registre des institutions et de leurs compétences.
- Modification des noms/capitales des pays publics et disponibilité comme pays d'origine. Les pays secrets restent masqués ; leur modification est réservée au propriétaire.
- Journal des modifications avec état avant/après et restauration propriétaire pour les catégories prises en charge.

### Compagnons
- Création et modification des fiches d'espèces, régions, éléments, statut éditorial et disponibilité.
- Les transitions de disponibilité respectent les règles du dépôt : approbation préalable et transitions autorisées.
- Contrôle de révision pour éviter d'écraser une modification concurrente.
- Les modifications du catalogue n'altèrent pas les compagnons déjà possédés.

### Paramètres du jeu
- Paramètres JSON versionnés par espace et clé, par exemple economie, calendrier, progression ou compagnons.
- Modification, suppression, historique et restauration.
- Le lecteur commun src/core/game-settings.ts permet aux services métier de consommer ces valeurs avec une valeur de secours.
- Les paramètres ne changent le gameplay que lorsque le service métier correspondant les lit effectivement. Les valeurs sont persistées avant leur raccordement à un module.

## Rôles

| Action | Propriétaire | Développeur |
| --- | --- | --- |
| Tableau de bord, statistiques, diagnostics | Oui | Oui |
| Consulter les joueurs et le schéma | Oui | Oui |
| Modifier lois, institutions et paramètres | Oui | Oui |
| Modifier les espèces du bestiaire | Oui | Oui |
| Modifier les pays publics | Oui | Oui |
| Modifier les pays secrets | Oui | Non |
| Créer/désactiver des comptes administrateurs | Oui | Non |
| Modifier les rôles et réinitialiser les mots de passe | Oui | Non |
| Exporter la configuration | Oui | Non |
| Restaurer les changements audités | Oui | Non |

## Démarrage local

Depuis la racine du dépôt :

~~~bash
npm install
npm run admin
~~~

Le serveur écoute sur le port 3001 par défaut. Définir ADMIN_PORT si nécessaire.

Compilation et lancement :

~~~bash
npm run build
npm run start:admin
~~~

Le répertoire de travail doit être la racine du dépôt pour servir admin/public.

## Variables secrètes requises

- DATABASE_URL : URL PostgreSQL serveur, SSL requis en production.
- ADMIN_SESSION_SECRET : secret aléatoire d'au moins 32 caractères.
- ADMIN_USERS_JSON : comptes bootstrap privés pour le premier démarrage ou avant la migration 0036. Une fois les comptes persistés dans `admin_users`, cette variable peut être retirée.
- ADMIN_PORT : facultatif, 3001 par défaut.
- ADMIN_HOST : facultatif, 0.0.0.0 par défaut.
- NODE_ENV=production en production pour activer le cookie Secure et HSTS.

Exemple de structure uniquement, avec valeurs fictives :

~~~json
[
  { "username": "proprietaire", "role": "owner", "password": "un-mot-de-passe-long-et-unique" },
  { "username": "developpeur-1", "role": "developer", "password": "un-autre-mot-de-passe-long" }
]
~~~

Chaque mot de passe doit comporter au moins 14 caractères. Une fois la migration 0036 appliquée et un propriétaire actif enregistré, les comptes se gèrent dans le panneau sans conserver leurs mots de passe dans les variables d’environnement. Générer ADMIN_SESSION_SECRET avec un générateur cryptographiquement sûr, par exemple :

~~~bash
openssl rand -base64 48
~~~

Après application de la migration 0036, les comptes bootstrap sont ajoutés dans admin_users s'ils n'existent pas. Les mots de passe des comptes déjà créés ne sont pas écrasés au redémarrage : utiliser la fonction de réinitialisation dans le panneau.

## Migrations et état de Supabase

**Ne pas appliquer directement la migration 0036 à la base distante actuelle.**

L'audit du 15 novembre 2026 a constaté que le schéma distant ne contient que les six tables du socle 0001, que le registre distant des migrations est vide et que les migrations 0002 à 0035 ne sont pas présentes. Le dépôt ne possède pas encore d'exécuteur de migrations fiable.

La migration 0036_admin_control_plane.sql dépend notamment des tables countries, world_administrative_areas et des structures de géographie créées par les migrations précédentes. Elle doit être appliquée après reprise contrôlée et validation de 0001 à 0035.

Procédure obligatoire :
1. Vérifier une sauvegarde Supabase restaurable.
2. Enregistrer correctement le socle 0001 existant comme baseline sans rejouer son SQL.
3. Tester 0002 à 0035 dans une base isolée et corriger les écarts.
4. Appliquer les migrations approuvées dans l'ordre.
5. Appliquer 0036_admin_control_plane.sql.
6. Vérifier la connexion, les rôles, RLS, les formulaires et les journaux avant toute ouverture.

Aucune migration n'est lancée automatiquement par le panneau ou au démarrage du bot.

## Export et sauvegardes

L'export depuis le panneau contient les paramètres, les lois, les institutions, les pays, le catalogue d'espèces, les comptes administrateurs sans secrets et un extrait du journal d'audit. **Ce n'est pas une sauvegarde complète de PostgreSQL.**

La sauvegarde complète et la restauration doivent rester gérées par Supabase ou par une procédure pg_dump/restauration testée. Le panneau affiche volontairement l'état de sauvegarde comme non vérifié tant qu'une intégration de sauvegarde restaurable n'est pas configurée.

## Déploiement

Le panneau est déployé comme un projet Vercel Node séparé du bot Discord, connecté au dépôt GitHub `korei1/Etheria-bot` et à la branche `feat/admin-control-panel`.

- Projet Vercel : `etheria-admin`.
- Domaine : `https://etheria-admin-three.vercel.app`.
- Racine : dépôt ; commande de build : `npm run build` ; commande d'installation : `npm install` (aucun `package-lock.json` n'est actuellement versionné).
- Variables Vercel requises : `DATABASE_URL`, `ADMIN_SESSION_SECRET` et `ADMIN_USERS_JSON`, définies côté serveur pour Production et Preview.
- `DATABASE_URL` doit être l'URL PostgreSQL du pooler Supabase, conservée uniquement dans les variables secrètes Vercel. Le navigateur ne reçoit jamais cette valeur.
- L'accès au projet est protégé par l'authentification SSO de l'équipe Vercel, en plus de l'authentification propre au panneau.

Ne pas exposer PostgreSQL directement et ne pas réutiliser les identifiants de connexion d'un joueur.

## Limites fonctionnelles à garder visibles

- Les lois et institutions sont enregistrées dans PostgreSQL et exposées par les repositories src/modules/governance/governance-repository.ts. Les modules Discord doivent appeler ces repositories pour afficher et appliquer les règles. La publication dans le panneau ne crée pas, à elle seule, une nouvelle commande ou un mécanisme de sanction.
- Les paramètres génériques sont accessibles via getGameSetting. Chaque module doit les lire avant qu'ils aient un effet sur la simulation.
- Les sanctions sont des données éditoriales. Leur application doit être réalisée par le futur service de justice, avec ses contrôles et voies de recours.
- Les simulations complexes du monde ne sont pas encore exécutées par ce panneau. Les diagnostics actuels sont en lecture seule.
- Les restaurations sont disponibles pour les modifications auditées prises en charge ; les créations ne sont pas supprimées automatiquement par un bouton de retour arrière.

## Vérifications

Les tests admin-control-plane-migration.test.ts et admin-control-panel-ui.test.ts vérifient le contrat de migration, l'absence de suppressions destructives et le contrat DOM/script de l'interface.

Exécuter :

~~~bash
npm run typecheck
npm run build
npm test
~~~
