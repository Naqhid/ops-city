ALTER TABLE `bank`
  ADD COLUMN `OrganizationID` INT NULL AFTER `BankID`,
  ADD KEY `idx_bank_organization` (`OrganizationID`);
