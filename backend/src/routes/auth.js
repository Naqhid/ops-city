import {Router} from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {query} from '../db.js';
import {requireAuth} from '../middleware/auth.js';
import {permissionsForUser} from '../permissions.js';

const router = Router();

const publicUser = async user => {
  let organizationName = null;
  if (user.organization_id) {
    const organization = await query('SELECT Name FROM Organization WHERE OrganizationID = ? LIMIT 1', [user.organization_id]);
    organizationName = organization[0]?.Name ?? null;
  }
  const permissions = await permissionsForUser({role: user.role});
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.display_name,
    role: user.role,
    organizationId: user.organization_id ?? null,
    organizationName,
    permissions,
  };
};

router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) return res.status(400).json({error: 'Email/username and password are required'});
    const users = await query(
      `SELECT u.id,u.email,u.username,u.password_hash,u.display_name,u.role,u.organization_id,u.is_active
       FROM app_users u JOIN app_roles r ON r.name = u.role AND r.is_active = 1
       WHERE LOWER(u.email) = ? OR LOWER(u.username) = ? LIMIT 1`,
      [email, email]
    );
    const user = users[0];
    if (!user || !user.is_active || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({error: 'Invalid credentials'});
    }
    const token = jwt.sign({sub: user.id}, process.env.JWT_SECRET, {expiresIn: process.env.JWT_EXPIRES_IN || '8h'});
    res.json({
      token,
      tokenType: 'Bearer',
      expiresIn: process.env.JWT_EXPIRES_IN || '8h',
      user: await publicUser(user),
    });
  } catch (e) { next(e); }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const rows = await query(
      'SELECT id,email,username,display_name,role,organization_id FROM app_users WHERE id = ? LIMIT 1',
      [req.user.id]
    );
    if (!rows.length) return res.status(401).json({error: 'User not found or inactive'});
    res.json({user: await publicUser(rows[0])});
  } catch (e) { next(e); }
});

export default router;
