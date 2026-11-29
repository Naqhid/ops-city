import {Router} from 'express';
import {pool} from '../db.js';
import {isPlatformAdmin, requireOrganization, requireWriteAccess} from '../middleware/auth.js';
import {appendActivity, hasPermission, permissionsForUser} from '../permissions.js';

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
  }
  await appendActivity(conn, {organizationId: lease.OrganizationID, entityType: `${lease.EntityType}-leases`, entityId: lease.LeaseID, action: 'close_out_completed', changes: {status: 'Closed'}, user: req.user});
  await conn.commit();
  res.json({data: {LeaseID: lease.LeaseID, Status: 'Closed'}});
} catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); } });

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
