import {Router} from 'express';
import {pool} from '../db.js';
import {isPlatformAdmin, requireOrganization, requireWriteAccess} from '../middleware/auth.js';
import {appendActivity, hasPermission, permissionsForUser} from '../permissions.js';
import {invoicePdf, agreementPdf} from '../documents/pdf.js';
import {createMailer} from '../documents/mailer.js';
import {randomUUID} from 'node:crypto';

const router = Router();
router.use(requireOrganization);
const bad = (message, status = 400) => Object.assign(new Error(message), {status});
const entityAreas = {building: 'building_leases', tenant: 'tenant_leases'};
const scope = req => isPlatformAdmin(req.user)
  ? {sql: '', params: []}
  : {sql: ' AND OrganizationID = ?', params: [req.user.organizationId]};

function requireAccess(area, action) {
  return async (req, res, next) => {
    try {
      const permissions = await permissionsForUser(req.user);
      if (!hasPermission(permissions, `${area}.${action}`)) {
        return res.status(403).json({error: 'You do not have permission to perform this action'});
      }
      next();
    } catch (e) { next(e); }
  };
}

function dateValue(value, label) {
  const text = String(value ?? '');
  const parsed = new Date(`${text}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw bad(`${label} must be a valid date in YYYY-MM-DD format`);
  }
  return text;
}

function amountValue(value, label, {allowZero = true} = {}) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || (!allowZero && amount === 0) || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-8) {
    throw bad(`${label} must be a non-negative amount with no more than two decimal places`);
  }
  return amount;
}

let extraCostCache = null;
async function extraCostColumns(conn) {
  if (extraCostCache && extraCostCache.length === 3) return extraCostCache;
  const [rows] = await conn.query("SHOW COLUMNS FROM PropertyLease WHERE Field IN ('MaintenanceCost','PrivParkingCost','MiscCost')");
  extraCostCache = rows.map(row => row.Field);
  return extraCostCache;
}

function validatePeriod(startDate, endDate) {
  if (endDate <= startDate) throw bad('Lease end date must be after its start date');
}

async function loadBuilding(req, buildingId, conn = pool) {
  const clause = isPlatformAdmin(req.user) ? '' : ' AND Organization_OrganizationID = ?';
  const params = isPlatformAdmin(req.user) ? [buildingId] : [buildingId, req.user.organizationId];
  const [rows] = await conn.query(
    `SELECT BuildingID,Organization_OrganizationID OrganizationID FROM Building WHERE BuildingID = ?${clause} LIMIT 1`,
    params
  );
  if (!rows.length) throw bad('Building not found in your organization', 404);
  return rows[0];
}

async function loadTenant(req, tenantId, conn = pool) {
  const clause = isPlatformAdmin(req.user) ? '' : ' AND OrganizationID = ?';
  const params = isPlatformAdmin(req.user) ? [tenantId] : [tenantId, req.user.organizationId];
  const [rows] = await conn.query(
    `SELECT TenantID,UnitID,BuildingID,OrganizationID,Status FROM Tenant WHERE TenantID = ?${clause} LIMIT 1`,
    params
  );
  if (!rows.length) throw bad('Tenant not found in your organization', 404);
  return rows[0];
}

async function loadLease(req, leaseId, conn = pool, lock = false) {
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM PropertyLease WHERE LeaseID = ?${ownScope.sql} LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [leaseId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Lease not found', 404);
  return rows[0];
}

async function saveLease(req, entityType, body, previous = null) {
  if (!entityAreas[entityType]) throw bad('Lease type must be building or tenant');
  const startDate = dateValue(body.StartDate ?? previous?.StartDate, 'Start date');
  const endDate = dateValue(body.EndDate ?? previous?.EndDate, 'End date');
  validatePeriod(startDate, endDate);
  const status = String(body.Status ?? previous?.Status ?? 'Draft');
  if (!['Draft', 'Active', 'Inactive', 'Expired', 'Closing', 'Closed'].includes(status)) throw bad('Lease status is invalid');
  const monthlyRent = amountValue(body.MonthlyRent ?? previous?.MonthlyRent ?? 0, 'Monthly rent');
  const securityDeposit = amountValue(body.SecurityDeposit ?? previous?.SecurityDeposit ?? 0, 'Security deposit');
  const currency = String(body.Currency ?? previous?.Currency ?? '').trim().toUpperCase();
  if (!/^[A-Z]{3,10}$/.test(currency)) throw bad('A valid currency code is required');
  const noticePeriod = body.NoticePeriod ?? previous?.NoticePeriod ?? null;
  if (noticePeriod !== null && (!Number.isInteger(Number(noticePeriod)) || Number(noticePeriod) < 0)) throw bad('Notice period must be a non-negative whole number');
  const noticePeriodType = body.NoticePeriodType ?? previous?.NoticePeriodType ?? null;
  if (noticePeriodType && !['Days', 'Months', 'Years'].includes(noticePeriodType)) throw bad('Notice period type is invalid');
  const noticeDate = body.NoticeDate ? dateValue(body.NoticeDate, 'Notice date') : (previous?.NoticeDate || null);
  const renewalDate = body.RenewalDate ? dateValue(body.RenewalDate, 'Renewal date') : (previous?.RenewalDate || null);
  if (noticeDate && noticeDate > endDate) throw bad('Notice date cannot be after the lease end date');
  if (renewalDate && (renewalDate < startDate || renewalDate > endDate)) throw bad('Renewal date must fall within the lease period');

  let building, tenant, unitId = null, organizationId;
  if (entityType === 'building') {
    const buildingId = body.BuildingID ?? previous?.BuildingID;
    building = await loadBuilding(req, buildingId);
    organizationId = building.OrganizationID;
    const ownerId = body.OwnerID ?? previous?.OwnerID;
    if (!ownerId) throw bad('Building owner is required for an owner lease');
    const [owners] = await pool.query('SELECT OwnerID FROM Owner WHERE OwnerID = ? AND OrganizationID = ? LIMIT 1', [ownerId, organizationId]);
    if (!owners.length) throw bad('Owner does not belong to this organization');
  } else {
    tenant = await loadTenant(req, body.TenantID ?? previous?.TenantID);
    if (!tenant.UnitID) throw bad('Allocate the tenant to a unit before creating a lease');
    if (status === 'Active' && String(tenant.Status).toLowerCase() !== 'active') throw bad('An active lease requires an active tenant');
    unitId = tenant.UnitID;
    organizationId = tenant.OrganizationID;
    if (tenant.BuildingID) building = await loadBuilding(req, tenant.BuildingID);
  }
  if (isPlatformAdmin(req.user)) {
    const requestedOrganization = body.OrganizationID ?? previous?.OrganizationID ?? organizationId;
    if (!requestedOrganization || Number(requestedOrganization) !== Number(organizationId)) {
      throw bad('Lease organization must match its building or tenant');
    }
  }
  if (!organizationId) throw bad('Lease organization could not be determined');

  const entityKey = entityType === 'building' ? 'BuildingID' : 'TenantID';
  const entityId = entityType === 'building' ? building.BuildingID : tenant.TenantID;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let version = previous?.Version;
    if (!previous) {
      const [versions] = await conn.query(
        `SELECT COALESCE(MAX(Version), 0) version FROM PropertyLease
         WHERE EntityType = ? AND ${entityKey} = ? AND OrganizationID = ? FOR UPDATE`,
        [entityType, entityId, organizationId]
      );
      version = Number(versions[0].version) + 1;
    }
    if (entityType === 'tenant' && status === 'Active') {
      const [overlaps] = await conn.query(
        `SELECT LeaseID FROM PropertyLease
         WHERE UnitID = ? AND Status = 'Active' AND LeaseID <> ?
           AND StartDate <= ? AND EndDate >= ? LIMIT 1`,
        [unitId, previous?.LeaseID ?? 0, endDate, startDate]
      );
      if (overlaps.length) throw bad('An active lease already overlaps this unit and period', 409);
    }
    const values = {
      OrganizationID: organizationId,
      EntityType: entityType,
      BuildingID: entityType === 'building' ? entityId : (building?.BuildingID ?? null),
      TenantID: entityType === 'tenant' ? entityId : null,
      UnitID: unitId,
      OwnerID: body.OwnerID ?? previous?.OwnerID ?? null,
      Version: version,
      Status: status,
      StartDate: startDate,
      EndDate: endDate,
      NoticePeriod: noticePeriod,
      NoticePeriodType: noticePeriodType,
      NoticeDate: noticeDate,
      RenewalDate: renewalDate,
      MonthlyRent: monthlyRent,
      Currency: currency,
      SecurityDeposit: securityDeposit,
      PaymentMethod: body.PaymentMethod ?? previous?.PaymentMethod ?? null,
      Reference: body.Reference ?? previous?.Reference ?? null,
      Description: body.Description ?? previous?.Description ?? null,
      UpdatedBy: req.user.email,
    };
    // Extra monthly costs (migration 022). Only written once the columns exist, so leases keep saving before it runs.
    for (const key of await extraCostColumns(conn)) {
      const raw = body[key] ?? previous?.[key] ?? null;
      const amount = raw === null || raw === '' ? null : Number(raw);
      if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw bad(`${key.replace(/([A-Z])/g, ' $1').trim()} must be a non-negative amount`);
      values[key] = amount;
    }
    let leaseId = previous?.LeaseID;
    if (previous) {
      const [paid] = await conn.query(
        `SELECT COUNT(*) count FROM LeaseSchedule WHERE LeaseID = ? AND PaidAmount > 0`,
        [leaseId]
      );
      if (Number(paid[0].count) > 0) throw bad('A lease with posted payments cannot be edited; create a renewal or adjustment', 409);
      const fields = Object.keys(values).filter(key => key !== 'OrganizationID' && key !== 'EntityType' && key !== 'Version');
      await conn.query(
        `UPDATE PropertyLease SET ${fields.map(key => `\`${key}\` = ?`).join(',')} WHERE LeaseID = ? AND OrganizationID = ?`,
        [...fields.map(key => values[key]), leaseId, organizationId]
      );
    } else {
      values.CreatedBy = req.user.email;
      const keys = Object.keys(values);
      const [result] = await conn.query(
        `INSERT INTO PropertyLease (${keys.map(key => `\`${key}\``).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
        keys.map(key => values[key])
      );
      leaseId = result.insertId;
    }
    const [leaseRows] = await conn.query('SELECT * FROM PropertyLease WHERE LeaseID = ?', [leaseId]);
    const lease = leaseRows[0];
    await appendActivity(conn, {
      organizationId,
      entityType: `${entityType}-leases`,
      entityId: leaseId,
      action: previous ? 'update' : 'create',
      changes: previous ? {before: previous, after: lease} : {after: lease},
      user: req.user,
    });
    await conn.commit();
    return lease;
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}

router.get('/leases/:entityType', async (req, res, next) => { try {
  const area = entityAreas[req.params.entityType];
  if (!area) throw bad('Lease type must be building or tenant');
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${area}.view`)) return res.status(403).json({error: 'You do not have permission to view these leases'});
  const ownScope = scope(req);
  const idColumn = req.params.entityType === 'building' ? 'BuildingID' : 'TenantID';
  const params = [req.params.entityType, ...(req.params.entityType === 'building' && req.query.buildingId ? [req.query.buildingId] : []),
    ...(req.params.entityType === 'tenant' && req.query.tenantId ? [req.query.tenantId] : []), ...ownScope.params];
  const filters = ['EntityType = ?'];
  if (req.params.entityType === 'building' && req.query.buildingId) filters.push('BuildingID = ?');
  if (req.params.entityType === 'tenant' && req.query.tenantId) filters.push('TenantID = ?');
  if (ownScope.sql) filters.push('OrganizationID = ?');
  const [rows] = await pool.query(`SELECT * FROM PropertyLease WHERE ${filters.join(' AND ')} ORDER BY Version DESC, LeaseID DESC`, params);
  res.json({data: rows});
} catch (e) { next(e); } });

router.get('/tenant-directory', requireAccess('tenants', 'view'), async (req, res, next) => { try {
  const ownScope = scope(req);
  const [rows] = await pool.query(`SELECT t.*,u.UnitName,u.UnitCode,f.FloorName,f.FlCode FloorCode,
      lease.LeaseID,lease.Status ContractStatus,lease.StartDate ContractStartDate,lease.EndDate ContractEndDate,lease.RenewalDate,
      COALESCE(schedule.OutstandingBalance,0) OutstandingBalance,
      CASE WHEN schedule.LeaseID IS NULL THEN 'No schedule'
           WHEN schedule.OutstandingBalance = 0 THEN 'Paid'
           WHEN schedule.PaidAmount > 0 THEN 'Partially Paid'
           WHEN schedule.OverdueBalance > 0 THEN 'Overdue'
           ELSE 'Pending' END PaymentStatus
    FROM Tenant t
    LEFT JOIN Unit u ON u.UnitID=t.UnitID
    LEFT JOIN Floor f ON f.FloorID=COALESCE(t.FloorID,u.Floor_FloorID)
    LEFT JOIN PropertyLease lease ON lease.LeaseID=(
      SELECT latest.LeaseID FROM PropertyLease latest WHERE latest.EntityType='tenant' AND latest.TenantID=t.TenantID
      ORDER BY latest.Version DESC,latest.LeaseID DESC LIMIT 1
    )
    LEFT JOIN (
      SELECT s.LeaseID,SUM(GREATEST(s.Balance,0)) OutstandingBalance,
        SUM(s.PaidAmount) PaidAmount,
        SUM(CASE WHEN s.Balance>0 AND s.DueDate<CURRENT_DATE THEN s.Balance ELSE 0 END) OverdueBalance
      FROM LeaseSchedule s WHERE s.Status NOT IN ('Waived','Cancelled') GROUP BY s.LeaseID
    ) schedule ON schedule.LeaseID=lease.LeaseID
    WHERE 1=1${ownScope.sql ? ' AND t.OrganizationID=?' : ''}
    ORDER BY t.Name,t.TenantID`, ownScope.params);
  res.json({data: rows});
} catch (e) { next(e); } });

router.post('/leases/:entityType', requireWriteAccess, async (req, res, next) => { try {
  const area = entityAreas[req.params.entityType];
  if (!area) throw bad('Lease type must be building or tenant');
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${area}.create`)) return res.status(403).json({error: 'You do not have permission to create leases'});
  const lease = await saveLease(req, req.params.entityType, req.body || {});
  res.status(201).json({data: lease});
} catch (e) { next(e); } });

