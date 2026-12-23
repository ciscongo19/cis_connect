# CIS Connect

Plateforme privée de communication interne de **CIS Congo** : messagerie instantanée, groupes, annonces officielles, partage de documents, notifications et administration. Application web **installable comme application mobile (PWA)** sur Android, iOS et ordinateur.

| | |
|---|---|
| Interface + API | Next.js 16 (App Router, Cache Components) · React 19 · TypeScript strict · Tailwind CSS 4 |
| Temps réel | Socket.IO (même processus que Next.js, authentifié par cookie de session) |
| Données | MySQL (`cis_connect`) via Prisma 7 + adapter MariaDB |
| Sécurité | Argon2id · sessions opaques en base · Zod · CSRF par origine · journal d'audit chaîné HMAC |
| Mobile | Manifest PWA · Service Worker (`public/sw.js`) · Web Push (VAPID) · interface responsive |

---

## 1. Démarrage rapide

Prérequis : Node.js ≥ 20, MySQL 5.7+ / 8 (ou MariaDB 10.6+).

```bash
npm install                # génère aussi le client Prisma
cp .env.example .env       # puis renseigner DATABASE_URL, AUDIT_SECRET, clés VAPID
npm run db:migrate         # crée les 21 tables dans cis_connect
npm run db:seed            # rôles, permissions, services, comptes de démonstration
npm run dev                # http://localhost:3100 (variable PORT)
```

Comptes de démonstration (mot de passe `CisConnect2026`, modifiable via `SEED_PASSWORD`) :

| Rôle | E-mail |
|---|---|
| Superadministrateur | admin@cis-congo.cg |
| Direction | dg@cis-congo.cg |
| Responsable de service | it@cis-congo.cg |
| Collaborateur | dev@cis-congo.cg · finance@cis-congo.cg · rh@cis-congo.cg |
| Auditeur | audit@cis-congo.cg |

> ⚠️ Changez ou supprimez ces comptes avant toute mise en production.

Générer des clés VAPID : `npx web-push generate-vapid-keys`.

### Note MySQL / WAMP
Si le moteur par défaut du serveur est **MyISAM** (cas de WAMP), les clés étrangères et transactions ne fonctionnent pas. La migration initiale force `ENGINE=InnoDB` ; pour les migrations futures, réglez `default_storage_engine=InnoDB` dans `my.ini` (ou ajoutez `ENGINE=InnoDB` au SQL généré avec `prisma migrate dev --create-only`).

### Tester sur téléphone en réseau local
Lancer `npm run dev`, puis ouvrir `http://<adresse-du-poste>:3100` sur le téléphone : les adresses réseau du poste sont autorisées automatiquement au démarrage (`DEV_ORIGINS` reste disponible pour un autre hôte, par exemple un tunnel). Les notifications push et l'installation exigent HTTPS (sauf `localhost`) : utilisez un tunnel HTTPS ou l'environnement de recette.

---

## 2. Architecture (Domain-Driven Design)

