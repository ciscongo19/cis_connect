-- AlterTable
ALTER TABLE `invitations` ADD COLUMN `conversation_id` VARCHAR(30) NULL;

-- AlterTable
ALTER TABLE `users` MODIFY `status` ENUM('ACTIVE', 'DISABLED', 'PENDING') NOT NULL DEFAULT 'ACTIVE';

-- AddForeignKey
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