router.post('/leases/:leaseId/renew', requireWriteAccess, async (req, res, next) => { try {
  const previous = await loadLease(req, req.params.leaseId);
  const permissions = await permissionsForUser(req.user);
  const area = entityAreas[previous.EntityType];
  if (!hasPermission(permissions, `${area}.renew`)) return res.status(403).json({error: 'You do not have permission to renew this lease'});
  const body = {
    OrganizationID: previous.OrganizationID,
    BuildingID: previous.BuildingID,
    TenantID: previous.TenantID,
    OwnerID: previous.OwnerID,
    Status: req.body?.Status ?? 'Draft',
    StartDate: req.body?.StartDate ?? String(previous.EndDate).slice(0, 10),
    EndDate: req.body?.EndDate ?? String(previous.EndDate).slice(0, 10),
    NoticePeriod: req.body?.NoticePeriod ?? previous.NoticePeriod,
    NoticePeriodType: req.body?.NoticePeriodType ?? previous.NoticePeriodType,
    NoticeDate: req.body?.NoticeDate ?? previous.NoticeDate,
    RenewalDate: req.body?.RenewalDate ?? null,
    MonthlyRent: req.body?.MonthlyRent ?? previous.MonthlyRent,
    Currency: req.body?.Currency ?? previous.Currency,
    SecurityDeposit: req.body?.SecurityDeposit ?? previous.SecurityDeposit,
    PaymentMethod: req.body?.PaymentMethod ?? previous.PaymentMethod,
    Reference: req.body?.Reference ?? previous.Reference,
    Description: req.body?.Description ?? previous.Description,
  };
  const lease = await saveLease(req, previous.EntityType, body);
  res.status(201).json({data: lease});
} catch (e) { next(e); } });

router.put('/leases/:leaseId', requireWriteAccess, async (req, res, next) => { try {
  const lease = await loadLease(req, req.params.leaseId);
  const permissions = await permissionsForUser(req.user);
  const area = entityAreas[lease.EntityType];
  if (!hasPermission(permissions, `${area}.edit`)) return res.status(403).json({error: 'You do not have permission to edit this lease'});
  res.json({data: await saveLease(req, lease.EntityType, req.body || {}, lease)});
} catch (e) { next(e); } });

function monthlyDueDates(startValue, endValue) {
  const [startYear, startMonth, startDay] = startValue.split('-').map(Number);
  const end = new Date(`${endValue}T00:00:00Z`);
  const dates = [];
  for (let monthIndex = startYear * 12 + startMonth - 1; ; monthIndex++) {
    const year = Math.floor(monthIndex / 12);
    const month = monthIndex % 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const day = Math.min(startDay, lastDay);
    const due = new Date(Date.UTC(year, month, day));
    if (due > end) break;
    dates.push(due.toISOString().slice(0, 10));
  }
  return dates;
}

