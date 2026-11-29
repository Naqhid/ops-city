ALTER TABLE `InvoiceDocument`
  ADD COLUMN `PdfData` LONGBLOB NULL,
  ADD COLUMN `EmailError` VARCHAR(500) NULL;

ALTER TABLE `Reminder`
  ADD UNIQUE KEY `uq_reminder_entity_type` (`OrganizationID`, `ReminderType`, `EntityType`, `EntityID`);

CREATE TABLE IF NOT EXISTS `AgreementDocument` (
  `DocumentID` BIGINT NOT NULL AUTO_INCREMENT,
  `OrganizationID` INT NOT NULL,
  `AgreementID` INT NULL,
  `LeaseID` BIGINT NULL,
  `EntityType` VARCHAR(16) NOT NULL,
  `EntityID` VARCHAR(100) NOT NULL,
  `TemplateName` VARCHAR(150) NOT NULL,
  `TemplateContent` MEDIUMTEXT NOT NULL,
  `DocumentNumber` VARCHAR(40) NOT NULL,
  `PdfData` LONGBLOB NOT NULL,
  `CreatedBy` VARCHAR(254) NOT NULL,
  `CreatedAt` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`DocumentID`),
  UNIQUE KEY `uq_agreement_document_number` (`OrganizationID`, `DocumentNumber`),
  KEY `idx_agreement_document_entity` (`OrganizationID`, `EntityType`, `EntityID`),
  KEY `idx_agreement_document_lease` (`LeaseID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
