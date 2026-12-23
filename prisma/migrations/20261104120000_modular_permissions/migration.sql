-- Permissions par module : fichiers, appels, réunions et statuts ne dépendent plus de messages.send,
-- et l'attribution des permissions a sa propre permission. Personne ne perd ni ne gagne un droit.

INSERT IGNORE INTO `permissions` (`id`, `code`, `description`) VALUES
  ('perm_files_send', 'files.send', 'Envoyer des fichiers, des images et des messages vocaux'),
  ('perm_calls_start', 'calls.start', 'Lancer des appels audio et vidéo'),
  ('perm_meetings_create', 'meetings.create', 'Organiser des réunions'),
  ('perm_meetings_join', 'meetings.join', 'Rejoindre des réunions'),
  ('perm_statuses_publish', 'statuses.publish', 'Publier des statuts'),
  ('perm_permissions_manage', 'permissions.manage', 'Attribuer ou retirer des permissions aux utilisateurs');

UPDATE `permissions` SET `description` = 'Envoyer des messages' WHERE `code` = 'messages.send';

-- Fonctions jusqu'ici couvertes par messages.send : accordées aux rôles qui le détiennent.
INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`)
SELECT rp.`role_id`, p.`id`
FROM `role_permissions` rp
JOIN `permissions` source ON source.`id` = rp.`permission_id` AND source.`code` = 'messages.send'
JOIN `permissions` p ON p.`code` IN ('files.send', 'calls.start', 'meetings.create', 'meetings.join', 'statuses.publish');

-- Attribution des permissions : jusqu'ici couverte par users.manage.
INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`)
SELECT rp.`role_id`, p.`id`
FROM `role_permissions` rp
JOIN `permissions` source ON source.`id` = rp.`permission_id` AND source.`code` = 'users.manage'
JOIN `permissions` p ON p.`code` = 'permissions.manage';

-- Ajustements individuels existants : même effet sur les nouvelles permissions.
INSERT IGNORE INTO `user_permissions` (`user_id`, `permission_id`, `effect`)
SELECT up.`user_id`, p.`id`, up.`effect`
FROM `user_permissions` up
JOIN `permissions` source ON source.`id` = up.`permission_id` AND source.`code` = 'messages.send'
JOIN `permissions` p ON p.`code` IN ('files.send', 'calls.start', 'meetings.create', 'meetings.join', 'statuses.publish');

INSERT IGNORE INTO `user_permissions` (`user_id`, `permission_id`, `effect`)
SELECT up.`user_id`, p.`id`, up.`effect`
FROM `user_permissions` up
JOIN `permissions` source ON source.`id` = up.`permission_id` AND source.`code` = 'users.manage'
JOIN `permissions` p ON p.`code` = 'permissions.manage';
