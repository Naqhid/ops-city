import {Router} from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {pool} from '../db.js';
import {isPlatformAdmin, requireOrganization, requireWriteAccess} from '../middleware/auth.js';
import {appendActivity, requirePermission} from '../permissions.js';

// Building images/documents and safe floor removal. Everything is scoped to the caller's organization.
const router = Router();
router.use(requireOrganization);
const here = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.resolve(here, '../../uploads');
const IMAGE_TYPES = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp'};
const DOC_TYPES = {...IMAGE_TYPES, '.pdf': 'application/pdf', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.txt': 'text/plain', '.csv': 'text/csv'};
const MAX_BYTES = 15 * 1024 * 1024, MAX_IMAGE_BYTES = 2 * 1024 * 1024, MAX_IMAGES = 3;
const BLOCKED_EXT = new Set(['.exe', '.bat', '.cmd', '.com', '.msi', '.scr', '.pif', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.ps1', '.sh', '.jar', '.dll', '.reg', '.lnk', '.hta', '.cpl', '.apk']);
const DOC_STATUSES = ['Active', 'Inactive'];
// Next running document number (DOC000001) for an organization.
async function nextDocNumber(org) {
  const [rows] = await pool.query(`SELECT MAX(CAST(SUBSTRING(DocNumber, 4) AS UNSIGNED)) n FROM BuildingFile WHERE DocNumber REGEXP '^DOC[0-9]+$' AND ${org == null ? 'OrganizationID IS NULL' : 'OrganizationID = ?'}`, org == null ? [] : [org]);
  return `DOC${String((rows[0].n || 0) + 1).padStart(6, '0')}`;
}
const bad = (msg, status = 400, extra = {}) => Object.assign(new Error(msg), {status, extra});
const upload = multer({storage: multer.memoryStorage(), limits: {fileSize: MAX_BYTES, files: 1}});
const COLS = 'FileID,BuildingID,Kind,DocNumber,DocStatus,DocType,Title,Description,EffectiveDate,ExpiryDate,RelatedLeaseID,RelatedExpenseID,VisibilityLevel,Version,PreviousFileID,IsArchived,FileName,MimeType,FileSize,CreatedAt,CreatedBy,UpdatedAt,UpdatedBy';

async function loadBuilding(req, id) {
  const [rows] = await pool.query('SELECT BuildingID, Organization_OrganizationID org FROM Building WHERE BuildingID = ?' + (isPlatformAdmin(req.user) ? '' : ' AND Organization_OrganizationID = ?'), isPlatformAdmin(req.user) ? [id] : [id, req.user.organizationId]);
  if (!rows.length) throw bad('Building not found', 404);
  return rows[0];
}
async function loadFile(req, id) {
  const [rows] = await pool.query('SELECT * FROM BuildingFile WHERE FileID = ?' + (isPlatformAdmin(req.user) ? '' : ' AND OrganizationID = ?'), isPlatformAdmin(req.user) ? [id] : [id, req.user.organizationId]);
  if (!rows.length) throw bad('File not found', 404);
  return rows[0];
}

router.get('/building-profiles', requirePermission('buildings.view'), async (req, res, next) => { try {
  const own = isPlatformAdmin(req.user) ? '' : 'WHERE b.Organization_OrganizationID = ?';
  const params = isPlatformAdmin(req.user) ? [] : [req.user.organizationId];
  const [rows] = await pool.query(`SELECT b.*,d.BuildingType ProfileBuildingType,d.OperationalStatus ProfileOperationalStatus,d.OwnershipType,d.OwnerID,o.Name OwnerName,
    d.CurrentValue,d.ValueCurrency,d.ValuationDate,d.ElectricityResponsibility,d.WaterResponsibility,d.UtilitiesPaidBy,d.BuildingNumber,d.ZoneNumber,d.StreetNumber,d.ConstructionBlock,d.ConstructionSite,d.AreaUnit,
    (SELECT COUNT(*) FROM Floor f WHERE f.Building_BuildingID=b.BuildingID) FloorCount,
    (SELECT p.EndDate FROM PropertyLease p WHERE p.BuildingID=b.BuildingID AND p.EntityType='building' AND p.Status IN ('Active','Draft') ORDER BY p.Version DESC LIMIT 1) OwnerLeaseEndDate,
    (SELECT p.RenewalDate FROM PropertyLease p WHERE p.BuildingID=b.BuildingID AND p.EntityType='building' AND p.Status IN ('Active','Draft') ORDER BY p.Version DESC LIMIT 1) OwnerLeaseRenewalDate,
    (SELECT COUNT(*) FROM Unit u JOIN Floor f ON f.FloorID=u.Floor_FloorID WHERE f.Building_BuildingID=b.BuildingID) UnitCount,
    (SELECT COUNT(DISTINCT t.UnitID) FROM Tenant t JOIN Unit u ON u.UnitID=t.UnitID JOIN Floor f ON f.FloorID=u.Floor_FloorID WHERE f.Building_BuildingID=b.BuildingID AND LOWER(t.Status) NOT IN ('inactive','vacated','closed','terminated')) OccupiedUnitCount
    FROM Building b LEFT JOIN BuildingProfileDetails d ON d.BuildingID=b.BuildingID AND d.OrganizationID=b.Organization_OrganizationID LEFT JOIN Owner o ON o.OwnerID=d.OwnerID AND o.OrganizationID=b.Organization_OrganizationID ${own} ORDER BY b.BuildingID DESC`, params);
  res.json({data: rows});
} catch (e) { next(e); } });

router.get('/buildings/:id/profile-details', requirePermission('buildings.view'), async (req, res, next) => { try {
  const building = await loadBuilding(req, req.params.id);
  const [rows] = await pool.query('SELECT * FROM BuildingProfileDetails WHERE BuildingID = ? AND OrganizationID = ?', [building.BuildingID, building.org]);
  res.json({data: rows[0] || {BuildingID: building.BuildingID, OrganizationID: building.org, BuildingType: 'Residential', OperationalStatus: 'Active', OwnershipType: 'Owned', OwnerID: null, CurrentValue: null, ValueCurrency: 'QAR', ValuationDate: null, ElectricityResponsibility: null, WaterResponsibility: null, UtilitiesPaidBy: null}});
} catch (e) { next(e); } });

router.put('/buildings/:id/profile-details', requirePermission('buildings.edit'), requireWriteAccess, async (req, res, next) => { try {
  const building = await loadBuilding(req, req.params.id);
  const body = req.body || {};
  const buildingType = String(body.BuildingType || 'Residential').trim();
  if (!['Residential', 'Commercial', 'Mixed Use', 'Villa', 'Apartment', 'Office', 'Warehouse', 'Land'].includes(buildingType)) throw bad('Building type is invalid');
  const operationalStatus = String(body.OperationalStatus || 'Active').trim();
  if (!['Active', 'Inactive', 'Decommissioned', 'Returned to Owner', 'Under Renovation', 'Archived'].includes(operationalStatus)) throw bad('Building status is invalid');
  const ownershipType = String(body.OwnershipType || 'Owned').trim();
  if (!['Owned', 'Leased', 'Managed', 'Other'].includes(ownershipType)) throw bad('Ownership type is invalid');
  const ownerId = body.OwnerID ? Number(body.OwnerID) : null;
  if (ownerId && !Number.isInteger(ownerId)) throw bad('Owner selection is invalid');
  if (['Leased', 'Managed'].includes(ownershipType) && !ownerId) throw bad('Select an owner for leased or managed buildings');
  if (ownerId) {
    const [owners] = await pool.query('SELECT OwnerID FROM Owner WHERE OwnerID = ? AND OrganizationID = ?', [ownerId, building.org]);
    if (!owners.length) throw bad('Selected owner does not belong to this organization', 403);
  }
  const currentValue = body.CurrentValue === '' || body.CurrentValue == null ? null : Number(body.CurrentValue);
  if (currentValue !== null && (!Number.isFinite(currentValue) || currentValue < 0)) throw bad('Building value must be a non-negative amount');
  const valueCurrency = String(body.ValueCurrency || 'QAR').trim().toUpperCase();
  if (!/^[A-Z]{3,10}$/.test(valueCurrency)) throw bad('Valuation currency is invalid');
  const valuationDate = body.ValuationDate ? new Date(`${String(body.ValuationDate).slice(0, 10)}T00:00:00Z`) : null;
  if (body.ValuationDate && (Number.isNaN(valuationDate.getTime()) || valuationDate.toISOString().slice(0, 10) !== String(body.ValuationDate).slice(0, 10))) throw bad('Valuation date is invalid');
  const [beforeRows] = await pool.query('SELECT * FROM BuildingProfileDetails WHERE BuildingID = ? AND OrganizationID = ?', [building.BuildingID, building.org]);
  const fields = {
    BuildingType: buildingType, OperationalStatus: operationalStatus,
    BuildingNumber: String(body.BuildingNumber || '').slice(0, 40) || null,
    ZoneNumber: String(body.ZoneNumber || '').slice(0, 40) || null,
    StreetNumber: String(body.StreetNumber || '').slice(0, 40) || null,
    ConstructionBlock: String(body.ConstructionBlock || '').slice(0, 80) || null,
    ConstructionSite: String(body.ConstructionSite || '').slice(0, 80) || null,
    AreaUnit: String(body.AreaUnit || 'sq ft').slice(0, 20),
    OwnershipType: ownershipType, OwnerID: ownerId, CurrentValue: currentValue, ValueCurrency: valueCurrency, ValuationDate: valuationDate,
    ElectricityResponsibility: String(body.ElectricityResponsibility || '').slice(0, 40) || null,
    WaterResponsibility: String(body.WaterResponsibility || '').slice(0, 40) || null,
    UtilitiesPaidBy: String(body.UtilitiesPaidBy || '').slice(0, 120) || null,
  };
  const columns = Object.keys(fields);
  await pool.query(`INSERT INTO BuildingProfileDetails (BuildingID,OrganizationID,${columns.join(',')},UpdatedBy)
    VALUES (?,?,${columns.map(() => '?').join(',')},?) ON DUPLICATE KEY UPDATE ${columns.map(column => `${column}=VALUES(${column})`).join(',')},UpdatedBy=VALUES(UpdatedBy)`,
    [building.BuildingID, building.org, ...columns.map(column => fields[column]), req.user.email]);
  const [afterRows] = await pool.query('SELECT * FROM BuildingProfileDetails WHERE BuildingID = ? AND OrganizationID = ?', [building.BuildingID, building.org]);
  await appendActivity(pool, {organizationId: building.org, entityType: 'buildings', entityId: building.BuildingID, action: 'profile_details_updated', changes: {before: beforeRows[0] || null, after: afterRows[0]}, user: req.user});
  res.json({data: afterRows[0]});
} catch (e) { next(e); } });

router.get('/building-files', async (req, res, next) => { try {
  if (req.query.buildingId === undefined) { // first image per building, for list thumbnails
    const admin = isPlatformAdmin(req.user);
    const [covers] = await pool.query(`SELECT MIN(FileID) FileID, BuildingID FROM BuildingFile WHERE Kind = 'image' AND IsArchived = 0${admin ? '' : ' AND OrganizationID = ?'} GROUP BY BuildingID`, admin ? [] : [req.user.organizationId]);
    return res.json({data: covers});
  }
  const b = await loadBuilding(req, req.query.buildingId);
  const [rows] = await pool.query(`SELECT ${COLS} FROM BuildingFile WHERE BuildingID = ? AND IsArchived=0 ORDER BY FileID DESC`, [b.BuildingID]);
  res.json({data: rows});
} catch (e) { next(e); } });

router.post('/building-files', requirePermission('buildings.documents'), requireWriteAccess, upload.single('file'), async (req, res, next) => { try {
  if (!req.file) throw bad('A file is required');
  const b = await loadBuilding(req, req.body.buildingId);
  const kind = req.body.kind === 'image' ? 'image' : 'document';
  const ext = path.extname(req.file.originalname).toLowerCase();
  const allowed = kind === 'image' ? IMAGE_TYPES : DOC_TYPES;
  if (BLOCKED_EXT.has(ext)) throw bad('Executable and script files cannot be uploaded');
  if (!allowed[ext]) throw bad(kind === 'image' ? 'Images must be JPG, PNG or WebP' : 'File type is not allowed');
  if (kind === 'image' && req.file.size >= MAX_IMAGE_BYTES) throw bad('Each image must be less than 2 MB');
  if (kind === 'image') {
    const [[{n}]] = await pool.query("SELECT COUNT(*) n FROM BuildingFile WHERE BuildingID = ? AND Kind = 'image' AND IsArchived = 0", [b.BuildingID]);
    if (n >= MAX_IMAGES) throw bad(`A building can have up to ${MAX_IMAGES} images`);
  }
  const docStatus = DOC_STATUSES.includes(req.body.docStatus) ? req.body.docStatus : 'Active';
  const dir = path.join(UPLOAD_DIR, String(b.org ?? 'none'));
  await fs.mkdir(dir, {recursive: true});
  const stored = `${crypto.randomUUID()}${ext}`;
  await fs.writeFile(path.join(dir, stored), req.file.buffer);
  const original = path.basename(req.file.originalname).slice(0, 255);
  try {
    const validDate = value => value ? (/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : null) : null;
    if (req.body.effectiveDate && !validDate(req.body.effectiveDate) || req.body.expiryDate && !validDate(req.body.expiryDate)) throw bad('Document dates must use YYYY-MM-DD format');
    const docNumber = kind === 'document' ? await nextDocNumber(b.org) : null;
    const title = String(req.body.title || '').trim() || (kind === 'document' ? path.basename(original, ext) : '');
    const [r] = await pool.query('INSERT INTO BuildingFile (OrganizationID,BuildingID,Kind,DocNumber,DocStatus,DocType,Title,Description,EffectiveDate,ExpiryDate,RelatedLeaseID,RelatedExpenseID,VisibilityLevel,Version,FileName,MimeType,FileSize,StoragePath,CreatedBy,UpdatedBy) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)',
      [b.org, b.BuildingID, kind, docNumber, docStatus, String(req.body.docType || '').slice(0, 60) || null, title.slice(0, 200) || null, String(req.body.description || '').slice(0, 1000) || null, validDate(req.body.effectiveDate), validDate(req.body.expiryDate), req.body.relatedLeaseId || null, req.body.relatedExpenseId || null, String(req.body.visibilityLevel || 'Organization').slice(0, 30), original, allowed[ext], req.file.size, `${b.org ?? 'none'}/${stored}`, req.user.email, req.user.email]);
    const [rows] = await pool.query(`SELECT ${COLS} FROM BuildingFile WHERE FileID = ?`, [r.insertId]);
    await appendActivity(pool, {organizationId: b.org, entityType: 'buildings', entityId: b.BuildingID, action: 'document_uploaded', changes: {fileId: r.insertId, fileName: original, title: String(req.body.title || '').slice(0, 200) || null, docType: String(req.body.docType || '').slice(0, 60) || null, effectiveDate: validDate(req.body.effectiveDate), expiryDate: validDate(req.body.expiryDate)}, user: req.user});
    res.status(201).json({data: rows[0]});
  } catch (e) { await fs.unlink(path.join(dir, stored)).catch(() => {}); throw e; }
} catch (e) { next(e); } });

router.post('/building-files/:id/replace', requirePermission('buildings.documents'), requireWriteAccess, upload.single('file'), async (req, res, next) => { try {
  if (!req.file) throw bad('A replacement file is required');
  const previous = await loadFile(req, req.params.id);
  if (previous.Kind === 'image') throw bad('Building images cannot use document version replacement');
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (BLOCKED_EXT.has(ext)) throw bad('Executable and script files cannot be uploaded');
  if (!DOC_TYPES[ext]) throw bad('File type is not allowed');
  const dir = path.join(UPLOAD_DIR, String(previous.OrganizationID ?? 'none'));
  await fs.mkdir(dir, {recursive: true});
  const stored = `${crypto.randomUUID()}${ext}`;
  await fs.writeFile(path.join(dir, stored), req.file.buffer);
  const original = path.basename(req.file.originalname).slice(0, 255);
  try {
    const [result] = await pool.query(`INSERT INTO BuildingFile
      (OrganizationID,BuildingID,Kind,DocNumber,DocStatus,DocType,Title,Description,EffectiveDate,ExpiryDate,RelatedLeaseID,RelatedExpenseID,VisibilityLevel,Version,PreviousFileID,FileName,MimeType,FileSize,StoragePath,CreatedBy,UpdatedBy)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [previous.OrganizationID,previous.BuildingID,'document',previous.DocNumber,previous.DocStatus||'Active',previous.DocType,previous.Title,previous.Description,previous.EffectiveDate,previous.ExpiryDate,previous.RelatedLeaseID,previous.RelatedExpenseID,previous.VisibilityLevel,Number(previous.Version||1)+1,previous.FileID,original,DOC_TYPES[ext],req.file.size,`${previous.OrganizationID??'none'}/${stored}`,req.user.email,req.user.email]);
    const [rows] = await pool.query(`SELECT ${COLS} FROM BuildingFile WHERE FileID=?`,[result.insertId]);
    await appendActivity(pool,{organizationId:previous.OrganizationID,entityType:'buildings',entityId:previous.BuildingID,action:'document_version_replaced',changes:{previousFileId:previous.FileID,fileId:result.insertId,version:rows[0].Version,fileName:original},user:req.user});
    res.status(201).json({data:rows[0]});
  } catch(e) { await fs.unlink(path.join(dir,stored)).catch(()=>{}); throw e; }
} catch(e) { next(e); } });

router.put('/building-files/:id', requirePermission('buildings.documents'), requireWriteAccess, async (req,res,next)=>{ try {
  const file=await loadFile(req,req.params.id), body=req.body||{};
  const dateValue=value=>{if(!value)return null;const text=String(value).slice(0,10);const date=new Date(`${text}T00:00:00Z`);if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==text)throw bad('Document dates must be valid YYYY-MM-DD dates');return text};
  if(body.DocStatus!==undefined&&!DOC_STATUSES.includes(body.DocStatus))throw bad('Document status must be Active or Inactive');
  const fields={DocStatus:body.DocStatus===undefined?file.DocStatus:body.DocStatus,DocType:body.DocType===undefined?file.DocType:String(body.DocType).slice(0,60)||null,Title:body.Title===undefined?file.Title:String(body.Title).slice(0,200)||null,Description:body.Description===undefined?file.Description:String(body.Description).slice(0,1000)||null,EffectiveDate:body.EffectiveDate===undefined?file.EffectiveDate:dateValue(body.EffectiveDate),ExpiryDate:body.ExpiryDate===undefined?file.ExpiryDate:dateValue(body.ExpiryDate),RelatedLeaseID:body.RelatedLeaseID===undefined?file.RelatedLeaseID:body.RelatedLeaseID||null,RelatedExpenseID:body.RelatedExpenseID===undefined?file.RelatedExpenseID:body.RelatedExpenseID||null,VisibilityLevel:body.VisibilityLevel===undefined?file.VisibilityLevel:String(body.VisibilityLevel).slice(0,30)};
  await pool.query(`UPDATE BuildingFile SET ${Object.keys(fields).map(key=>`${key}=?`).join(',')},UpdatedBy=? WHERE FileID=?`,[...Object.values(fields),req.user.email,file.FileID]);
  const [rows]=await pool.query(`SELECT ${COLS} FROM BuildingFile WHERE FileID=?`,[file.FileID]);
  await appendActivity(pool,{organizationId:file.OrganizationID,entityType:'buildings',entityId:file.BuildingID,action:'document_metadata_updated',changes:{before:file,after:rows[0]},user:req.user});
  res.json({data:rows[0]});
} catch(e) { next(e); } });

router.get('/building-files/:id/download', async (req, res, next) => { try {
  const f = await loadFile(req, req.params.id);
  const full = path.resolve(UPLOAD_DIR, f.StoragePath);
  if (!full.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) throw bad('File not found', 404);
  res.setHeader('Content-Type', f.MimeType);
  res.setHeader('Cache-Control', 'private, max-age=300');
  const inline = f.Kind === 'image' || ['.pdf', '.txt', '.csv'].includes(path.extname(f.FileName).toLowerCase());
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.FileName)}`);
  res.sendFile(full, err => { if (err && !res.headersSent) next(bad('File not found', 404)); });
} catch (e) { next(e); } });

router.delete('/building-files/:id', requirePermission('buildings.documents'), requireWriteAccess, async (req, res, next) => { try {
  const f = await loadFile(req, req.params.id);
  await pool.query('UPDATE BuildingFile SET IsArchived=1,UpdatedBy=? WHERE FileID = ?', [req.user.email,f.FileID]);
  await appendActivity(pool, {organizationId: f.OrganizationID, entityType: 'buildings', entityId: f.BuildingID, action: 'document_archived', changes: {fileId: f.FileID, fileName: f.FileName, title: f.Title, docType: f.DocType}, user: req.user});
  res.json({success: true});
} catch (e) { next(e); } });

// Floor removal rules:
//  - no units: delete
//  - units, any tenant in them: refuse (409 TENANTS_OCCUPIED)
//  - units, no tenants: require ?confirm=1, then delete the units too (409 CONFIRM_REQUIRED otherwise)
const VACATED = ['inactive', 'vacated', 'terminated', 'closed', 'settled', 'left'];
router.delete('/floors/:id/safe', requirePermission('floors_units.delete'), requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  const admin = isPlatformAdmin(req.user), scope = admin ? '' : ' AND OrganizationID = ?', sp = admin ? [] : [req.user.organizationId];
  const [fl] = await conn.query('SELECT FloorID FROM Floor WHERE FloorID = ?' + scope, [req.params.id, ...sp]);
  if (!fl.length) throw bad('Floor not found', 404);
  const [units] = await conn.query('SELECT UnitID FROM Unit WHERE Floor_FloorID = ?', [req.params.id]);
  const ids = units.map(u => u.UnitID);
  if (ids.length) {
    const [t] = await conn.query(`SELECT COUNT(*) n FROM Tenant WHERE UnitID IN (?) AND LOWER(COALESCE(Status,'')) NOT IN (?)`, [ids, VACATED]);
    if (t[0].n) throw bad('Floor cannot be deleted because tenants are occupied in the floor units', 409, {code: 'TENANTS_OCCUPIED'});
    if (req.query.confirm !== '1') throw bad('All the units under this floor will also be deleted permanently. Confirm to continue with the deletion.', 409, {code: 'CONFIRM_REQUIRED', unitCount: ids.length});
  }
  await conn.beginTransaction();
  if (ids.length) { await conn.query('DELETE FROM UnitRent WHERE UnitID IN (?)', [ids]); await conn.query('DELETE FROM Unit WHERE Floor_FloorID = ?', [req.params.id]); }
  await conn.query('DELETE FROM Floor WHERE FloorID = ?', [req.params.id]);
  await conn.commit();
  res.json({success: true});
} catch (e) { await conn.rollback().catch(() => {}); if (e.extra) return res.status(e.status).json({error: e.message, ...e.extra}); next(e); } finally { conn.release(); } });

// Unit removal is intentionally stricter than a normal CRUD delete:
// occupied units are blocked, and units with financial history require confirmation.
router.delete('/units/:id/safe', requirePermission('floors_units.delete'), requireWriteAccess, async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const admin = isPlatformAdmin(req.user);
    const scope = admin ? '' : ' AND f.OrganizationID = ?';
    const params = admin ? [req.params.id] : [req.params.id, req.user.organizationId];
    const [units] = await conn.query(
      `SELECT u.UnitID,u.ProfileUnitStatus,f.Building_BuildingID BuildingID,b.Organization_OrganizationID OrganizationID
       FROM Unit u JOIN Floor f ON f.FloorID=u.Floor_FloorID
       JOIN Building b ON b.BuildingID=f.Building_BuildingID
       WHERE u.UnitID=?${scope}`,
      params
    );
    if (!units.length) throw bad('Unit not found', 404);

    const [tenants] = await conn.query(
      `SELECT TenantID FROM Tenant WHERE UnitID=? AND LOWER(COALESCE(Status,''))
       NOT IN ('inactive','inactive','vacated','terminated','closed','settled') LIMIT 1`,
      [req.params.id]
    );
    if (tenants.length) throw bad('Unit cannot be deleted because an active tenant is assigned to it', 409);

    const [leases] = await conn.query(
      'SELECT LeaseID FROM PropertyLease WHERE UnitID=? LIMIT 1',
      [req.params.id]
    );
    const [rents] = await conn.query(
      'SELECT RentID FROM UnitRent WHERE UnitID=? LIMIT 1',
      [req.params.id]
    );
    if ((leases.length || rents.length) && req.query.confirm !== '1') {
      throw bad(
        'This unit has rent or lease history. Confirm permanent deletion; historical tenant and lease records may become unavailable.',
        409,
        {code: 'CONFIRM_REQUIRED', leaseCount: leases.length, rentCount: rents.length}
      );
    }

    await conn.beginTransaction();
    await conn.query('DELETE FROM UnitRent WHERE UnitID=?', [req.params.id]);
    await conn.query('DELETE FROM Unit WHERE UnitID=?', [req.params.id]);
    await appendActivity(conn, {
      organizationId: units[0].OrganizationID ?? req.user.organizationId,
      entityType: 'units',
      entityId: req.params.id,
      action: 'delete',
      changes: {before: units[0], permanent: true},
      user: req.user,
    });
    await conn.commit();
    res.json({success: true});
  } catch (e) {
    await conn.rollback().catch(() => {});
    if (e.extra) return res.status(e.status).json({error: e.message, ...e.extra});
    next(e);
  } finally {
    conn.release();
  }
});

export default router;