router.get('/leases/:leaseId/schedules', async (req, res, next) => { try {
  const lease = await loadLease(req, req.params.leaseId);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.view`)) return res.status(403).json({error: 'You do not have permission to view this schedule'});
  const [rows] = await pool.query('SELECT * FROM LeaseSchedule WHERE LeaseID = ? ORDER BY DueDate,ScheduleID', [lease.LeaseID]);
  res.json({data: rows});
} catch (e) { next(e); } });

router.post('/leases/:leaseId/schedules', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  const lease = await loadLease(req, req.params.leaseId);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.create`)) throw bad('You do not have permission to add lease charges', 403);
  const chargeType = String(req.body?.ChargeType ?? '').trim();
  if (!chargeType) throw bad('Charge type is required');
  const description = String(req.body?.Description ?? chargeType).trim();
  const dueDate = dateValue(req.body?.DueDate, 'Due date');
  const expected = amountValue(req.body?.ExpectedAmount, 'Expected amount', {allowZero: false});
  const initialPayment = amountValue(req.body?.InitialPayment ?? 0, 'Initial payment');
  if (initialPayment > expected) throw bad('Initial payment cannot exceed the charge amount');
  const currency = String(req.body?.Currency ?? lease.Currency).trim().toUpperCase();
  if (currency !== lease.Currency) throw bad('Charge currency must match the lease currency');
  const paymentMethod = String(req.body?.PaymentMethod ?? '').trim();
  if (initialPayment > 0 && !paymentMethod) throw bad('Payment method is required for an initial payment');
  const paymentDate = initialPayment > 0 ? dateValue(req.body?.PaymentDate ?? dueDate, 'Payment date') : null;
  const balance = Number((expected - initialPayment).toFixed(2));
  const status = initialPayment === 0 ? 'Pending' : balance === 0 ? 'Paid' : 'Partially Paid';
  await conn.beginTransaction();
  const lockedLease = await loadLease(req, lease.LeaseID, conn, true);
  const [result] = await conn.query(
    `INSERT INTO LeaseSchedule
     (OrganizationID,LeaseID,ChargeType,Description,DueDate,Year,Month,ExpectedAmount,PaidAmount,Balance,Currency,Status,CreatedBy)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [lockedLease.OrganizationID, lockedLease.LeaseID, chargeType.slice(0, 60), description.slice(0, 500), dueDate,
      Number(dueDate.slice(0, 4)), Number(dueDate.slice(5, 7)), expected, initialPayment, balance, currency, status, req.user.email]
  );
  if (initialPayment > 0) {
    await conn.query(
      `INSERT INTO LeasePayment
       (OrganizationID,ScheduleID,Amount,PaymentDate,PaymentMethod,Reference,CreatedBy)
       VALUES (?,?,?,?,?,?,?)`,
      [lockedLease.OrganizationID, result.insertId, initialPayment, paymentDate, paymentMethod, req.body?.Reference || null, req.user.email]
    );
  }
  const [rows] = await conn.query('SELECT * FROM LeaseSchedule WHERE ScheduleID = ?', [result.insertId]);
  await appendActivity(conn, {organizationId: lockedLease.OrganizationID, entityType: `${lockedLease.EntityType}-lease-schedule`, entityId: result.insertId, action: 'charge_created', changes: {after: rows[0], initialPayment}, user: req.user});
  await conn.commit();
  res.status(201).json({data: rows[0]});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.put('/schedules/:scheduleId', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM LeaseSchedule WHERE ScheduleID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.scheduleId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Schedule line not found', 404);
  const line = rows[0], lease = await loadLease(req, line.LeaseID, conn, true);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.edit`)) throw bad('You do not have permission to edit this schedule', 403);
  if (Number(line.PaidAmount) > 0) throw bad('A schedule line with posted payments cannot be edited', 409);
  const chargeType = String(req.body?.ChargeType ?? line.ChargeType).trim();
  if (!chargeType) throw bad('Charge type is required');
  const description = String(req.body?.Description ?? line.Description ?? '').trim();
  const dueDate = dateValue(req.body?.DueDate ?? String(line.DueDate).slice(0, 10), 'Due date');
  const expected = amountValue(req.body?.ExpectedAmount ?? line.ExpectedAmount, 'Expected amount', {allowZero: false});
  const currency = String(req.body?.Currency ?? line.Currency).trim().toUpperCase();
  if (currency !== lease.Currency) throw bad('Charge currency must match the lease currency');
  await conn.query(
    `UPDATE LeaseSchedule SET ChargeType = ?, Description = ?, DueDate = ?, Year = ?, Month = ?,
       ExpectedAmount = ?, Balance = ?, Currency = ? WHERE ScheduleID = ?`,
    [chargeType.slice(0, 60), description.slice(0, 500), dueDate, Number(dueDate.slice(0, 4)),
      Number(dueDate.slice(5, 7)), expected, expected, currency, line.ScheduleID]
  );
  const [updated] = await conn.query('SELECT * FROM LeaseSchedule WHERE ScheduleID = ?', [line.ScheduleID]);
  await appendActivity(conn, {organizationId: line.OrganizationID, entityType: `${lease.EntityType}-lease-schedule`, entityId: line.ScheduleID, action: 'update', changes: {before: line, after: updated[0]}, user: req.user});
  await conn.commit();
  res.json({data: updated[0]});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.delete('/schedules/:scheduleId', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM LeaseSchedule WHERE ScheduleID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.scheduleId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Schedule line not found', 404);
  const line = rows[0], lease = await loadLease(req, line.LeaseID, conn, true);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.edit`)) throw bad('You do not have permission to delete this schedule', 403);
  if (Number(line.PaidAmount) > 0) throw bad('A schedule line with posted payments cannot be deleted', 409);
  const [children] = await conn.query('SELECT COUNT(*) count FROM LeaseSchedule WHERE ParentScheduleID = ?', [line.ScheduleID]);
  if (Number(children[0].count)) throw bad('A schedule line with linked adjustments cannot be deleted', 409);
  await appendActivity(conn, {organizationId: line.OrganizationID, entityType: `${lease.EntityType}-lease-schedule`, entityId: line.ScheduleID, action: 'delete', changes: {before: line}, user: req.user});
  await conn.query('DELETE FROM LeaseSchedule WHERE ScheduleID = ?', [line.ScheduleID]);
  await conn.commit();
  res.json({success: true});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/schedules/:scheduleId/waive', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  const reason = String(req.body?.Reason ?? '').trim();
  if (!reason) throw bad('A waiver reason is required');
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM LeaseSchedule WHERE ScheduleID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.scheduleId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Schedule line not found', 404);
  const line = rows[0];
  if (Number(line.PaidAmount) > 0) throw bad('A schedule line with posted payments cannot be waived', 409);
  if (Number(line.Balance) === 0) throw bad('Schedule line is already settled', 409);
  const lease = await loadLease(req, line.LeaseID, conn, true);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.close_out`) &&
      !hasPermission(permissions, `${entityAreas[lease.EntityType]}.edit`)) {
    throw bad('You do not have permission to waive this schedule line', 403);
  }
  await conn.query(
    'UPDATE LeaseSchedule SET Status = ?, Balance = 0 WHERE ScheduleID = ?',
    ['Waived', line.ScheduleID]
  );
  await appendActivity(conn, {
    organizationId: line.OrganizationID,
    entityType: `${lease.EntityType}-lease-schedule`,
    entityId: line.ScheduleID,
    action: 'line_waived',
    changes: {before: line, reason, balanceWaived: Number(line.Balance)},
    user: req.user,
  });
  await conn.commit();
  const [updated] = await conn.query('SELECT * FROM LeaseSchedule WHERE ScheduleID = ?', [line.ScheduleID]);
  res.json({data: updated[0]});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/schedules/:scheduleId/adjustments', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  const reason = String(req.body?.Reason ?? '').trim();
  if (!reason) throw bad('An adjustment reason is required');
  const delta = Number(req.body?.Amount);
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta * 100 - Math.round(delta * 100)) > 1e-8) {
    throw bad('Adjustment amount must be a non-zero amount with no more than two decimal places');
  }
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM LeaseSchedule WHERE ScheduleID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.scheduleId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Schedule line not found', 404);
  const line = rows[0];
  const lease = await loadLease(req, line.LeaseID, conn, true);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.edit`)) {
    throw bad('You do not have permission to adjust this schedule', 403);
  }
  const absolute = Number(Math.abs(delta).toFixed(2));
  const status = delta > 0 ? 'Pending' : 'Credit';
  const [result] = await conn.query(
    `INSERT INTO LeaseSchedule
     (OrganizationID,LeaseID,ParentScheduleID,ChargeType,Description,DueDate,Year,Month,
      ExpectedAmount,PaidAmount,Balance,Currency,Status,IsAdjustment,AdjustmentReason,CreatedBy)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [line.OrganizationID, line.LeaseID, line.ScheduleID, delta > 0 ? 'Adjustment - Debit' : 'Adjustment - Credit',
      String(req.body?.Description ?? reason).trim().slice(0, 500),
      String(line.DueDate).slice(0, 10), line.Year, line.Month, absolute, 0,
      delta > 0 ? absolute : 0, line.Currency, status, 1, reason.slice(0, 500), req.user.email]
  );
  await appendActivity(conn, {
    organizationId: line.OrganizationID,
    entityType: `${lease.EntityType}-lease-schedule`,
    entityId: line.ScheduleID,
    action: 'adjustment_created',
    changes: {adjustmentScheduleId: result.insertId, amount: delta, reason},
    user: req.user,
  });
  await conn.commit();
  const [adjustment] = await conn.query('SELECT * FROM LeaseSchedule WHERE ScheduleID = ?', [result.insertId]);
  res.status(201).json({data: adjustment[0]});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/leases/:leaseId/schedules/generate', requireWriteAccess, async (req, res, next) => { try {
  const lease = await loadLease(req, req.params.leaseId);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.create`)) return res.status(403).json({error: 'You do not have permission to generate schedules'});
  const dates = monthlyDueDates(String(lease.StartDate).slice(0, 10), String(lease.EndDate).slice(0, 10));
  const amount = amountValue(lease.MonthlyRent, 'Monthly rent', {allowZero: false});
  const preview = {count: dates.length, total: Number((dates.length * amount).toFixed(2)), dates, currency: lease.Currency};
  if (req.body?.preview === true) return res.json({data: preview});
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [leaseLocks] = await conn.query(
      'SELECT LeaseID FROM PropertyLease WHERE LeaseID = ? AND OrganizationID = ? FOR UPDATE',
      [lease.LeaseID, lease.OrganizationID]
    );
    if (!leaseLocks.length) throw bad('Lease not found', 404);
    const [existing] = await conn.query(
      `SELECT COUNT(*) count FROM LeaseSchedule WHERE LeaseID = ? AND ChargeType = 'Monthly Rent' FOR UPDATE`,
      [lease.LeaseID]
    );
    if (Number(existing[0].count)) throw bad('A rent schedule already exists for this lease', 409);
    for (const dueDate of dates) {
      const date = new Date(`${dueDate}T00:00:00Z`);
      await conn.query(
        `INSERT INTO LeaseSchedule
         (OrganizationID,LeaseID,ChargeType,Description,DueDate,Year,Month,ExpectedAmount,Balance,Currency,CreatedBy)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [lease.OrganizationID, lease.LeaseID, 'Monthly Rent', 'Monthly Rent', dueDate, date.getUTCFullYear(),
          date.getUTCMonth() + 1, amount, amount, lease.Currency, req.user.email]
      );
    }
    await appendActivity(conn, {organizationId: lease.OrganizationID, entityType: `${lease.EntityType}-leases`, entityId: lease.LeaseID, action: 'schedule_generated', changes: preview, user: req.user});
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
  res.status(201).json({data: preview});
} catch (e) { next(e); } });

