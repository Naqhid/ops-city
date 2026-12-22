import {Router} from 'express';
import multer from 'multer';
import path from 'node:path';
import {pool} from '../db.js';
import {isPlatformAdmin, requireOrganization, requireWriteAccess} from '../middleware/auth.js';
import {appendActivity, requirePermission} from '../permissions.js';

const router = Router();
router.use(requireOrganization);
const upload = multer({storage: multer.memoryStorage(), limits: {fileSize: 10 * 1024 * 1024, files: 1}});
const bad = (message, status = 400) => Object.assign(new Error(message), {status});
const typeIds = {Identification: 1, Contract: 2, Receipt: 3, Other: 4, 'Close-out': 5,
  // ID types chosen on the tenant identity step are stored as Identification documents.
  'Identification (ID)': 1, 'Driving License': 1, Passport: 1, 'Commercial Registration No.': 1, 'Residence Permit': 1,
  'Payment Receipt': 3, Invoice: 4};
const allowedTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const scope = req => isPlatformAdmin(req.user)
  ? {sql: '', params: []}
  : {sql: ' AND t.OrganizationID = ?', params: [req.user.organizationId]};

async function loadTenant(req, tenantId) {
  const tenantScope = isPlatformAdmin(req.user) ? '' : ' AND OrganizationID = ?';
  const params = isPlatformAdmin(req.user) ? [tenantId] : [tenantId, req.user.organizationId];
  const [rows] = await pool.query(`SELECT TenantID,OrganizationID FROM Tenant WHERE TenantID = ?${tenantScope} LIMIT 1`, params);
  if (!rows.length) throw bad('Tenant not found', 404);
  return rows[0];
}

router.get('/', requirePermission('tenants.view'), async (req, res, next) => { try {
  const tenant = await loadTenant(req, req.query.tenantId);
  // Name and ContentType are LONGTEXT. Sorting rows that carry them makes MySQL 8 use a filesort that can
  // fail with "Out of sort memory", so the rows are sorted here instead. loadTenant() has already checked
  // the organization, so the TenantAttachment query needs no join.
  let rows;
  try {
    [rows] = await pool.query(
      `SELECT ID,Name,ContentType,TypeID,Title,Description,EffectiveDate,ExpiryDate,VisibilityLevel,Version,PreviousAttachmentID,UpdatedDate
         FROM TenantAttachment WHERE TenantID = ? AND COALESCE(IsArchived,0)=0`,
      [tenant.TenantID]
    );
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') {
      // Table not created yet on this database: show "no documents" instead of failing the tenant page.
      console.warn('TenantAttachment table is missing; run backend/database/migrate.js (014a creates it).');
      return res.json({data: []});
    }
    if (e.code !== 'ER_BAD_FIELD_ERROR') throw e;
    // Database without migration 015 (document versions): list with the original columns.
    console.warn('TenantAttachment is missing migration 015 columns; run backend/database/migrate.js:', e.sqlMessage);
    [rows] = await pool.query('SELECT ID,Name,ContentType,TypeID,Title,UpdatedDate FROM TenantAttachment WHERE TenantID = ?', [tenant.TenantID]);
  }
  rows.sort((a, b) => Number(b.ID) - Number(a.ID));
  res.json({data: rows});
} catch (e) { next(e); } });

