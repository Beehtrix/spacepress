CREATE TABLE `{prefix}sp_sessions` (
	`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
	`tokenHash` VARCHAR(64) NOT NULL,
	`owner` VARCHAR(64) NOT NULL,
	`name` LONGTEXT DEFAULT ('') NOT NULL,
	`expiresAt` CHAR(24) NOT NULL,
	`author` BIGINT,
	`createdAt` CHAR(24) DEFAULT '1970-01-01T00:00:00.000Z' NOT NULL,
	`updatedAt` CHAR(24) DEFAULT '1970-01-01T00:00:00.000Z' NOT NULL,
	PRIMARY KEY (`id`),
	UNIQUE KEY `tokenHash_unique` (`tokenHash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
--> statement-breakpoint
CREATE TABLE `{prefix}sp_notes` (
	`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
	`owner` VARCHAR(64) NOT NULL,
	`body` LONGTEXT DEFAULT ('') NOT NULL,
	`title` VARCHAR(120) DEFAULT '' NOT NULL,
	`pinned` TINYINT(1) DEFAULT 0 NOT NULL,
	`author` BIGINT,
	`createdAt` CHAR(24) DEFAULT '1970-01-01T00:00:00.000Z' NOT NULL,
	`updatedAt` CHAR(24) DEFAULT '1970-01-01T00:00:00.000Z' NOT NULL,
	`deletedAt` CHAR(24),
	`deletedBy` BIGINT,
	`deletedGroup` VARCHAR(36),
	`_live` TINYINT(1) DEFAULT 1,
	PRIMARY KEY (`id`),
	KEY `deletedAt_idx` (`deletedAt`),
	KEY `owner_queried` (`owner`),
	KEY `pinned_queried` (`pinned`),
	KEY `updatedAt_queried` (`updatedAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `{prefix}sp__revisions` (
	`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
	`collection` VARCHAR(64) NOT NULL,
	`pk` VARCHAR(191) NOT NULL,
	`version` BIGINT DEFAULT 1 NOT NULL,
	`op` VARCHAR(16) DEFAULT 'update' NOT NULL,
	`at` CHAR(24) NOT NULL,
	`userId` BIGINT,
	`schemaMigration` VARCHAR(191),
	`row` LONGTEXT NOT NULL,
	`changed` LONGTEXT,
	PRIMARY KEY (`id`),
	KEY `row` (`collection`, `pk`),
	UNIQUE KEY `row_version` (`collection`, `pk`, `version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
