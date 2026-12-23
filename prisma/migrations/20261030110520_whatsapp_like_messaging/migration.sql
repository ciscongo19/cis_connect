-- AlterTable
ALTER TABLE `conversation_members` ADD COLUMN `archived` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `messages` ADD COLUMN `forwarded` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `message_user_states` (
    `message_id` VARCHAR(30) NOT NULL,
    `user_id` VARCHAR(30) NOT NULL,
    `starred_at` DATETIME(3) NULL,
    `hidden_at` DATETIME(3) NULL,

    INDEX `message_user_states_user_id_starred_at_idx`(`user_id`, `starred_at`),
    PRIMARY KEY (`message_id`, `user_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `message_user_states` ADD CONSTRAINT `message_user_states_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message_user_states` ADD CONSTRAINT `message_user_states_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
