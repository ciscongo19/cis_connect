-- CreateTable
CREATE TABLE `contact_requests` (
    `id` VARCHAR(30) NOT NULL,
    `kind` ENUM('DIRECT', 'GROUP_JOIN', 'GROUP_INVITE') NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `from_user_id` VARCHAR(30) NOT NULL,
    `to_user_id` VARCHAR(30) NULL,
    `conversation_id` VARCHAR(30) NULL,
    `message` VARCHAR(500) NULL,
    `responded_by_id` VARCHAR(30) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `responded_at` DATETIME(3) NULL,

    INDEX `contact_requests_to_user_id_status_idx`(`to_user_id`, `status`),
    INDEX `contact_requests_from_user_id_status_idx`(`from_user_id`, `status`),
    INDEX `contact_requests_conversation_id_status_idx`(`conversation_id`, `status`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `contact_requests` ADD CONSTRAINT `contact_requests_from_user_id_fkey` FOREIGN KEY (`from_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `contact_requests` ADD CONSTRAINT `contact_requests_to_user_id_fkey` FOREIGN KEY (`to_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `contact_requests` ADD CONSTRAINT `contact_requests_responded_by_id_fkey` FOREIGN KEY (`responded_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `contact_requests` ADD CONSTRAINT `contact_requests_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
