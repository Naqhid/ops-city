-- Building documents get an organization-unique running number (DOC000001) and an Active/Inactive status.
-- Replacement versions of a document keep the number of the original.
ALTER TABLE `BuildingFile`
  ADD COLUMN `DocNumber` VARCHAR(20) NULL,
  ADD COLUMN `DocStatus` VARCHAR(10) NOT NULL DEFAULT 'Active';

-- Number existing documents per organization, in upload order. Versions share the number of their first version.
UPDATE `BuildingFile` f
JOIN (
  SELECT FileID, ROW_NUMBER() OVER (PARTITION BY OrganizationID ORDER BY FileID) rn
  FROM `BuildingFile`
  WHERE Kind = 'document' AND PreviousFileID IS NULL
) x ON x.FileID = f.FileID
SET f.DocNumber = CONCAT('DOC', LPAD(x.rn, 6, '0'));

UPDATE `BuildingFile` f
JOIN `BuildingFile` p ON p.FileID = f.PreviousFileID
SET f.DocNumber = p.DocNumber
WHERE f.Kind = 'document' AND f.DocNumber IS NULL;

ALTER TABLE `BuildingFile` ADD KEY `idx_buildingfile_docnumber` (`OrganizationID`, `DocNumber`);