router.post('/', requirePermission('tenants.documents'), requireWriteAccess, upload.single('file'), async (req, res, next) => { try {
  if (!req.file || !req.file.buffer.length) throw bad('A non-empty file is required');
  if (!allowedTypes.has(req.file.mimetype)) throw bad('File type is not allowed');
  const tenant = await loadTenant(req, req.body.tenantId);
  const typeId = typeIds[req.body.type];
  if (!typeId) throw bad('A valid document type is required');
  const name = path.basename(req.file.originalname.replace(/\\/g, '/')).slice(0, 255);
  const title = String(req.body.title || name).trim().slice(0, 150);
  const description = String(req.body.description || '').trim().slice(0,1000) || null;
  const dateValue = value => {
    if (!value) return null;
    const text=String(value).slice(0,10);
    const date=new Date(`${text}T00:00:00Z`);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==text) throw bad('Document dates must use YYYY-MM-DD format');
    return text;
  };
  const effectiveDate=dateValue(req.body.effectiveDate);
  const expiryDate=dateValue(req.body.expiryDate);
  const visibilityLevel=['Organization','Staff only'].includes(String(req.body.visibilityLevel))?String(req.body.visibilityLevel):'Organization';
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO TenantAttachment
       (Name,TenantID,ContentType,Data,TypeID,Title,Description,EffectiveDate,ExpiryDate,VisibilityLevel,Version,UpdatedDate)
       VALUES (?,?,?,?,?,?,?,?,?,?,1,NOW())`,
      [name, tenant.TenantID, req.file.mimetype, req.file.buffer, typeId, title, description, effectiveDate, expiryDate, visibilityLevel]
    );
    const [rows] = await conn.query(
      'SELECT ID,Name,ContentType,TypeID,Title,UpdatedDate FROM TenantAttachment WHERE ID = ?',
      [result.insertId]
    );
    await appendActivity(conn, {
      organizationId: tenant.OrganizationID,
      entityType: 'tenants',
      entityId: tenant.TenantID,
      action: 'document_uploaded',
      changes: {documentId: result.insertId, name, title, type: req.body.type},
      user: req.user,
    });
    await conn.commit();
    res.status(201).json({data: rows[0]});
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
} catch (e) { next(e); } });

router.get('/:id/download', requirePermission('tenants.view'), async (req, res, next) => { try {
  const tenantScope = scope(req);
  const [rows] = await pool.query(
    `SELECT a.Name,a.ContentType,a.Data FROM TenantAttachment a
     JOIN Tenant t ON t.TenantID = a.TenantID WHERE a.ID = ? AND COALESCE(a.IsArchived,0)=0${tenantScope.sql} LIMIT 1`,
    [req.params.id, ...tenantScope.params]
  );
  if (!rows.length) throw bad('Document not found', 404);
  res.set('Content-Type', rows[0].ContentType || 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(rows[0].Name || 'document')}`);
  res.set('Cache-Control', 'private, max-age=300');
  res.send(rows[0].Data);
} catch (e) { next(e); } });

router.post('/:id/replace', requirePermission('tenants.documents'), requireWriteAccess, upload.single('file'), async (req, res, next) => { try {
  if (!req.file || !req.file.buffer.length) throw bad('A non-empty replacement file is required');
  if (!allowedTypes.has(req.file.mimetype)) throw bad('File type is not allowed');
  const tenantScope = scope(req);
  const [rows] = await pool.query(
    `SELECT a.*,t.OrganizationID FROM TenantAttachment a JOIN Tenant t ON t.TenantID=a.TenantID
     WHERE a.ID=?${tenantScope.sql} LIMIT 1`,
    [req.params.id,...tenantScope.params]
  );
  if (!rows.length) throw bad('Document not found',404);
  const previous=rows[0];
  const name=path.basename(req.file.originalname.replace(/\\/g,'/')).slice(0,255);
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [result]=await conn.query(
      `INSERT INTO TenantAttachment
       (Name,TenantID,ContentType,Data,TypeID,Title,Description,EffectiveDate,ExpiryDate,VisibilityLevel,Version,PreviousAttachmentID,UpdatedDate)
       VALUES (?,?,?,?,?,?,?,?,?,?,?, ?,NOW())`,
      [name,previous.TenantID,req.file.mimetype,req.file.buffer,previous.TypeID,previous.Title,previous.Description,previous.EffectiveDate,previous.ExpiryDate,previous.VisibilityLevel,Number(previous.Version||1)+1,previous.ID]
    );
    await appendActivity(conn,{organizationId:previous.OrganizationID,entityType:'tenants',entityId:previous.TenantID,action:'document_version_replaced',changes:{previousDocumentId:previous.ID,documentId:result.insertId,version:Number(previous.Version||1)+1,name},user:req.user});
    await conn.commit();
    const [created]=await pool.query('SELECT ID,Name,ContentType,TypeID,Title,Description,EffectiveDate,ExpiryDate,VisibilityLevel,Version,PreviousAttachmentID,UpdatedDate FROM TenantAttachment WHERE ID=?',[result.insertId]);
    res.status(201).json({data:created[0]});
  }catch(e){await conn.rollback();throw e;}finally{conn.release();}
}catch(e){next(e)}});