router.post('/schedules/:scheduleId/payments', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  const amount = amountValue(req.body?.Amount, 'Payment amount', {allowZero: false});
  const paymentDate = dateValue(req.body?.PaymentDate, 'Payment date');
  const paymentMethod = String(req.body?.PaymentMethod ?? '').trim();
  if (!paymentMethod) throw bad('Payment method is required');
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM LeaseSchedule WHERE ScheduleID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.scheduleId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Schedule line not found', 404);
  const line = rows[0];
  const lease = await loadLease(req, line.LeaseID, conn, true);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.payment`)) throw bad('You do not have permission to record lease payments', 403);
  const balance = Number(line.Balance);
  if (amount > balance) throw bad('Payment cannot exceed the outstanding balance');
  const nextPaid = Number(line.PaidAmount) + amount;
  const nextBalance = Number((balance - amount).toFixed(2));
  const status = nextBalance === 0 ? 'Paid' : 'Partially Paid';
  const [result] = await conn.query(
    `INSERT INTO LeasePayment
     (OrganizationID,ScheduleID,Amount,PaymentDate,PaymentMethod,BankAccount,DebitCreditItem,Reference,Comments,CreatedBy)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [line.OrganizationID, line.ScheduleID, amount, paymentDate, paymentMethod, req.body?.BankAccount || null,
      req.body?.DebitCreditItem || null, req.body?.Reference || null, req.body?.Comments || null, req.user.email]
  );
  await conn.query('UPDATE LeaseSchedule SET PaidAmount = ?, Balance = ?, Status = ? WHERE ScheduleID = ?', [nextPaid, nextBalance, status, line.ScheduleID]);
  await appendActivity(conn, {organizationId: line.OrganizationID, entityType: `${lease.EntityType}-lease-schedule`, entityId: line.ScheduleID, action: 'payment_recorded', changes: {amount, paymentDate, paymentMethod, balanceBefore: balance, balanceAfter: nextBalance}, user: req.user});
  await conn.commit();
  res.status(201).json({data: {PaymentID: result.insertId, ScheduleID: line.ScheduleID, Amount: amount, Balance: nextBalance, Status: status}});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/leases/:leaseId/close-out', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  const closureDate = dateValue(req.body?.ClosureDate, 'Closure date');
  const reason = String(req.body?.ClosureReason ?? '').trim();
  if (!reason) throw bad('A close-out reason is required');
  await conn.beginTransaction();
  const lease = await loadLease(req, req.params.leaseId, conn, true);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.close_out`)) throw bad('You do not have permission to close this lease', 403);
  if (lease.Status === 'Closing' || lease.Status === 'Closed') throw bad('Close-out has already been started or completed', 409);
  const lines = Array.isArray(req.body?.FinalLines) ? req.body.FinalLines : [];
  for (const line of lines) {
    const amount = amountValue(line.Amount, 'Final charge/refund amount');
    if (!String(line.ChargeType ?? '').trim()) throw bad('Final charge/refund type is required');
    if (amount === 0) continue;
    await conn.query(
      `INSERT INTO LeaseSchedule
       (OrganizationID,LeaseID,ChargeType,Description,DueDate,ExpectedAmount,Balance,Currency,Status,CreatedBy)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [lease.OrganizationID, lease.LeaseID, String(line.ChargeType).slice(0, 60), String(line.Description || '').slice(0, 500),
        closureDate, amount, amount, lease.Currency, 'Close-out', req.user.email]
    );
  }
  await conn.query(
    `UPDATE PropertyLease SET Status = 'Closing', ClosureDate = ?, ClosureReason = ?, UpdatedBy = ? WHERE LeaseID = ?`,
    [closureDate, reason, req.user.email, lease.LeaseID]
  );
  await appendActivity(conn, {organizationId: lease.OrganizationID, entityType: `${lease.EntityType}-leases`, entityId: lease.LeaseID, action: 'close_out_started', changes: {closureDate, reason, finalLines: lines}, user: req.user});
  await conn.commit();
  res.json({data: {LeaseID: lease.LeaseID, Status: 'Closing'}});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/leases/:leaseId/complete-close-out', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  await conn.beginTransaction();
  const lease = await loadLease(req, req.params.leaseId, conn, true);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions, `${entityAreas[lease.EntityType]}.close_out`)) throw bad('You do not have permission to close this lease', 403);
  if (lease.Status !== 'Closing') throw bad('Start close-out before completing it', 409);
  const [outstanding] = await conn.query(
    `SELECT COUNT(*) count FROM LeaseSchedule WHERE LeaseID = ? AND Balance > 0 AND Status NOT IN ('Waived','Cancelled')`,
    [lease.LeaseID]
  );
  if (Number(outstanding[0].count)) throw bad('Settle, waive, or approve all outstanding schedule lines before completing close-out', 409);
  await conn.query('UPDATE PropertyLease SET Status = ?, UpdatedBy = ? WHERE LeaseID = ?', ['Closed', req.user.email, lease.LeaseID]);
  if (lease.EntityType === 'tenant' && lease.TenantID) {
    await conn.query('UPDATE Tenant SET Status = ? WHERE TenantID = ? AND OrganizationID = ?', ['Inactive', lease.TenantID, lease.OrganizationID]);
    if (lease.UnitID) await conn.query(
      `UPDATE Unit SET Status = 'Available' WHERE UnitID = ?`,
      [lease.UnitID]
    );
  }
  if (lease.EntityType === 'building' && lease.BuildingID) {
    await conn.query(
      `UPDATE Building SET Status = 'Returned to Owner' WHERE BuildingID = ? AND Organization_OrganizationID = ?`,
      [lease.BuildingID, lease.OrganizationID]
    );
  }
  await appendActivity(conn, {organizationId: lease.OrganizationID, entityType: `${lease.EntityType}-leases`, entityId: lease.LeaseID, action: 'close_out_completed', changes: {status: 'Closed'}, user: req.user});
  await conn.commit();
  res.json({data: {LeaseID: lease.LeaseID, Status: 'Closed'}});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/invoices', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  await conn.beginTransaction();
  let entityType = String(req.body?.EntityType ?? '').trim();
  if (!['tenant','building','expense'].includes(entityType)) throw bad('Invoice entity type is invalid');
  const permissions = await permissionsForUser(req.user);
  const invoiceArea = entityType === 'tenant' ? 'tenant_leases' : entityType === 'building' ? 'building_leases' : 'expenses';
  if (!hasPermission(permissions, `${invoiceArea}.invoice`) && !hasPermission(permissions, 'finance.post')) {
    throw bad('You do not have permission to issue this invoice or receipt', 403);
  }
  const scheduleIds = Array.isArray(req.body?.ScheduleIDs) ? [...new Set(req.body.ScheduleIDs.map(Number).filter(Number.isInteger))] : [];
  const expenseIds = Array.isArray(req.body?.ExpenseIDs) ? [...new Set(req.body.ExpenseIDs.map(Number).filter(Number.isInteger))] : [];
  let invoiceOrganizationId = isPlatformAdmin(req.user) ? Number(req.body?.OrganizationID || 0) : req.user.organizationId;
  if (!scheduleIds.length && !expenseIds.length) throw bad('Select at least one schedule or expense line');
  const documentType = String(req.body?.DocumentType ?? 'Invoice');
  if (!['Invoice','Receipt'].includes(documentType)) throw bad('Document type must be Invoice or Receipt');
  const ownScope = scope(req);
  const lines = [];
  if (scheduleIds.length) {
    const placeholders = scheduleIds.map(() => '?').join(',');
    const [rows] = await conn.query(
      `SELECT s.*,l.EntityType LeaseEntityType,l.TenantID LeaseTenantID,l.BuildingID LeaseBuildingID
       FROM LeaseSchedule s JOIN PropertyLease l ON l.LeaseID=s.LeaseID
       WHERE s.ScheduleID IN (${placeholders})${ownScope.sql ? ' AND s.OrganizationID = ?' : ''} FOR UPDATE`,
      [...scheduleIds, ...ownScope.params]
    );
    if (rows.length !== scheduleIds.length) throw bad('One or more schedule lines are outside your organization', 404);
    for (const row of rows) {
      if (row.LeaseEntityType !== entityType) throw bad('Selected lease rows do not match the invoice entity type');
      if (req.body?.EntityID && Number(req.body.EntityID) !== Number(entityType === 'tenant' ? row.LeaseTenantID : row.LeaseBuildingID)) {
        throw bad('Selected lease rows do not match the requested tenant or building');
      }
      if (invoiceOrganizationId && Number(row.OrganizationID) !== Number(invoiceOrganizationId)) throw bad('Invoice lines must belong to one organization');
      invoiceOrganizationId = Number(row.OrganizationID);
      const amount = Number(documentType === 'Receipt' ? row.PaidAmount : row.ExpectedAmount);
      if (documentType === 'Receipt' && amount <= 0) throw bad('Receipts can only be issued for schedule lines with recorded payments');
      lines.push({SourceType:'schedule',SourceID:Number(row.ScheduleID),Description:String(row.Description || row.ChargeType),Amount:amount,Currency:String(row.Currency)});
    }
  }
  if (expenseIds.length) {
    if (scheduleIds.length || entityType !== 'expense') throw bad('Building expense rows must be invoiced separately');
    const placeholders = expenseIds.map(() => '?').join(',');
    const [rows] = await conn.query(
      `SELECT * FROM PropertyExpense WHERE ExpenseID IN (${placeholders})${ownScope.sql ? ' AND OrganizationID = ?' : ''} FOR UPDATE`,
      [...expenseIds, ...ownScope.params]
    );
    if (rows.length !== expenseIds.length) throw bad('One or more expense lines are outside your organization', 404);
    for (const row of rows) {
      if (req.body?.EntityID && Number(req.body.EntityID) !== Number(row.BuildingID)) throw bad('Selected expense rows do not match the requested building');
      if (invoiceOrganizationId && Number(row.OrganizationID) !== Number(invoiceOrganizationId)) throw bad('Invoice lines must belong to one organization');
      invoiceOrganizationId = Number(row.OrganizationID);
      const amount = Number(documentType === 'Receipt' ? row.PaidAmount : row.Amount);
      if (documentType === 'Receipt' && amount <= 0) throw bad('Receipts can only be issued for expense rows with recorded payments');
      lines.push({SourceType:'expense',SourceID:Number(row.ExpenseID),Description:String(row.Description || row.ExpenseType),Amount:amount,Currency:String(row.Currency)});
    }
  }
  if ((entityType === 'expense' && !expenseIds.length) || (entityType !== 'expense' && !scheduleIds.length)) throw bad('Selected lines do not match the invoice entity type');
  const currencies = [...new Set(lines.map(line => line.Currency))];
  if (currencies.length !== 1) throw bad('Invoice lines must use one currency');
  const subtotal = Number(lines.reduce((sum, line) => sum + line.Amount, 0).toFixed(2));
  const organizationId = invoiceOrganizationId;
  const [orgRows] = await conn.query('SELECT Name,AddLine1,AddLine2,City,Country,Phone,Email FROM Organization WHERE OrganizationID = ? LIMIT 1', [organizationId]);
  const org = orgRows[0];
  if (!org) throw bad('Organization is required');
  const recipientName = String(req.body?.RecipientName ?? '').trim().slice(0,254) || null;
  const recipientEmail = String(req.body?.RecipientEmail ?? '').trim().slice(0,254) || null;
  if (recipientEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipientEmail)) throw bad('Recipient email is invalid');
  const documentNumber = `${documentType === 'Receipt' ? 'RCT' : 'INV'}-${randomUUID().replace(/-/g,'').slice(0,12).toUpperCase()}`;
  const [result] = await conn.query(
    `INSERT INTO InvoiceDocument
     (OrganizationID,DocumentNumber,DocumentType,EntityType,EntityID,RecipientName,RecipientEmail,Currency,Subtotal,Status,CreatedBy)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [organizationId, documentNumber, documentType, entityType, String(req.body?.EntityID ?? '').slice(0,100) || null, recipientName, recipientEmail, currencies[0], subtotal, 'Issued', req.user.email]
  );
  for (const line of lines) {
    await conn.query(
      'INSERT INTO InvoiceLine (InvoiceID,SourceType,SourceID,Description,Amount,Currency) VALUES (?,?,?,?,?,?)',
      [result.insertId,line.SourceType,line.SourceID,line.Description.slice(0,500),line.Amount,line.Currency]
    );
  }
  if (scheduleIds.length) {
    await conn.query(`UPDATE LeaseSchedule SET InvoiceStatus = ? WHERE ScheduleID IN (${scheduleIds.map(()=>'?').join(',')})`, [documentType, ...scheduleIds]);
  }
  const [invoiceRows] = await conn.query('SELECT * FROM InvoiceDocument WHERE InvoiceID = ?', [result.insertId]);
  const pdfData = await invoicePdf(invoiceRows[0], lines, org);
  await conn.query('UPDATE InvoiceDocument SET PdfData = ? WHERE InvoiceID = ?', [pdfData, result.insertId]);
  await appendActivity(conn,{organizationId,entityType:'invoices',entityId:result.insertId,action:'issued',changes:{documentNumber,documentType,subtotal,currency:currencies[0],lines},user:req.user});
  await conn.commit();
  const [invoice] = await conn.query('SELECT InvoiceID,OrganizationID,DocumentNumber,DocumentType,EntityType,EntityID,RecipientName,RecipientEmail,Currency,Subtotal,Status,CreatedBy,CreatedAt FROM InvoiceDocument WHERE InvoiceID = ?', [result.insertId]);
  const [invoiceLines] = await conn.query('SELECT * FROM InvoiceLine WHERE InvoiceID = ?', [result.insertId]);
  res.status(201).json({data:{...invoice[0],Lines:invoiceLines}});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/agreements/generate', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions,'agreements.generate')) throw bad('You do not have permission to generate agreements',403);
  const entityType = String(req.body?.EntityType ?? '');
  if (!['tenant','building'].includes(entityType)) throw bad('Agreement entity type must be tenant or building');
  const entityId = Number(req.body?.EntityID);
  const templateId = Number(req.body?.TemplateID);
  if (!Number.isInteger(entityId) || entityId <= 0 || !Number.isInteger(templateId) || templateId <= 0) throw bad('A valid entity and agreement template are required');
  await conn.beginTransaction();
  let entity, organizationId;
  if (entityType === 'tenant') {
    entity = await loadTenant(req,entityId,conn);
    organizationId = Number(entity.OrganizationID);
  } else {
    entity = await loadBuilding(req,entityId,conn);
    organizationId = Number(entity.OrganizationID);
  }
  const [templateRows] = await conn.query(
    `SELECT AgreementID,OrganizationID,TemplateName,TemplateContent FROM AgreementTemplate
     WHERE AgreementID=? AND (OrganizationID=? OR OrganizationID IS NULL) LIMIT 1 FOR UPDATE`,
    [templateId,organizationId]
  );
  if (!templateRows.length) throw bad('Agreement template not found for this organization',404);
  const [orgRows] = await conn.query('SELECT Name FROM Organization WHERE OrganizationID=?',[organizationId]);
  if (!orgRows.length) throw bad('Organization not found',404);
  let personName = '', ownerName = '', lease = null, scheduleRows = [];
  if (entityType === 'tenant') {
    const [tenantRows] = await conn.query(
      'SELECT TenantID,Name,BuildingID,LDStartDate,LDEndDate,ContractTermYears,ContractTermMonths,ContractTermDays,LDLeaseAmount,RDRentAmont,RDSecurityAmount,RDSecurityDeposit FROM Tenant WHERE TenantID=? AND OrganizationID=?',
      [entityId,organizationId]
    );
    if (!tenantRows.length) throw bad('Tenant not found',404);
    personName = String(tenantRows[0].Name);
    const leaseId = req.body?.LeaseID ? Number(req.body.LeaseID) : null;
    if (leaseId) {
      lease = await loadLease(req,leaseId,conn);
      if (lease.EntityType !== 'tenant' || Number(lease.TenantID) !== entityId) throw bad('Lease does not belong to this tenant');
    } else {
      const [leases] = await conn.query(
        `SELECT * FROM PropertyLease WHERE EntityType='tenant' AND TenantID=? AND OrganizationID=?
         ORDER BY (Status='Active') DESC,Version DESC LIMIT 1`,
        [entityId,organizationId]
      );
      lease = leases[0] || null;
    }
    if (lease) {
      const [rows] = await conn.query('SELECT DueDate,ChargeType,ExpectedAmount,Currency FROM LeaseSchedule WHERE LeaseID=? ORDER BY DueDate',[lease.LeaseID]);
      scheduleRows = rows;
    }
  } else {
    const [buildingRows] = await conn.query(
      'SELECT BuildingID,OwnerName,Name,StartDate,EndDate,LeaseYears,Rent,Advance FROM Building WHERE BuildingID=? AND Organization_OrganizationID=?',
      [entityId,organizationId]
    );
    if (!buildingRows.length) throw bad('Building not found',404);
    ownerName = String(buildingRows[0].OwnerName || '');
    personName = String(buildingRows[0].Name || '');
    const leaseId = req.body?.LeaseID ? Number(req.body.LeaseID) : null;
    if (leaseId) {
      lease = await loadLease(req,leaseId,conn);
      if (lease.EntityType !== 'building' || Number(lease.BuildingID) !== entityId) throw bad('Lease does not belong to this building');
    } else {
      const [leases] = await conn.query(
        `SELECT * FROM PropertyLease WHERE EntityType='building' AND BuildingID=? AND OrganizationID=?
         ORDER BY (Status='Active') DESC,Version DESC LIMIT 1`,
        [entityId,organizationId]
      );
      lease = leases[0] || null;
    }
    if (lease) {
      const [rows] = await conn.query('SELECT DueDate,ChargeType,ExpectedAmount,Currency FROM LeaseSchedule WHERE LeaseID=? ORDER BY DueDate',[lease.LeaseID]);
      scheduleRows = rows;
    }
  }
  if (!lease) throw bad('Save a lease before generating an agreement');
  const starts = String(lease.StartDate).slice(0,10), ends = String(lease.EndDate).slice(0,10);
  const values = {
    OrganizationName:orgRows[0].Name,
    TenantName:entityType==='tenant' ? personName : '',
    OwnerName:entityType==='building' ? ownerName : personName,
    ContractStartDate:starts,
    ContractEndDate:ends,
    ContractYear:lease.NoticePeriodType==='Years' ? lease.NoticePeriod : '',
    ContractMonth:lease.NoticePeriodType==='Months' ? lease.NoticePeriod : '',
    ContractDays:lease.NoticePeriodType==='Days' ? lease.NoticePeriod : '',
    MonthlyRent:Number(lease.MonthlyRent).toFixed(2),
    SecurityDeposit:Number(lease.SecurityDeposit).toFixed(2),
    'W&E_Deposit':scheduleRows.filter(row=>String(row.ChargeType).toLowerCase().includes('electric')).map(row=>`${row.DueDate}: ${row.Currency} ${Number(row.ExpectedAmount).toFixed(2)}`).join('; '),
    MaintenanceDeposit:scheduleRows.filter(row=>String(row.ChargeType).toLowerCase().includes('maintenance')).map(row=>`${row.DueDate}: ${row.Currency} ${Number(row.ExpectedAmount).toFixed(2)}`).join('; '),
    Miscellaneous:scheduleRows.filter(row=>String(row.ChargeType).toLowerCase()==='miscellaneous').map(row=>`${row.DueDate}: ${row.Currency} ${Number(row.ExpectedAmount).toFixed(2)}`).join('; '),
    Others:scheduleRows.filter(row=>!['monthly rent','security deposit'].includes(String(row.ChargeType).toLowerCase())).map(row=>`${row.DueDate}: ${row.Currency} ${Number(row.ExpectedAmount).toFixed(2)}`).join('; '),
    PaymentSchedule:scheduleRows.map(row=>`${String(row.DueDate).slice(0,10)} ${row.ChargeType} ${row.Currency} ${Number(row.ExpectedAmount).toFixed(2)}`).join('\n'),
    CurrentDate:new Date().toISOString().slice(0,10),
  };
  const documentNumber=`AGR-${randomUUID().replace(/-/g,'').slice(0,12).toUpperCase()}`;
  const pdfData=await agreementPdf({name:templateRows[0].TemplateName,documentNumber,content:templateRows[0].TemplateContent,values});
  const [result]=await conn.query(
    `INSERT INTO AgreementDocument
     (OrganizationID,AgreementID,LeaseID,EntityType,EntityID,TemplateName,TemplateContent,DocumentNumber,PdfData,CreatedBy)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [organizationId,templateRows[0].AgreementID,lease.LeaseID,entityType,String(entityId),templateRows[0].TemplateName,templateRows[0].TemplateContent,documentNumber,pdfData,req.user.email]
  );
  await appendActivity(conn,{organizationId,entityType:entityType==='tenant'?'tenants':'buildings',entityId,action:'agreement_generated',changes:{documentId:result.insertId,documentNumber,templateId:templateRows[0].AgreementID,leaseId:lease.LeaseID},user:req.user});
  await conn.commit();
  res.status(201).json({data:{DocumentID:result.insertId,DocumentNumber:documentNumber,TemplateName:templateRows[0].TemplateName,LeaseID:lease.LeaseID}});
} catch (e) { await conn.rollback().catch(()=>{}); next(e); } finally { conn.release(); } });

