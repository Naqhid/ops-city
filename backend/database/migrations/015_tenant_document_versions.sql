-- Add retained metadata and archive state to tenant documents.
ALTER TABLE `TenantAttachment`
  ADD COLUMN `Description` TEXT NULL,
  ADD COLUMN `EffectiveDate` DATE NULL,
  ADD COLUMN `ExpiryDate` DATE NULL,
  ADD COLUMN `VisibilityLevel` VARCHAR(30) NOT NULL DEFAULT 'Organization',
  ADD COLUMN `Version` INT NOT NULL DEFAULT 1,
  ADD COLUMN `PreviousAttachmentID` INT NULL,
  ADD COLUMN `IsArchived` TINYINT(1) NOT NULL DEFAULT 0,
  ADD KEY `idx_tenantattachment_expiry` (`TenantID`, `ExpiryDate`),
  ADD KEY `idx_tenantattachment_version` (`TenantID`, `PreviousAttachmentID`, `Version`);