router.put('/:id', requirePermission('tenants.documents'), requireWriteAccess, async (req,res,next)=>{try{
  const tenantScope=scope(req);
  const [rows]=await pool.query(
    `SELECT a.*,t.OrganizationID FROM TenantAttachment a JOIN Tenant t ON t.TenantID=a.TenantID
     WHERE a.ID=?${tenantScope.sql} LIMIT 1`,
    [req.params.id,...tenantScope.params]
  );
  if(!rows.length)throw bad('Document not found',404);
  const before=rows[0],body=req.body||{};
  const dateValue=value=>{if(!value)return null;const text=String(value).slice(0,10);const date=new Date(`${text}T00:00:00Z`);if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==text)throw bad('Document dates must use YYYY-MM-DD format');return text};
  const fields={
    Title:body.Title===undefined?before.Title:String(body.Title).trim().slice(0,150)||before.Name,
    Description:body.Description===undefined?before.Description:String(body.Description).trim().slice(0,1000)||null,
    EffectiveDate:body.EffectiveDate===undefined?before.EffectiveDate:dateValue(body.EffectiveDate),
    ExpiryDate:body.ExpiryDate===undefined?before.ExpiryDate:dateValue(body.ExpiryDate),
    VisibilityLevel:body.VisibilityLevel===undefined?before.VisibilityLevel:['Organization','Staff only'].includes(String(body.VisibilityLevel))?String(body.VisibilityLevel):before.VisibilityLevel,
  };
  await pool.query(`UPDATE TenantAttachment SET Title=?,Description=?,EffectiveDate=?,ExpiryDate=?,VisibilityLevel=?,UpdatedDate=NOW() WHERE ID=?`,
    [fields.Title,fields.Description,fields.EffectiveDate,fields.ExpiryDate,fields.VisibilityLevel,before.ID]);
  const [after]=await pool.query('SELECT ID,Name,ContentType,TypeID,Title,Description,EffectiveDate,ExpiryDate,VisibilityLevel,Version,PreviousAttachmentID,UpdatedDate FROM TenantAttachment WHERE ID=?',[before.ID]);
  await appendActivity(pool,{organizationId:before.OrganizationID,entityType:'tenants',entityId:before.TenantID,action:'document_metadata_updated',changes:{before,after:after[0]},user:req.user});
  res.json({data:after[0]});
}catch(e){next(e)}});

router.delete('/:id', requirePermission('tenants.documents'), requireWriteAccess, async (req, res, next) => { try {
  const tenantScope = scope(req);
  const [rows] = await pool.query(
    `SELECT a.ID,a.Name,a.TenantID,t.OrganizationID FROM TenantAttachment a
     JOIN Tenant t ON t.TenantID = a.TenantID WHERE a.ID = ?${tenantScope.sql} LIMIT 1`,
    [req.params.id, ...tenantScope.params]
  );
  if (!rows.length) throw bad('Document not found', 404);
  const document = rows[0];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE TenantAttachment SET IsArchived=1,UpdatedDate=NOW() WHERE ID = ?', [document.ID]);
    await appendActivity(conn, {
      organizationId: document.OrganizationID,
      entityType: 'tenants',
      entityId: document.TenantID,
      action: 'document_deleted',
      changes: {documentId: document.ID, name: document.Name},
      user: req.user,
    });
    await conn.commit();
    res.json({success: true});
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
} catch (e) { next(e); } });

export default router;
