-- AlterTable
ALTER TABLE `conversations` ADD COLUMN `avatar_key` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `message_user_states` ADD COLUMN `viewed_at` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `messages` ADD COLUMN `view_once` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `statuses` (
    `id` VARCHAR(30) NOT NULL,
    `author_id` VARCHAR(30) NOT NULL,
    `text` VARCHAR(700) NULL,
    `background` VARCHAR(20) NULL,
    `storage_key` VARCHAR(191) NULL,
    `mime_type` VARCHAR(120) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `statuses_author_id_expires_at_idx`(`author_id`, `expires_at`),
    INDEX `statuses_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `status_views` (
    `status_id` VARCHAR(30) NOT NULL,
    `user_id` VARCHAR(30) NOT NULL,
    `viewed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `status_views_user_id_idx`(`user_id`),
    PRIMARY KEY (`status_id`, `user_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `meetings` (
    `id` VARCHAR(30) NOT NULL,
    `code` VARCHAR(14) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `description` VARCHAR(1000) NULL,
    `host_id` VARCHAR(30) NOT NULL,
    `starts_at` DATETIME(3) NOT NULL,
    `duration_minutes` INTEGER NOT NULL,
    `reminded_at` DATETIME(3) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `meetings_code_key`(`code`),
    INDEX `meetings_host_id_starts_at_idx`(`host_id`, `starts_at`),
    INDEX `meetings_starts_at_idx`(`starts_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `statuses` ADD CONSTRAINT `statuses_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `status_views` ADD CONSTRAINT `status_views_status_id_fkey` FOREIGN KEY (`status_id`) REFERENCES `statuses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `status_views` ADD CONSTRAINT `status_views_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `meetings` ADD CONSTRAINT `meetings_host_id_fkey` FOREIGN KEY (`host_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