router.get('/agreement-documents/:entityType/:entityId', async (req,res,next)=>{try{
  const {entityType}=req.params;
  if(!['tenant','building'].includes(entityType)) throw bad('Entity type must be tenant or building');
  if(entityType==='tenant') await loadTenant(req,req.params.entityId);
  else await loadBuilding(req,req.params.entityId);
  const ownScope=scope(req);
  const [rows]=await pool.query(
    `SELECT DocumentID,OrganizationID,AgreementID,LeaseID,EntityType,EntityID,TemplateName,DocumentNumber,CreatedBy,CreatedAt
     FROM AgreementDocument WHERE EntityType=? AND EntityID=?${ownScope.sql} ORDER BY DocumentID DESC`,
    [entityType,String(req.params.entityId),...ownScope.params]
  );
  const permissions=await permissionsForUser(req.user);
  if(!hasPermission(permissions,'agreements.view')) throw bad('You do not have permission to view agreements',403);
  res.json({data:rows});
}catch(e){next(e)}});

router.get('/agreement-documents/:documentId/pdf',async(req,res,next)=>{try{
  const ownScope=scope(req);
  const [rows]=await pool.query(
    `SELECT DocumentNumber,EntityType,PdfData FROM AgreementDocument WHERE DocumentID=?${ownScope.sql} LIMIT 1`,
    [req.params.documentId,...ownScope.params]
  );
  if(!rows.length) throw bad('Agreement document not found',404);
  const permissions=await permissionsForUser(req.user);
  if(!hasPermission(permissions,'agreements.download')) throw bad('You do not have permission to download agreements',403);
  res.type('application/pdf').attachment(`${rows[0].DocumentNumber}.pdf`).send(rows[0].PdfData);
}catch(e){next(e)}});

