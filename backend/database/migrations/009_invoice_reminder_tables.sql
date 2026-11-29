CREATE TABLE IF NOT EXISTS `InvoiceDocument` (
  `InvoiceID` BIGINT NOT NULL AUTO_INCREMENT,
  `OrganizationID` INT NOT NULL,
  `DocumentNumber` VARCHAR(40) NOT NULL,
  `DocumentType` VARCHAR(16) NOT NULL,
  `EntityType` VARCHAR(16) NOT NULL,
  `EntityID` VARCHAR(100) NULL,
  `RecipientName` VARCHAR(254) NULL,
  `RecipientEmail` VARCHAR(254) NULL,
  `Currency` VARCHAR(10) NOT NULL,
  `Subtotal` DECIMAL(18,2) NOT NULL DEFAULT 0,
  `Status` VARCHAR(16) NOT NULL DEFAULT 'Draft',
  `VoidedReason` VARCHAR(500) NULL,
  `VoidedAt` TIMESTAMP NULL,
  `VoidedBy` VARCHAR(254) NULL,
  `EmailStatus` VARCHAR(16) NOT NULL DEFAULT 'Not sent',
  `EmailSentAt` TIMESTAMP NULL,
  `EmailRecipient` VARCHAR(254) NULL,
  `CreatedBy` VARCHAR(254) NOT NULL,
  `CreatedAt` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`InvoiceID`),
  UNIQUE KEY `uq_invoice_document_number` (`OrganizationID`, `DocumentNumber`),
  KEY `idx_invoice_org_status` (`OrganizationID`, `Status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `InvoiceLine` (
  `InvoiceLineID` BIGINT NOT NULL AUTO_INCREMENT,
  `InvoiceID` BIGINT NOT NULL,
  `SourceType` VARCHAR(30) NOT NULL,
  `SourceID` BIGINT NOT NULL,
  `Description` VARCHAR(500) NULL,
  `Amount` DECIMAL(18,2) NOT NULL,
  `Currency` VARCHAR(10) NOT NULL,
  PRIMARY KEY (`InvoiceLineID`),
  KEY `idx_invoice_line_invoice` (`InvoiceID`),
  CONSTRAINT `fk_invoice_line_document`
    FOREIGN KEY (`InvoiceID`) REFERENCES `InvoiceDocument` (`InvoiceID`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Reminder` (
  `ReminderID` BIGINT NOT NULL AUTO_INCREMENT,
  `OrganizationID` INT NOT NULL,
  `ReminderType` VARCHAR(40) NOT NULL,
  `EntityType` VARCHAR(30) NOT NULL,
  `EntityID` VARCHAR(100) NOT NULL,
  `Title` VARCHAR(255) NOT NULL,
  `Message` VARCHAR(1000) NOT NULL,
  `DueAt` TIMESTAMP NULL,
  `Status` VARCHAR(16) NOT NULL DEFAULT 'Unread',
  `SnoozedUntil` TIMESTAMP NULL,
  `DismissReason` VARCHAR(500) NULL,
  `DismissedBy` VARCHAR(254) NULL,
  `CreatedAt` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`ReminderID`),
  KEY `idx_reminder_org_status` (`OrganizationID`, `Status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
