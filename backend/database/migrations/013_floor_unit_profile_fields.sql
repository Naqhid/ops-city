-- Persist the descriptive and availability fields used by the React floor/unit editor.
ALTER TABLE `Floor`
  ADD COLUMN `ProfileFloorDescription` TEXT NULL;

ALTER TABLE `Unit`
  ADD COLUMN `ProfileUnitArea` DECIMAL(12,2) NULL,
  ADD COLUMN `ProfileUnitStatus` VARCHAR(40) NOT NULL DEFAULT 'Available',
  ADD COLUMN `ProfileUnitComments` TEXT NULL;