router.get('/invoices', async (req, res, next) => { try {
  const permissions = await permissionsForUser(req.user);
  if (!isPlatformAdmin(req.user) && !hasPermission(permissions,'finance.view') && !hasPermission(permissions,'building_leases.invoice') && !hasPermission(permissions,'tenant_leases.invoice')) {
    return res.status(403).json({error:'You do not have permission to view invoices'});
  }
  const ownScope = scope(req);
  const filters = [], params = [];
  if (ownScope.sql) { filters.push('i.OrganizationID = ?'); params.push(...ownScope.params); }
  if (req.query.entityType) { filters.push('i.EntityType = ?'); params.push(String(req.query.entityType)); }
  if (req.query.entityId) { filters.push('i.EntityID = ?'); params.push(String(req.query.entityId)); }
  const where = filters.length ? ` WHERE ${filters.join(' AND ')}` : '';
  const [rows] = await pool.query(
    `SELECT i.InvoiceID,i.OrganizationID,i.DocumentNumber,i.DocumentType,i.EntityType,i.EntityID,i.RecipientName,i.RecipientEmail,i.Currency,i.Subtotal,i.Status,i.VoidedReason,i.VoidedAt,i.VoidedBy,i.EmailStatus,i.EmailSentAt,i.EmailRecipient,i.CreatedBy,i.CreatedAt
     FROM InvoiceDocument i${where} ORDER BY i.InvoiceID DESC`,
    params
  );
  res.json({data:rows});
} catch (e) { next(e); } });

router.get('/invoices/:invoiceId', async (req, res, next) => { try {
  const ownScope = scope(req);
  const [rows] = await pool.query(`SELECT * FROM InvoiceDocument WHERE InvoiceID=?${ownScope.sql} LIMIT 1`,[req.params.invoiceId,...ownScope.params]);
  if (!rows.length) throw bad('Invoice not found',404);
  const permissions = await permissionsForUser(req.user);
  const area = rows[0].EntityType === 'tenant' ? 'tenant_leases' : rows[0].EntityType === 'building' ? 'building_leases' : 'expenses';
  if (!isPlatformAdmin(req.user) && !hasPermission(permissions,`${area}.invoice`) && !hasPermission(permissions,'finance.view')) throw bad('You do not have permission to view this invoice',403);
  const [lines] = await pool.query('SELECT * FROM InvoiceLine WHERE InvoiceID=? ORDER BY InvoiceLineID',[rows[0].InvoiceID]);
  const {PdfData,...invoice} = rows[0];
  res.json({data:{...invoice,Lines:lines}});
} catch (e) { next(e); } });

router.get('/invoices/:invoiceId/pdf', async (req, res, next) => { try {
  const ownScope = scope(req);
  const [rows] = await pool.query(`SELECT DocumentNumber,DocumentType,EntityType,PdfData FROM InvoiceDocument WHERE InvoiceID=?${ownScope.sql} LIMIT 1`,[req.params.invoiceId,...ownScope.params]);
  if (!rows.length) throw bad('Invoice not found',404);
  const permissions = await permissionsForUser(req.user);
  const area = rows[0].EntityType === 'tenant' ? 'tenant_leases' : rows[0].EntityType === 'building' ? 'building_leases' : 'expenses';
  if (!isPlatformAdmin(req.user) && !hasPermission(permissions,`${area}.invoice`) && !hasPermission(permissions,'finance.view')) throw bad('You do not have permission to download this document',403);
  if (!rows[0].PdfData) throw bad('PDF has not been generated for this document',404);
  res.type('application/pdf').attachment(`${rows[0].DocumentNumber}.pdf`).send(rows[0].PdfData);
} catch (e) { next(e); } });

router.post('/invoices/:invoiceId/email', requireWriteAccess, async (req, res, next) => { try {
  const ownScope = scope(req);
  const [rows] = await pool.query(`SELECT * FROM InvoiceDocument WHERE InvoiceID=?${ownScope.sql} LIMIT 1`,[req.params.invoiceId,...ownScope.params]);
  if (!rows.length) throw bad('Invoice not found',404);
  const invoice = rows[0];
  const area = invoice.EntityType === 'tenant' ? 'tenant_leases' : invoice.EntityType === 'building' ? 'building_leases' : 'expenses';
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions,`${area}.invoice`) && !hasPermission(permissions,'finance.post')) throw bad('You do not have permission to email this document',403);
  if (invoice.Status === 'Voided') throw bad('Voided documents cannot be emailed',409);
  const to = String(req.body?.To ?? invoice.RecipientEmail ?? '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw bad('A valid recipient email is required');
  const subject = String(req.body?.Subject ?? `${invoice.DocumentType} ${invoice.DocumentNumber}`).trim().slice(0,200);
  const message = String(req.body?.Message ?? `Please find attached ${invoice.DocumentType.toLowerCase()} ${invoice.DocumentNumber}.`).trim().slice(0,5000);
  if (!invoice.PdfData) throw bad('PDF has not been generated for this document',409);
  try {
    const {transport,from} = createMailer();
    await transport.sendMail({from,to,subject,text:message,attachments:[{filename:`${invoice.DocumentNumber}.pdf`,content:invoice.PdfData,contentType:'application/pdf'}]});
  } catch (error) {
    await pool.query("UPDATE InvoiceDocument SET EmailStatus='Failed',EmailError=? WHERE InvoiceID=?",[String(error.message).slice(0,500),invoice.InvoiceID]);
    throw error;
  }
  await pool.query("UPDATE InvoiceDocument SET EmailStatus='Sent',EmailError=NULL,EmailSentAt=CURRENT_TIMESTAMP,EmailRecipient=? WHERE InvoiceID=?",[to,invoice.InvoiceID]);
  await appendActivity(pool,{organizationId:invoice.OrganizationID,entityType:'invoices',entityId:invoice.InvoiceID,action:'emailed',changes:{to,subject},user:req.user});
  res.json({data:{InvoiceID:invoice.InvoiceID,EmailStatus:'Sent',EmailRecipient:to}});
} catch (e) { next(e); } });

router.post('/invoices/:invoiceId/void', requireWriteAccess, async (req, res, next) => { const conn = await pool.getConnection(); try {
  await conn.beginTransaction();
  const reason = String(req.body?.Reason ?? '').trim();
  if (!reason) throw bad('A void reason is required');
  const ownScope = scope(req);
  const [rows] = await conn.query(`SELECT * FROM InvoiceDocument WHERE InvoiceID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`, [req.params.invoiceId,...ownScope.params]);
  if (!rows.length) throw bad('Invoice not found',404);
  if (rows[0].Status === 'Voided') throw bad('Invoice is already voided',409);
  const permissions = await permissionsForUser(req.user);
  if (!hasPermission(permissions,'finance.post') && !isPlatformAdmin(req.user)) throw bad('You do not have permission to void invoices',403);
  await conn.query(
    `UPDATE InvoiceDocument SET Status='Voided',VoidedReason=?,VoidedAt=CURRENT_TIMESTAMP,VoidedBy=? WHERE InvoiceID=?`,
    [reason.slice(0,500),req.user.email,rows[0].InvoiceID]
  );
  await appendActivity(conn,{organizationId:rows[0].OrganizationID,entityType:'invoices',entityId:rows[0].InvoiceID,action:'voided',changes:{before:rows[0],reason},user:req.user});
  await conn.commit();
  const [updated] = await conn.query('SELECT InvoiceID,DocumentNumber,Status,VoidedReason,VoidedAt,VoidedBy FROM InvoiceDocument WHERE InvoiceID=?',[rows[0].InvoiceID]);
  res.json({data:updated[0]});
} catch (e) { await conn.rollback().catch(()=>{}); next(e); } finally { conn.release(); } });

router.get('/reminders', requireAccess('notifications', 'view'), async (req, res, next) => { try {
  const ownScope = scope(req);
  const [rows] = await pool.query(
    `SELECT * FROM Reminder${ownScope.sql ? ' WHERE OrganizationID = ?' : ''} ORDER BY ReminderID DESC LIMIT 100`,
    ownScope.params
  );
  res.json({data:rows});
} catch (e) { next(e); } });

