-- AlterTable
ALTER TABLE `meetings` ADD COLUMN `allow_guests` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `chat_enabled` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `ended_at` DATETIME(3) NULL,
    ADD COLUMN `reactions_enabled` BOOLEAN NOT NULL DEFAULT true;