```
server.ts                       Point d'entrée : HTTP unique → Next.js + Socket.IO, tâche de conservation
prisma/                         schema.prisma, migrations, seed
public/sw.js                    Service Worker (cache de la coque, hors-ligne, push)
src/
├── shared/                     Noyau partagé (shared kernel)
│   ├── domain/                 DomainError, rôles/permissions, Actor
│   ├── application/            Ports transverses (Clock, AuditLogger, RealtimePublisher, PushSender…)
│   └── infrastructure/         Prisma, audit HMAC, hub temps réel, Web Push, cookie de session
├── modules/                    Contextes délimités (bounded contexts)
│   ├── identity/               Comptes, authentification, sessions, invitations, profil
│   ├── organization/           Services/départements, paramètres de la plateforme, statistiques
│   ├── messaging/              Conversations, messages, accusés, réactions, recherche, conservation
│   ├── documents/              Politique de fichiers, stockage privé, bibliothèque
│   ├── announcements/          Annonces officielles et accusés de lecture
│   ├── notifications/          Centre de notifications, règles push (DND, écran verrouillé)
│   └── audit/                  Consultation et vérification du journal
│       └── <module>/{domain, application, infrastructure}
├── container.ts                Racine de composition (injection des dépendances)
├── realtime/                   Serveur Socket.IO + contrat d'évènements typé (partagé client/serveur)
├── server/                     Adaptateurs de présentation serveur (garde des pages, HTTP → domaine)
├── app/                        Pages (App Router) et Route Handlers `/api/*`
└── ui/                         Composants React (shell, messagerie, admin, PWA…)
```

**Règles de dépendance** : `domain` ne dépend de rien d'externe (testable sans base) ; `application` orchestre les cas d'usage via des **ports** (interfaces de repositories, horloge, temps réel…) ; `infrastructure` implémente ces ports avec Prisma/Node ; la présentation (`app`, `server`, `ui`) n'appelle que la couche application via `container()`.

Exemples de règles portées par le domaine : verrouillage du compte après N échecs (`User`), accès réservé aux membres actifs et gestion réservée aux administrateurs du groupe (`Conversation`), fenêtre de modification et suppression logique (`Message`), signature binaire des fichiers (`file-policy`), publication des annonces par périmètre (`announcement`), absence de contenu sur écran verrouillé par défaut (`notification`).

### Flux d'envoi d'un message (§5.1 du cahier des charges)
1. session vérifiée (cookie HttpOnly → table `sessions`) → 2. appartenance à la conversation → 3. validation (Zod + domaine) → 4. fichiers vérifiés puis stockés hors `public/` → 5. **transaction MySQL** (message + pièces jointes + accusés) → 6. réponse au client → 7. diffusion Socket.IO aux seuls membres → 8. notifications de mention et push aux destinataires hors ligne (selon sourdine/DND).

Statuts : `En cours d'envoi` et `Échec` (côté client, avec « Réessayer ») → `Envoyé` (enregistré en base) → `Distribué` (accusé émis par l'appareil destinataire via Socket.IO) → `Lu` (conversation ouverte et visible).

---

## 3. Fonctionnalités

- **Messagerie** : conversations privées et groupes, réponses, réactions, modification (15 min, paramétrable), suppression logique, épinglage, mentions `@prenom.nom`, indicateur de saisie, accusés d'envoi/distribution/lecture, compteurs non lus, recherche par mot et période limitée aux conversations de l'utilisateur.
- **Groupes** : chacun peut en créer et en devient l'administrateur (comme sur WhatsApp) ; description et règles, nomination d'autres administrateurs, ajout/retrait, « seuls les admins écrivent », départ, transfert automatique au départ du créateur, épingler/sourdine. **L'administrateur du système n'a aucun droit sur un groupe dont il n'est pas administrateur, et ne lit jamais une conversation dont il n'est pas membre.**
- **Annonces officielles** : priorité (information/important/urgent), ciblage entreprise ou service, accusé de lecture, statistiques de lecture, archivage et recherche.
- **Documents** : PDF, images, bureautique, ZIP ; contrôle d'extension, de taille, de quota **et du contenu réel** (magic bytes) ; type MIME imposé par le serveur ; téléchargement uniquement pour les membres ; bibliothèque filtrable.
- **Notifications** : centre de notifications, toasts temps réel, push PWA, mode Ne pas déranger, aperçu sur écran verrouillé désactivé par défaut, pastille sur l'icône de l'application.
- **Présence** : en ligne / absent (inactivité, onglet masqué) / ne pas déranger / hors ligne — indicative, non garantie.
- **Administration** : supervision (comptes, volumes, sessions, échecs de connexion, stockage), utilisateurs (création avec lien d'activation, invitations, rôles, désactivation immédiate avec révocation des sessions et coupure du temps réel, lien de réinitialisation), services et matrice rôles/permissions, paramètres de sécurité, journal d'audit filtrable avec vérification d'intégrité.
- **Historique des groupes** : un membre ne voit que ce qui a été envoyé depuis son arrivée (fil, aperçu et non-lus, recherche, messages importants, fichiers, citations, temps réel, actions par identifiant). S'il quitte le groupe puis revient, la date repart de son retour. La règle est portée par `Conversation.canSeeMessage`.
- **Sécurité renforcée** : CSP sans ressource externe, isolation d'origine, adresse IP non falsifiable pour les limites anti-abus (`TRUST_PROXY=1` uniquement derrière Nginx), requêtes limitées en taille, API non mises en cache, mots de passe courants refusés, démarrage refusé en production si les secrets sont absents. Ctrl+I, F12 et les raccourcis voisins sont bloqués à titre dissuasif (`NEXT_PUBLIC_ALLOW_DEVTOOLS=1` pour développer) : aucune protection n'en dépend.
- **Permissions modulaires** (`/admin/permissions`) : les fonctions sont regroupées par module (Messagerie, Appels et réunions, Statuts, Annonces, Administration, Sécurité et audit) dans un catalogue unique, `PERMISSION_MODULES` (`shared/domain/access.ts`). Chaque utilisateur peut recevoir ou perdre une permission ou un module entier, indépendamment de son rôle ; l'effet est immédiat et tracé. Garde-fous : on ne modifie pas ses propres droits, on n'accorde que ce qu'on détient, et les permissions ou comptes sensibles exigent `admins.manage`.
- **Vu unique** : une photo ou un message vocal s'ouvre une seule fois par destinataire, sans téléchargement, transfert ni accès par la bibliothèque ; le fichier est effacé quand tous l'ont ouvert (14 jours au plus).
- **Statuts** : texte sur fond coloré ou image, visibles 24 h par les personnes ayant une discussion ou un groupe en commun avec l'auteur ; « Vu par » et réponse en message privé.
- **Réunions** (`/reunions`) : réunion immédiate ou programmée, lien `/reunions/abc-defg-hij` à copier ou envoyer dans une discussion. Tout utilisateur connecté qui a le lien peut entrer. Audio, vidéo et partage d'écran en WebRTC maillé : 8 participants maximum.
- **Mentions** : `@prenom.nom` pour une personne, `@tous` pour le groupe, `@nom.du.groupe` pour un de vos groupes (proposés à la saisie de @). Les membres du groupe mentionné absents de la discussion reçoivent une notification, sans le contenu du message.
- **Icône de groupe** : modifiable par les administrateurs du groupe, qui peuvent aussi supprimer tout message.
- **Accusés** : ✓ envoyé, ✓✓ distribué (dès que le destinataire se connecte), ✓✓ bleu lu (discussion ouverte).
- **Logique WhatsApp** :
  - liste avec filtres *Toutes / Non lues / Groupes / Importants*, épinglées en tête, coches ✓/✓✓ du dernier message, menu par discussion (clic droit ou appui long) ;
  - **archivage** : désépingle ; un nouveau message ressort la discussion, sauf en sourdine ;
  - fil : bulles avec queue, heure et coches dans la bulle, fond à motif, dates en pastille, séparateur « N messages non lus » à l'ouverture, bouton ⬇ avec compteur, « en ligne / vu aujourd'hui à… » ;
  - actions par message :
    - **Transférer** vers 1 à 5 discussions (copie des pièces jointes, mention « Transféré ») ;
    - **Messages importants ⭐**, personnels, avec une page dédiée ;
    - **Supprimer pour moi** ou **pour tout le monde** (auteur sous 48 h, administrateur du groupe à tout moment) ;
    - **Infos du message** (lu par / distribué à, avec les heures ; auteur uniquement).
- **Apparence** : espace dédié dans la barre latérale (icône palette) avec aperçu en direct, cadrans de thème (sombre, clair, système), 6 couleurs unies et 6 dégradés (CIS Prestige, Aurore, Océan, Coucher de soleil, Lagon, Nébuleuse) appliqués aux boutons, à la sélection, aux bulles envoyées et à un halo d'ambiance ; préférence enregistrée sur le compte.
- **Mobile / PWA** : installable, navigation basse, fil de discussion plein écran, zones sûres (encoche), page hors-ligne, mise à jour proposée à l'utilisateur.

### Comptes et arrivée dans les groupes

1. **Créer un compte** : lien sur la page de connexion → `/inscription`. Chacun se connecte ensuite avec son e-mail (identifiant) et son mot de passe. Rôle par défaut : Collaborateur.
2. **La personne a un compte** : un administrateur du groupe l'ajoute depuis le panneau du groupe ; ajout direct si elle est déjà en relation avec lui (demande acceptée ou conversation commune), invitation à accepter sinon.
3. **La personne n'a pas de compte** : *Inviter* (en choisissant un groupe que l'on administre), ou depuis un groupe « Lui envoyer un lien d'invitation ». Le lien personnel (7 jours) se partage par WhatsApp, SMS, e-mail ou le partage du téléphone ; à la création du compte, la personne est connectée et arrive directement dans le groupe. Le bouton *Lien d'inscription* partage simplement l'adresse de la page « Créer un compte ».

Paramètres (*Administration → Sécurité → Inscription*) : activer/désactiver le lien, **limiter aux domaines e-mail de l'entreprise** (recommandé si l'application est exposée sur Internet, car un compte donne accès à l'annuaire), exiger la **validation par un administrateur** (comptes « En attente » à valider dans *Utilisateurs*). Une invitation vaut validation. Les inscriptions sont limitées à 5 par heure et par adresse IP.

Aucun e-mail n'est envoyé par l'application : l'administrateur transmet les liens (activation 72 h, invitation 7 jours) lui-même.

---

## 4. Rôles et permissions

| Permission | Super-admin | Admin CIS | Direction | Resp. service | Collaborateur | Auditeur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `admins.manage` — rôles sensibles | ✔ | | | | | |
| `users.manage` | ✔ | ✔ | | | | |
| `departments.manage` | ✔ | ✔ | | | | |
| `settings.manage` | ✔ | ✔ | | | | |
| `stats.read` | ✔ | ✔ | ✔ | | | |
| `audit.read` | ✔ | ✔ | | | | ✔ |
| `announcements.publish` (entreprise) | ✔ | | ✔ | | | |
| `announcements.publish.department` | ✔ | | | ✔ | | |
| `groups.create` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `directory.all` — voir tous les comptes | ✔ | ✔ | | | | |
| `messages.send` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

**Visibilité des collaborateurs** : sans `directory.all`, un utilisateur ne voit (annuaire, recherche, nouvelle discussion, ajout à un groupe) que les personnes partageant au moins un groupe avec lui — personne tant que l'administration ne l'a ajouté à aucun groupe. Les conversations privées déjà existantes restent accessibles.

La matrice est stockée en base (`role_permissions`) et chargée à chaque requête ; après modification de `shared/domain/access.ts`, lancer `npm run db:permissions`. **Chaque action est vérifiée côté serveur** (Route Handlers, pages, Socket.IO) ; masquer un bouton n'est jamais la protection. Principe de confidentialité : aucune permission ne donne accès aux conversations d'autrui ni à la gestion d'un groupe : seul le rôle tenu dans le groupe compte (créateur ou administrateur nommé), y compris pour l'administrateur du système.

---

## 5. API

Toutes les routes sont JSON, authentifiées par le cookie de session (sauf `auth/*`), et les requêtes modifiantes exigent une origine identique (CSRF). Erreurs : `{ error, code }` avec 401/403/404/409/422/429.

| Méthode | Route | Rôle |
|---|---|---|
| POST | `/api/auth/login` · `/api/auth/logout` | Connexion (limitée + verrouillage) / déconnexion |
| POST | `/api/auth/register` | Inscription libre (si autorisée) ; ouvre la session si le compte est actif |
| POST | `/api/auth/activate` · `/api/auth/invitation` | Activation ou réinitialisation · acceptation d'invitation (entrée dans le groupe + session) |
| GET | `/api/admin/groups` | Tous les groupes (sans contenu), pour l'ajout de collaborateurs par l'administration |
| GET/PATCH | `/api/me/profile` · PATCH `/api/me/preferences` · POST `/api/me/password` | Profil, présence/push, mot de passe |
| GET · DELETE | `/api/me/sessions` · `/api/me/sessions/:id` | Sessions actives, révocation |
| POST · DELETE | `/api/me/push` | Abonnement push de l'appareil |
| GET | `/api/me/counters` | Non lus, notifications, accusés en attente |
| GET | `/api/users?q=&department=` | Annuaire |
| GET · POST | `/api/conversations` | Liste · ouvrir un privé `{type:"DIRECT",userId}` ou créer un groupe |
| GET · PATCH | `/api/conversations/:id` | Détail · modifier le groupe |
| GET · POST | `/api/conversations/:id/messages?before=&pinned=1` | Historique paginé · envoi (JSON ou multipart `files`) |
| POST | `/api/conversations/:id/read` | Marquer comme lu |
| PATCH | `/api/conversations/:id/preferences` | Épingler / sourdine |
| POST · PATCH · DELETE | `/api/conversations/:id/members[/:userId]` | Ajouter · rôle · retirer/quitter |
| PATCH · DELETE | `/api/messages/:id` | Modifier · supprimer |
| POST | `/api/messages/:id/reactions` · `/api/messages/:id/pin` | Réaction · épingler |
| GET | `/api/files?kind=&q=&conversation=` · `/api/files/:id[?download=1]` | Bibliothèque · aperçu/téléchargement contrôlé |
| GET · POST | `/api/announcements` · PATCH `/api/announcements/:id` | Liste/publication · archivage |
| POST | `/api/announcements/:id/read` · `/:id/ack` | Lecture · accusé de lecture |
| GET · POST | `/api/notifications` · `/api/notifications/read` | Centre de notifications |
| GET | `/api/search?q=&from=&to=` | Recherche globale |
| | `/api/admin/users`, `/users/:id`, `/users/:id/status`, `/users/:id/reset-link`, `/invitations`, `/departments`, `/settings`, `/stats`, `/audit`, `/audit/verify` | Administration |

### Évènements Socket.IO (`src/realtime/events.ts`)
Serveur → client : `message:new`, `message:updated`, `receipt:updated`, `conversation:updated`, `notification:new`, `announcement:new`, `presence`, `typing`, `session:revoked`.
Client → serveur : `typing`, `delivered`, `presence:idle`, `presence:refresh`, `presence:list`.
La poignée de main vérifie l'origine et la session ; chaque évènement de conversation vérifie l'appartenance ; les sessions sont revalidées toutes les 5 minutes et à la révocation.

---

## 6. Sécurité (correspondance avec le §9 du cahier des charges)

| Exigence | Mise en œuvre |
|---|---|
| HTTPS | Nginx (`deploy/nginx.conf`), HSTS en production, cookie `__Host-` + `Secure` |
| Mots de passe | Argon2id (19 Mio, t=2), politique configurable, jamais stockés en clair |
| Sessions | Jeton aléatoire 256 bits, seul le SHA-256 est en base, HttpOnly, SameSite=Lax, expiration, révocation par appareil |
| Accès conversations/fichiers | Vérification d'appartenance dans chaque cas d'usage ; non-membre → 404 |
| Validation | Zod sur toutes les entrées + invariants du domaine |
| Abus de connexion | Limiteur par IP + verrouillage du compte après N échecs + temps de réponse constant |
| Fichiers | Extension autorisée, taille, quota, signature binaire, nom assaini, stockage hors `public/`, MIME serveur, `nosniff`, CSP `sandbox` |
| Injections SQL / XSS / CSRF | Requêtes paramétrées Prisma ; rendu React échappé (liens `rel=noopener`) ; contrôle d'origine sur toute requête modifiante et sur Socket.IO |
| Journaux protégés | Table en ajout seul, chaîne HMAC (`AUDIT_SECRET`), vérification depuis l'admin |
| Sauvegardes | `scripts/backup.ps1` : dump cohérent + fichiers, AES-256 + HMAC, rotation ; `scripts/restore.ps1` |
| Conservation | `retentionDays` (paramètres sécurité) appliqué chaque jour par le serveur, purge journalisée |
| Notifications | Aucun contenu sur l'écran verrouillé par défaut ; DND respecté |

Le chiffrement **de bout en bout n'est pas implémenté** : TLS protège le transport, les données sont lisibles par le serveur. Cette option demandera une conception dédiée (clés, appareils, sauvegardes).

---

## 7. Production

**Mise en ligne sur un VPS Ubuntu : suivre [deploy/DEPLOIEMENT.md](deploy/DEPLOIEMENT.md)** (`deploy/install.sh`). Ne jamais lancer `npm run db:seed` en production : il crée des comptes de démonstration ; `npm run db:admin` crée le premier administrateur.

```bash
npm ci
npm run db:migrate
npm run build
npm run start              # NODE_ENV=production, port PORT (3000 par défaut derrière Nginx)
```

- Variables : voir `.env.example` (`APP_URL` en `https://…`, `AUDIT_SECRET` long et aléatoire, clés VAPID, `UPLOAD_DIR` sur un disque sauvegardé).
- Service Windows : NSSM (`nssm install CISConnect "C:\Program Files\nodejs\npm.cmd" run start`) ; Linux : systemd ou PM2.
- Reverse proxy : `deploy/nginx.conf` (HTTPS, WebSocket, limite de débit sur la connexion).
- Sauvegardes : tâche planifiée quotidienne `scripts/backup.ps1` avec `BACKUP_PASSPHRASE` ; test de restauration mensuel dans une base séparée (`restore.ps1` restaure par défaut dans `cis_connect_restore`).
- **Plusieurs instances** : le hub temps réel est derrière le port `RealtimePublisher` ; ajouter `@socket.io/redis-adapter` dans `src/realtime/socket-server.ts` et un stockage partagé pour le limiteur de connexion et le registre de présence.

## 8. Qualité

```bash
npm run typecheck   # TypeScript strict
npm run lint        # ESLint (règles Next + React Compiler)
npm test            # tests du domaine (node:test) : accès, verrouillage, fichiers, annonces, notifications…
```

## 9. Évolutions prévues
Appels audio/vidéo et partage d'écran (WebRTC), calendrier, tâches, recherche plein texte dans les documents, assistant IA interne, envoi d'e-mails (invitations), antivirus sur les pièces jointes (ClamAV), chiffrement de bout en bout pour les conversations sensibles.
