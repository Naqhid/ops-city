-- Restore the TenantAttachment table when it is missing (seen on the Linux server, where table names
-- are case-sensitive and `TenantAttachment` did not exist). Same definition as database/avion_mysql.sql.
-- Runs before 015, which adds the document-version columns to this table.
-- Does nothing when the table already exists. Rollback: DROP TABLE TenantAttachment (only if it is empty).

CREATE TABLE IF NOT EXISTS `TenantAttachment` (
  `ID` int NOT NULL AUTO_INCREMENT,
  `Name` LONGTEXT NOT NULL,
  `TenantID` int NOT NULL,
  `ContentType` LONGTEXT NULL,
  `Data` LONGBLOB NULL,
  `TypeID` int NULL,
  `Title` VARCHAR(150) NULL,
  `UpdatedDate` DATETIME NULL,
  PRIMARY KEY (`ID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
