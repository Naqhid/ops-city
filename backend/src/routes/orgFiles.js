/**
 * Organization-level file/document storage.
 * Routes: GET /org-files, POST /org-files, GET /org-files/:id/download, DELETE /org-files/:id
 */
import {Router} from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {pool} from '../db.js';
import {isPlatformAdmin, requireOrganization, requireWriteAccess} from '../middleware/auth.js';
import {appendActivity, requirePermission} from '../permissions.js';

const router = Router();
router.use(requireOrganization);

const here = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.resolve(here, '../../uploads');
const ALLOWED = {
  '.pdf': 'application/pdf', '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain', '.csv': 'text/csv',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
};
const MAX = 15 * 1024 * 1024;
const bad = (msg, status = 400) => Object.assign(new Error(msg), {status});
const upload = multer({storage: multer.memoryStorage(), limits: {fileSize: MAX, files: 1}});

function orgScope(req) {
  if (isPlatformAdmin(req.user)) return {sql: '', params: []};
  return {sql: ' AND OrganizationID = ?', params: [req.user.organizationId]};
}

// Create OrgFile table on first run if not present
const ENSURE_TABLE = pool.query(`
  CREATE TABLE IF NOT EXISTS \`OrgFile\` (
    \`FileID\` BIGINT NOT NULL AUTO_INCREMENT,
    \`OrganizationID\` INT NOT NULL,
    \`Title\` VARCHAR(255) NULL,
    \`FileName\` VARCHAR(255) NOT NULL,
    \`MimeType\` VARCHAR(120) NOT NULL,
    \`FileSize\` INT NOT NULL,
    \`StoragePath\` VARCHAR(400) NOT NULL,
    \`CreatedBy\` VARCHAR(254) NOT NULL,
    \`CreatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (\`FileID\`),
    KEY \`idx_orgfile_org\` (\`OrganizationID\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`).catch(() => {/* already exists */});

router.get('/', requirePermission('organizations.view'), async (req, res, next) => { try {
  await ENSURE_TABLE;
  const orgId = req.query.organizationId ? Number(req.query.organizationId) : req.user.organizationId;
  if (!orgId) return res.json({data: []});
  if (!isPlatformAdmin(req.user) && orgId !== req.user.organizationId) return res.status(403).json({error: 'Access denied'});
  const [rows] = await pool.query(
    'SELECT FileID,OrganizationID,Title,FileName,MimeType,FileSize,CreatedBy,CreatedAt FROM OrgFile WHERE OrganizationID = ? ORDER BY FileID DESC',
    [orgId]
  );
  res.json({data: rows});
} catch (e) { next(e); } });

router.post('/', requirePermission('organizations.edit'), requireWriteAccess, upload.single('file'), async (req, res, next) => { try {
  await ENSURE_TABLE;
  if (!req.file || !req.file.buffer.length) throw bad('A non-empty file is required');
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (!ALLOWED[ext]) throw bad('File type is not allowed');
  const orgId = req.body.organizationId ? Number(req.body.organizationId) : req.user.organizationId;
  if (!orgId) throw bad('Organization is required');
  if (!isPlatformAdmin(req.user) && orgId !== req.user.organizationId) throw bad('Access denied', 403);
  const dir = path.join(UPLOAD_DIR, `org-${orgId}`);
  await fs.mkdir(dir, {recursive: true});
  const stored = `${crypto.randomUUID()}${ext}`;
  await fs.writeFile(path.join(dir, stored), req.file.buffer);
  const title = String(req.body.title || req.file.originalname).slice(0, 255);
  const original = path.basename(req.file.originalname).slice(0, 255);
  try {
    const [r] = await pool.query(
      'INSERT INTO OrgFile (OrganizationID,Title,FileName,MimeType,FileSize,StoragePath,CreatedBy) VALUES (?,?,?,?,?,?,?)',
      [orgId, title, original, ALLOWED[ext], req.file.size, `org-${orgId}/${stored}`, req.user.email]
    );
    const [rows] = await pool.query('SELECT FileID,OrganizationID,Title,FileName,MimeType,FileSize,CreatedBy,CreatedAt FROM OrgFile WHERE FileID = ?', [r.insertId]);
    await appendActivity(pool, {organizationId: orgId, entityType: 'organizations', entityId: orgId, action: 'document_uploaded', changes: {fileId: r.insertId, fileName: original, title}, user: req.user});
    res.status(201).json({data: rows[0]});
  } catch (e) { await fs.unlink(path.join(dir, stored)).catch(() => {}); throw e; }
} catch (e) { next(e); } });

router.get('/:id/download', requirePermission('organizations.view'), async (req, res, next) => { try {
  await ENSURE_TABLE;
  const sc = orgScope(req);
  const [rows] = await pool.query(`SELECT * FROM OrgFile WHERE FileID = ?${sc.sql} LIMIT 1`, [req.params.id, ...sc.params]);
  if (!rows.length) throw bad('File not found', 404);
  const f = rows[0];
  const full = path.resolve(UPLOAD_DIR, f.StoragePath);
  if (!full.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) throw bad('File not found', 404);
  res.setHeader('Content-Type', f.MimeType);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.FileName)}`);
  res.sendFile(full, err => { if (err && !res.headersSent) next(bad('File not found', 404)); });
} catch (e) { next(e); } });

router.delete('/:id', requirePermission('organizations.edit'), requireWriteAccess, async (req, res, next) => { try {
  await ENSURE_TABLE;
  const sc = orgScope(req);
  const [rows] = await pool.query(`SELECT * FROM OrgFile WHERE FileID = ?${sc.sql} LIMIT 1`, [req.params.id, ...sc.params]);
  if (!rows.length) throw bad('File not found', 404);
  const f = rows[0];
  await pool.query('DELETE FROM OrgFile WHERE FileID = ?', [f.FileID]);
  await appendActivity(pool, {organizationId: f.OrganizationID, entityType: 'organizations', entityId: f.OrganizationID, action: 'document_deleted', changes: {fileId: f.FileID, fileName: f.FileName, title: f.Title}, user: req.user});
  await fs.unlink(path.resolve(UPLOAD_DIR, f.StoragePath)).catch(() => {});
  res.json({success: true});
} catch (e) { next(e); } });

export default router;
