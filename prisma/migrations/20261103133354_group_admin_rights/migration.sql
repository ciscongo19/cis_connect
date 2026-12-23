-- AlterTable
ALTER TABLE `conversations` ADD COLUMN `only_admins_can_send` BOOLEAN NOT NULL DEFAULT false;

-- Chaque utilisateur peut créer des groupes : groups.create pour tous les rôles.
INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'groups.create';

-- L'administrateur du système n'a plus aucun droit sur les groupes : suppression de groups.manage.any.
DELETE rp FROM `role_permissions` rp JOIN `permissions` p ON p.`id` = rp.`permission_id` WHERE p.`code` = 'groups.manage.any';
DELETE up FROM `user_permissions` up JOIN `permissions` p ON p.`id` = up.`permission_id` WHERE p.`code` = 'groups.manage.any';
DELETE FROM `permissions` WHERE `code` = 'groups.manage.any';
