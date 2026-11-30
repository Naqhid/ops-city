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
const typeIds = {Identification: 1, Contract: 2, Receipt: 3, Other: 4, 'Close-out': 5};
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
  const tenantScope = scope(req);
  const [rows] = await pool.query(
    `SELECT a.ID,a.Name,a.ContentType,a.TypeID,a.Title,a.UpdatedDate
     FROM TenantAttachment a JOIN Tenant t ON t.TenantID = a.TenantID
     WHERE a.TenantID = ?${tenantScope.sql} ORDER BY a.ID DESC`,
    [tenant.TenantID, ...tenantScope.params]
  );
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
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO TenantAttachment (Name,TenantID,ContentType,Data,TypeID,Title,UpdatedDate)
       VALUES (?,?,?,?,?,?,NOW())`,
      [name, tenant.TenantID, req.file.mimetype, req.file.buffer, typeId, title]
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
     JOIN Tenant t ON t.TenantID = a.TenantID WHERE a.ID = ?${tenantScope.sql} LIMIT 1`,
    [req.params.id, ...tenantScope.params]
  );
  if (!rows.length) throw bad('Document not found', 404);
  res.set('Content-Type', rows[0].ContentType || 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(rows[0].Name || 'document')}`);
  res.set('Cache-Control', 'private, max-age=300');
  res.send(rows[0].Data);
} catch (e) { next(e); } });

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
    await conn.query('DELETE FROM TenantAttachment WHERE ID = ?', [document.ID]);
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