router.post('/reminders/generate', requireWriteAccess, requireAccess('notifications', 'manage'), async (req, res, next) => { const conn = await pool.getConnection(); try {
  const ownScope = scope(req);
  const candidates = [];
  const [tenantIds] = await conn.query(
    `SELECT OrganizationID,'tenant_id_expiry' ReminderType,'tenant' EntityType,TenantID EntityID,Name Title,
       CONCAT('Tenant ID expires on ',DATE_FORMAT(ExpiryDate,'%Y-%m-%d')) Message,ExpiryDate DueAt
     FROM Tenant WHERE Status NOT IN ('Inactive','InActive','Vacated','Terminated','Closed')
       AND DATE(ExpiryDate) <= DATE_ADD(CURDATE(),INTERVAL 30 DAY)${ownScope.sql ? ' AND OrganizationID = ?' : ''}`,
    ownScope.params
  );
  candidates.push(...tenantIds.map(row=>({...row,Title:`Tenant ID expiry: ${row.Title}`})));
  const [leases] = await conn.query(
    `SELECT OrganizationID,
       CASE WHEN EntityType='building' THEN 'owner_lease_renewal' ELSE 'lease_expiry' END ReminderType,
       CONCAT(EntityType,'-lease') EntityType,LeaseID EntityID,
       CASE WHEN EntityType='building' THEN 'Owner lease renewal' ELSE 'Tenant lease expiry' END Title,
       CONCAT('Lease version ',Version,' ends on ',DATE_FORMAT(EndDate,'%Y-%m-%d')) Message,EndDate DueAt
     FROM PropertyLease WHERE Status IN ('Active','Closing')
       AND EndDate <= DATE_ADD(CURDATE(),INTERVAL 30 DAY)${ownScope.sql ? ' AND OrganizationID = ?' : ''}`,
    ownScope.params
  );
  candidates.push(...leases);
  const [noticeRows] = await conn.query(
    `SELECT OrganizationID,EntityType,LeaseID,Version,NoticeDate FROM PropertyLease
     WHERE Status='Active' AND NoticeDate IS NOT NULL AND NoticeDate <= DATE_ADD(CURDATE(),INTERVAL 30 DAY)
       AND NoticeDate >= DATE_SUB(CURDATE(),INTERVAL 30 DAY)${ownScope.sql ? ' AND OrganizationID = ?' : ''}`,
    ownScope.params
  );
  candidates.push(...noticeRows.map(row=>({OrganizationID:row.OrganizationID,ReminderType:'lease_notice',EntityType:`${row.EntityType}-lease`,EntityID:row.LeaseID,Title:'Lease notice date',Message:`Lease version ${row.Version} notice date is ${String(row.NoticeDate).slice(0,10)}`,DueAt:row.NoticeDate})));
  const [renewals] = await conn.query(
    `SELECT OrganizationID,EntityType,LeaseID,Version,RenewalDate FROM PropertyLease
     WHERE Status='Active' AND RenewalDate IS NOT NULL AND RenewalDate <= DATE_ADD(CURDATE(),INTERVAL 30 DAY)
       AND RenewalDate >= DATE_SUB(CURDATE(),INTERVAL 30 DAY)${ownScope.sql ? ' AND OrganizationID = ?' : ''}`,
    ownScope.params
  );
  candidates.push(...renewals.map(row=>({OrganizationID:row.OrganizationID,ReminderType:'lease_renewal',EntityType:`${row.EntityType}-lease`,EntityID:row.LeaseID,Title:'Lease renewal due',Message:`Lease version ${row.Version} renewal date is ${String(row.RenewalDate).slice(0,10)}`,DueAt:row.RenewalDate})));
  const [dueRents] = await conn.query(
    `SELECT s.OrganizationID,s.ScheduleID,l.EntityType,s.DueDate,s.Balance FROM LeaseSchedule s
     JOIN PropertyLease l ON l.LeaseID=s.LeaseID
     WHERE s.Balance > 0 AND s.Status NOT IN ('Waived','Cancelled') AND s.DueDate <= CURDATE()
       ${ownScope.sql ? ' AND s.OrganizationID = ?' : ''}`,
    ownScope.params
  );
  candidates.push(...dueRents.map(row=>({OrganizationID:row.OrganizationID,ReminderType:'rent_due',EntityType:`${row.EntityType}-schedule`,EntityID:row.ScheduleID,Title:'Rent payment due',Message:`Outstanding balance ${row.Balance} is due`,DueAt:row.DueDate})));
  const [closing] = await conn.query(
    `SELECT OrganizationID,EntityType,LeaseID,Version,ClosureDate FROM PropertyLease
     WHERE Status='Closing'${ownScope.sql ? ' AND OrganizationID = ?' : ''}`,
    ownScope.params
  );
  candidates.push(...closing.map(row=>({OrganizationID:row.OrganizationID,ReminderType:'incomplete_closeout',EntityType:`${row.EntityType}-lease`,EntityID:row.LeaseID,Title:'Incomplete lease close-out',Message:`Lease version ${row.Version} close-out requires completion`,DueAt:row.ClosureDate})));
  const [subscriptions] = await conn.query(
    `SELECT OrganizationID,Name,SubscRenewDate,EndDateSubsc FROM Organization
     WHERE Status=1 AND COALESCE(SubscRenewDate,EndDateSubsc) IS NOT NULL
       AND COALESCE(SubscRenewDate,EndDateSubsc) <= DATE_ADD(CURDATE(),INTERVAL 30 DAY)
       AND COALESCE(SubscRenewDate,EndDateSubsc) >= DATE_SUB(CURDATE(),INTERVAL 30 DAY)
       ${isPlatformAdmin(req.user) ? '' : ' AND OrganizationID = ?'}`,
    isPlatformAdmin(req.user) ? [] : [req.user.organizationId]
  );
  candidates.push(...subscriptions.map(row=>({OrganizationID:row.OrganizationID,ReminderType:'subscription_expiry',EntityType:'organization',EntityID:row.OrganizationID,Title:'Organization subscription renewal',Message:`${row.Name} subscription renewal is due on ${String(row.SubscRenewDate||row.EndDateSubsc).slice(0,10)}`,DueAt:row.SubscRenewDate||row.EndDateSubsc})));
  await conn.beginTransaction();
  for (const reminder of candidates) {
    await conn.query(
      `INSERT IGNORE INTO Reminder (OrganizationID,ReminderType,EntityType,EntityID,Title,Message,DueAt)
       VALUES (?,?,?,?,?,?,?)`,
      [reminder.OrganizationID,reminder.ReminderType,reminder.EntityType,String(reminder.EntityID),reminder.Title,reminder.Message,reminder.DueAt]
    );
  }
  await conn.commit();
  res.json({data:{generated:candidates.length}});
} catch (e) { await conn.rollback().catch(()=>{}); next(e); } finally { conn.release(); } });

router.post('/reminders/:reminderId/action', requireWriteAccess, requireAccess('notifications', 'manage'), async (req, res, next) => { const conn = await pool.getConnection(); try {
  await conn.beginTransaction();
  const action = String(req.body?.Action ?? '');
  if (!['read','dismiss','snooze'].includes(action)) throw bad('Reminder action is invalid');
  const ownScope = scope(req);
  const [rows] = await conn.query(`SELECT * FROM Reminder WHERE ReminderID=?${ownScope.sql} LIMIT 1 FOR UPDATE`,[req.params.reminderId,...ownScope.params]);
  if (!rows.length) throw bad('Reminder not found',404);
  let status='Unread', snoozedUntil=null, dismissReason=null, dismissedBy=null;
  if(action==='read') status='Read';
  if(action==='dismiss'){const reason=String(req.body?.Reason??'').trim();if(!reason)throw bad('A dismissal reason is required');status='Dismissed';dismissReason=reason.slice(0,500);dismissedBy=req.user.email}
  if(action==='snooze'){if(!req.body?.SnoozedUntil)throw bad('Snooze date is required');snoozedUntil=dateValue(req.body.SnoozedUntil,'Snooze date');status='Snoozed'}
  await conn.query('UPDATE Reminder SET Status=?,SnoozedUntil=?,DismissReason=?,DismissedBy=? WHERE ReminderID=?',[status,snoozedUntil,dismissReason,dismissedBy,rows[0].ReminderID]);
  await appendActivity(conn,{organizationId:rows[0].OrganizationID,entityType:'reminders',entityId:rows[0].ReminderID,action:`reminder_${action}`,changes:{before:rows[0],status,snoozedUntil,dismissReason},user:req.user});
  await conn.commit();
  res.json({data:{...rows[0],Status:status,SnoozedUntil:snoozedUntil,DismissReason:dismissReason,DismissedBy:dismissedBy}});
} catch (e) { await conn.rollback().catch(()=>{}); next(e); } finally { conn.release(); } });

