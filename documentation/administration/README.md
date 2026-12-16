# Panneau d'administration Etheria

## Objectif
Application web indépendante de Discord, connectée à PostgreSQL par un serveur privé. Le navigateur ne reçoit jamais d'accès direct à la base.

## Première version
- Authentification privée, sans inscription publique.
- Rôles owner et developer vérifiés côté serveur.
- Espace propriétaire distinct.
- Sessions opaques en mémoire, cookies HttpOnly, SameSite Strict et Secure en production.
- Limitation des tentatives de connexion, contrôle d'origine et en-têtes de sécurité.
- Vue générale : disponibilité du serveur, connexion PostgreSQL, latence et volumes des tables connues.
- Consultation des 50 comptes joueurs les plus récents.
- Inspection en lecture seule du schéma PostgreSQL public.
- Aucun mot de passe ou secret renvoyé au navigateur.
- Aucune modification de données, migration automatique ou commande SQL libre.

Les pages Monde & règles et Configuration sont des emplacements préparés. Les formulaires seront ajoutés lorsque les services métier et paramètres persistants correspondants seront définis. Aucun contrôle factice n'est présenté comme fonctionnel.

## Démarrage
Depuis la racine du dépôt :

~~~bash
npm install
npm run admin
~~~

Le serveur écoute sur le port 3001 par défaut. Définir ADMIN_PORT si nécessaire.

## Variables secrètes requises
- DATABASE_URL : URL PostgreSQL serveur, SSL en production.
- ADMIN_SESSION_SECRET : chaîne aléatoire d'au moins 32 caractères.
- ADMIN_USERS_JSON : tableau JSON de comptes privés.
- ADMIN_PORT : facultatif, port HTTP.
- ADMIN_HOST : facultatif, 0.0.0.0 par défaut.

Exemple de structure (valeurs fictives, ne jamais committer de vrais identifiants) :

~~~json
[
  { "username": "proprietaire", "role": "owner", "password": "un-mot-de-passe-long-et-unique" },
  { "username": "developpeur-1", "role": "developer", "password": "un-autre-mot-de-passe-long" }
]
~~~

Chaque mot de passe doit comporter au moins 14 caractères. Le serveur dérive un hash scrypt avec un sel aléatoire au démarrage. Les mots de passe restent uniquement dans le gestionnaire de secrets de l'hébergeur et en mémoire lors du chargement. Utiliser un mot de passe différent par compte.

Générer ADMIN_SESSION_SECRET avec un générateur cryptographiquement sûr, par exemple openssl rand -base64 48.

## Déploiement
Déployer le serveur d'administration comme un processus web séparé du bot. Ne pas exposer directement PostgreSQL. Utiliser HTTPS en production : le cookie devient Secure.

Les secrets de l'interface doivent être accessibles uniquement aux responsables de déploiement autorisés. Les développeurs ne doivent pas recevoir le compte propriétaire. Le rôle owner est vérifié sur chaque route privée côté serveur.

## Limites et prochaines étapes
1. Ajouter un journal d'audit persistant avant d'activer les modifications.
2. Relier lois, pays, institutions, événements et paramètres de simulation à des services métier versionnés.
3. Ajouter prévisualisation, validation, historique et retour arrière pour chaque modification.
4. Ajouter sauvegarde/restauration après validation de la procédure de migrations.
5. Connecter les statistiques détaillées lorsque les tables et règles de calcul seront stabilisées.

Ne pas appliquer de migration automatiquement au démarrage. La base Supabase possède des écarts documentés avec les migrations du dépôt.