router.post('/reminders/:reminderId/email', requireWriteAccess, requireAccess('notifications', 'manage'), async (req, res, next) => { try {
  const ownScope = scope(req);
  const [rows] = await pool.query(`SELECT * FROM Reminder WHERE ReminderID=?${ownScope.sql} LIMIT 1`, [req.params.reminderId, ...ownScope.params]);
  if (!rows.length) throw bad('Reminder not found', 404);
  const to = String(req.body?.To ?? '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw bad('A valid recipient email is required');
  const reminder = rows[0];
  const {transport, from} = createMailer();
  await transport.sendMail({from, to, subject: reminder.Title.slice(0, 200), text: `${reminder.Message}${reminder.DueAt ? `\nDue: ${String(reminder.DueAt).slice(0, 10)}` : ''}`});
  await appendActivity(pool, {organizationId: reminder.OrganizationID, entityType: 'reminders', entityId: reminder.ReminderID, action: 'reminder_emailed', changes: {to}, user: req.user});
  res.json({data: {ReminderID: reminder.ReminderID, EmailStatus: 'Sent', Recipient: to}});
} catch (e) { next(e); } });

router.get('/expenses', requireAccess('expenses', 'view'), async (req, res, next) => { try {
  const ownScope = scope(req);
  const filters = [], params = [];
  if (req.query.buildingId) { filters.push('BuildingID = ?'); params.push(req.query.buildingId); }
  if (req.query.unitId) { filters.push('UnitID = ?'); params.push(req.query.unitId); }
  if (ownScope.sql) { filters.push('OrganizationID = ?'); params.push(...ownScope.params); }
  const where = filters.length ? ` WHERE ${filters.join(' AND ')}` : '';
  const [rows] = await pool.query(`SELECT * FROM PropertyExpense${where} ORDER BY ExpenseDate DESC,ExpenseID DESC`, params);
  res.json({data: rows});
} catch (e) { next(e); } });

router.post('/expenses', requireWriteAccess, requireAccess('expenses', 'create'), async (req, res, next) => { try {
  const body = req.body || {};
  const building = await loadBuilding(req, body.BuildingID);
  const date = dateValue(body.ExpenseDate, 'Expense date');
  const amount = amountValue(body.Amount, 'Expense amount', {allowZero: false});
  const currency = String(body.Currency ?? '').trim().toUpperCase();
  if (!/^[A-Z]{3,10}$/.test(currency)) throw bad('A valid currency code is required');
  if (!String(body.ExpenseType ?? '').trim() || !String(body.Description ?? '').trim()) throw bad('Expense type and description are required');
  if (body.FloorID) {
    const [floors] = await pool.query('SELECT FloorID FROM Floor WHERE FloorID = ? AND Building_BuildingID = ? AND OrganizationID = ? LIMIT 1', [body.FloorID, building.BuildingID, building.OrganizationID]);
    if (!floors.length) throw bad('Floor does not belong to this building');
  }
  if (body.UnitID) {
    const [units] = await pool.query(
      `SELECT u.UnitID FROM Unit u JOIN Floor f ON f.FloorID = u.Floor_FloorID
       WHERE u.UnitID = ? AND f.Building_BuildingID = ? AND f.OrganizationID = ? LIMIT 1`,
      [body.UnitID, building.BuildingID, building.OrganizationID]
    );
    if (!units.length) throw bad('Unit does not belong to this building', 400);
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO PropertyExpense
       (OrganizationID,BuildingID,FloorID,UnitID,ExpenseType,Description,ExpenseDate,Amount,Balance,Currency,Status,PaymentMethod,BankAccount,DebitCreditItem,Reference,Comments,CreatedBy,UpdatedBy)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [building.OrganizationID, building.BuildingID, body.FloorID || null, body.UnitID || null,
        String(body.ExpenseType).slice(0, 80), String(body.Description).slice(0, 500), date, amount, amount, currency,
        'Pending', body.PaymentMethod || null, body.BankAccount || null, body.DebitCreditItem || null,
        body.Reference || null, body.Comments || null, req.user.email, req.user.email]
    );
    const [rows] = await conn.query('SELECT * FROM PropertyExpense WHERE ExpenseID = ?', [result.insertId]);
    await appendActivity(conn, {organizationId: building.OrganizationID, entityType: 'expenses', entityId: result.insertId, action: 'create', changes: {after: rows[0]}, user: req.user});
    await conn.commit();
    res.status(201).json({data: rows[0]});
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
} catch (e) { next(e); } });

router.put('/expenses/:expenseId', requireWriteAccess, requireAccess('expenses', 'edit'), async (req, res, next) => { const conn = await pool.getConnection(); try {
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM PropertyExpense WHERE ExpenseID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.expenseId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Expense not found', 404);
  const expense = rows[0];
  if (Number(expense.PaidAmount) > 0) throw bad('A posted expense cannot be edited silently; create an adjustment instead', 409);
  const expenseDate = req.body?.ExpenseDate ? dateValue(req.body.ExpenseDate, 'Expense date') : String(expense.ExpenseDate).slice(0, 10);
  const amount = req.body?.Amount === undefined ? Number(expense.Amount) : amountValue(req.body.Amount, 'Expense amount', {allowZero: false});
  const currency = String(req.body?.Currency ?? expense.Currency).trim().toUpperCase();
  if (!/^[A-Z]{3,10}$/.test(currency)) throw bad('A valid currency code is required');
  const type = String(req.body?.ExpenseType ?? expense.ExpenseType).trim();
  const description = String(req.body?.Description ?? expense.Description).trim();
  if (!type || !description) throw bad('Expense type and description are required');
  await conn.query(
    `UPDATE PropertyExpense SET ExpenseType = ?, Description = ?, ExpenseDate = ?, Amount = ?, Balance = ?,
     Currency = ?, Reference = ?, Comments = ?, UpdatedBy = ? WHERE ExpenseID = ?`,
    [type.slice(0, 80), description.slice(0, 500), expenseDate, amount, amount, currency,
      req.body?.Reference ?? expense.Reference, req.body?.Comments ?? expense.Comments, req.user.email, expense.ExpenseID]
  );
  const [updated] = await conn.query('SELECT * FROM PropertyExpense WHERE ExpenseID = ?', [expense.ExpenseID]);
  await appendActivity(conn, {organizationId: expense.OrganizationID, entityType: 'expenses', entityId: expense.ExpenseID, action: 'update', changes: {before: expense, after: updated[0]}, user: req.user});
  await conn.commit();
  res.json({data: updated[0]});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/expenses/:expenseId/adjustments', requireWriteAccess, requireAccess('expenses', 'edit'), async (req, res, next) => { const conn = await pool.getConnection(); try {
  const reason = String(req.body?.Reason ?? '').trim();
  if (!reason) throw bad('An adjustment reason is required');
  const delta = Number(req.body?.Amount);
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta * 100 - Math.round(delta * 100)) > 1e-8) {
    throw bad('Adjustment amount must be a non-zero amount with no more than two decimal places');
  }
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM PropertyExpense WHERE ExpenseID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.expenseId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Expense not found', 404);
  const expense = rows[0];
  const amount = Number((Number(expense.Amount) + delta).toFixed(2));
  const balance = Number((Number(expense.Balance) + delta).toFixed(2));
  if (amount < Number(expense.PaidAmount) || balance < 0) {
    throw bad('Credit adjustment cannot reduce an expense below its paid amount');
  }
  await conn.query(
    `UPDATE PropertyExpense SET Amount = ?, Balance = ?, Status = ?, UpdatedBy = ? WHERE ExpenseID = ?`,
    [amount, balance, balance === 0 ? 'Paid' : Number(expense.PaidAmount) > 0 ? 'Partially Paid' : 'Pending', req.user.email, expense.ExpenseID]
  );
  const [updated] = await conn.query('SELECT * FROM PropertyExpense WHERE ExpenseID = ?', [expense.ExpenseID]);
  await appendActivity(conn, {organizationId: expense.OrganizationID, entityType: 'expenses', entityId: expense.ExpenseID, action: 'adjustment_created', changes: {before: expense, after: updated[0], delta, reason}, user: req.user});
  await conn.commit();
  res.status(201).json({data: updated[0]});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.delete('/expenses/:expenseId', requireWriteAccess, requireAccess('expenses', 'delete'), async (req, res, next) => { const conn = await pool.getConnection(); try {
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM PropertyExpense WHERE ExpenseID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.expenseId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Expense not found', 404);
  const expense = rows[0];
  if (Number(expense.PaidAmount) > 0) throw bad('Posted expenses cannot be deleted', 409);
  await appendActivity(conn, {organizationId: expense.OrganizationID, entityType: 'expenses', entityId: expense.ExpenseID, action: 'delete', changes: {before: expense}, user: req.user});
  await conn.query('DELETE FROM PropertyExpense WHERE ExpenseID = ?', [expense.ExpenseID]);
  await conn.commit();
  res.json({success: true});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

router.post('/expenses/:expenseId/payments', requireWriteAccess, requireAccess('expenses', 'payment'), async (req, res, next) => { const conn = await pool.getConnection(); try {
  const amount = amountValue(req.body?.Amount, 'Payment amount', {allowZero: false});
  const date = dateValue(req.body?.PaymentDate, 'Payment date');
  const method = String(req.body?.PaymentMethod ?? '').trim();
  if (!method) throw bad('Payment method is required');
  await conn.beginTransaction();
  const ownScope = scope(req);
  const [rows] = await conn.query(
    `SELECT * FROM PropertyExpense WHERE ExpenseID = ?${ownScope.sql} LIMIT 1 FOR UPDATE`,
    [req.params.expenseId, ...ownScope.params]
  );
  if (!rows.length) throw bad('Expense not found', 404);
  const expense = rows[0], balance = Number(expense.Balance);
  if (amount > balance) throw bad('Payment cannot exceed the outstanding balance');
  const nextBalance = Number((balance - amount).toFixed(2));
  const nextPaid = Number((Number(expense.PaidAmount) + amount).toFixed(2));
  const status = nextBalance === 0 ? 'Paid' : 'Partially Paid';
  await conn.query(
    `INSERT INTO ExpensePayment (OrganizationID,ExpenseID,Amount,PaymentDate,PaymentMethod,BankAccount,DebitCreditItem,Reference,Comments,CreatedBy)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [expense.OrganizationID, expense.ExpenseID, amount, date, method, req.body?.BankAccount || null,
      req.body?.DebitCreditItem || null, req.body?.Reference || null, req.body?.Comments || null, req.user.email]
  );
  await conn.query(
    `UPDATE PropertyExpense SET PaidAmount = ?, Balance = ?, Status = ?, PaymentMethod = ?, PaymentDate = ?, UpdatedBy = ? WHERE ExpenseID = ?`,
    [nextPaid, nextBalance, status, method, date, req.user.email, expense.ExpenseID]
  );
  await appendActivity(conn, {organizationId: expense.OrganizationID, entityType: 'expenses', entityId: expense.ExpenseID, action: 'payment_recorded', changes: {amount, date, method, balanceBefore: balance, balanceAfter: nextBalance}, user: req.user});
  await conn.commit();
  res.status(201).json({data: {ExpenseID: expense.ExpenseID, PaidAmount: nextPaid, Balance: nextBalance, Status: status}});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

export default router;
