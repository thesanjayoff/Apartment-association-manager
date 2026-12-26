import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { APP_CONFIG } from '../shared/config.js';
import { PERMISSION_MATRIX, ALL_ROLES, type Role } from '../shared/modules/circles.js';
import { generateId, generateNumericOtp, generateToken, hashPassword, sha256, verifyPassword } from './crypto.js';
import { appendAuditLog } from './audit.js';
import { DEMO_PASSWORD, DEMO_USERS } from './seed.js';
import { createAuthMiddleware, createRateLimiter, securityHeaders } from './middleware.js';
import { createFinanceRouter } from './routes/finance.js';
import { createOperationsRouter } from './routes/operations.js';
import { createGovernanceRouter } from './routes/governance.js';

export function createApp(db: DatabaseSync) {
  const app = express();
  const isDemoMode = process.env.AUTO_SEED_DEMO !== 'false';

  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(express.json({ limit: '8mb' }));

  const authLimiter = createRateLimiter(30, 60 * 1000);

  // Health & app metadata
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: APP_CONFIG.name,
      appTa: APP_CONFIG.nameTa,
      version: APP_CONFIG.version,
      demoMode: isDemoMode,
      trackers: 0,
    });
  });

  // Public demo accounts list (only when AUTO_SEED_DEMO is enabled)
  app.get('/api/auth/demo-accounts', (_req, res) => {
    if (!isDemoMode) {
      res.json({ accounts: [], demoMode: false });
      return;
    }
    res.json({
      demoMode: true,
      passwordHint: DEMO_PASSWORD,
      accounts: DEMO_USERS.map((u) => ({
        email: u.email,
        name: u.name,
        role: u.role,
        flat: u.flat,
        occupancy: u.occupancy,
      })),
    });
  });

  const issueSession = (res: express.Response, userId: string, associationId: string) => {
    const token = generateToken(32);
    const tokenHash = sha256(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    db.prepare('INSERT INTO sessions (token_hash, user_id, association_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(
      tokenHash, userId, associationId, expiresAt, new Date().toISOString()
    );
    res.setHeader(
      'Set-Cookie',
      `kk_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}${process.env.NODE_ENV === 'production' && process.env.FORCE_SECURE_COOKIE === 'true' ? '; Secure' : ''}`
    );
    return { token, expiresAt };
  };

  // Password login
  app.post('/api/auth/login', authLimiter, (req, res) => {
    const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!identifier || !password) {
      res.status(400).json({ error: 'Email/phone and password are required.' });
      return;
    }
    const user = db
      .prepare('SELECT * FROM users WHERE (LOWER(email) = ? OR phone = ?) AND active = 1 AND deleted_at IS NULL')
      .get(identifier, identifier) as Record<string, unknown> | undefined;
    if (!user || !verifyPassword(password, String(user.password_hash))) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    const mem = db
      .prepare('SELECT association_id, role, flat_id FROM memberships WHERE user_id = ? AND active = 1 ORDER BY created_at ASC LIMIT 1')
      .get(String(user.id)) as { association_id: string; role: string; flat_id: string | null } | undefined;
    if (!mem) {
      res.status(403).json({ error: 'No active association membership found.' });
      return;
    }
    const session = issueSession(res, String(user.id), mem.association_id);
    appendAuditLog(db, {
      associationId: mem.association_id, action: 'auth.login', actorId: String(user.id), actorRole: mem.role,
      summary: `Signed in: ${user.name}`,
    });
    res.json({
      token: session.token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        preferredLang: user.preferred_lang,
        associationId: mem.association_id,
        role: mem.role,
        flatId: mem.flat_id,
      },
    });
  });

  // OTP Request & Verify
  app.post('/api/auth/otp/request', authLimiter, (req, res) => {
    const contact = String(req.body?.contact || '').trim().toLowerCase();
    if (!contact) {
      res.status(400).json({ error: 'Enter your registered email or mobile number.' });
      return;
    }
    const user = db
      .prepare('SELECT id FROM users WHERE (LOWER(email) = ? OR phone = ?) AND active = 1 AND deleted_at IS NULL')
      .get(contact, contact);
    if (!user) {
      // Do not leak account existence
      res.json({ ok: true, message: 'If registered, a one-time code has been generated.' });
      return;
    }
    const otp = generateNumericOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO otp_codes (id, contact, code_hash, expires_at, used, attempts, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)').run(
      generateId('otp'), contact, sha256(otp), expiresAt, new Date().toISOString()
    );
    console.log(`[OTP] ${contact} -> ${otp} (valid 10m)`);
    res.json({
      ok: true,
      message: 'One-time code generated (check server console in self-hosted mode).',
      demoOtp: isDemoMode ? otp : undefined,
    });
  });

  app.post('/api/auth/otp/verify', authLimiter, (req, res) => {
    const contact = String(req.body?.contact || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const row = db
      .prepare('SELECT * FROM otp_codes WHERE contact = ? AND used = 0 ORDER BY created_at DESC LIMIT 1')
      .get(contact) as Record<string, unknown> | undefined;
    if (!row || Number(row.attempts) >= 5 || String(row.expires_at) < new Date().toISOString()) {
      res.status(401).json({ error: 'OTP expired or invalid.' });
      return;
    }
    if (sha256(code) !== String(row.code_hash)) {
      db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').run(String(row.id));
      res.status(401).json({ error: 'Incorrect OTP.' });
      return;
    }
    db.prepare('UPDATE otp_codes SET used = 1 WHERE id = ?').run(String(row.id));
    const user = db.prepare('SELECT * FROM users WHERE (LOWER(email) = ? OR phone = ?) AND active = 1').get(contact, contact) as Record<string, unknown>;
    const mem = db.prepare('SELECT association_id, role, flat_id FROM memberships WHERE user_id = ? AND active = 1 LIMIT 1').get(String(user.id)) as { association_id: string; role: string; flat_id: string | null };
    const session = issueSession(res, String(user.id), mem.association_id);
    res.json({ token: session.token, user: { id: user.id, name: user.name, role: mem.role, associationId: mem.association_id } });
  });

  // Register via invite code
  app.post('/api/auth/register', authLimiter, (req, res) => {
    const { code, name, email, phone, password } = req.body || {};
    if (!code || !name || !email || !password) {
      res.status(400).json({ error: 'Invite code, name, email, and password are required.' });
      return;
    }
    const invite = db.prepare('SELECT * FROM invite_codes WHERE code = ?').get(String(code).trim().toUpperCase()) as Record<string, unknown> | undefined;
    if (!invite || Number(invite.uses) >= Number(invite.max_uses) || String(invite.expires_at) < new Date().toISOString()) {
      res.status(400).json({ error: 'Invalid or expired invite code.' });
      return;
    }
    const uid = generateId('usr');
    try {
      db.prepare('INSERT INTO users (id, email, phone, name, password_hash, preferred_lang, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        uid, String(email).toLowerCase(), phone || null, String(name), hashPassword(String(password)), 'en', new Date().toISOString()
      );
    } catch {
      res.status(409).json({ error: 'Email already registered.' });
      return;
    }
    db.prepare(
      `INSERT INTO memberships (id, user_id, association_id, flat_id, role, occupancy_type, verified, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`
    ).run(
      generateId('mem'), uid, String(invite.association_id),
      invite.flat_id ? String(invite.flat_id) : null, String(invite.role),
      String(invite.occupancy_type), new Date().toISOString()
    );
    db.prepare('UPDATE invite_codes SET uses = uses + 1 WHERE code = ?').run(String(invite.code));
    const session = issueSession(res, uid, String(invite.association_id));
    res.status(201).json({ token: session.token, pendingVerification: true });
  });

  // Authenticated routes
  const requireAuth = createAuthMiddleware(db);
  app.use('/api', requireAuth);

  app.post('/api/auth/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.auth!.tokenHash);
    res.setHeader('Set-Cookie', 'kk_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const auth = req.auth!;
    const memberships = db
      .prepare(
        `SELECT m.association_id, m.role, m.flat_id, m.occupancy_type, m.verified,
                a.name as association_name, a.name_ta as association_name_ta, f.unit_number
         FROM memberships m
         JOIN associations a ON a.id = m.association_id
         LEFT JOIN flats f ON f.id = m.flat_id
         WHERE m.user_id = ? AND m.active = 1`
      )
      .all(auth.userId);
    const allowedPermissions = Object.entries(PERMISSION_MATRIX)
      .filter(([, roles]) => roles.includes(auth.role))
      .map(([perm]) => perm);

    res.json({
      user: {
        id: auth.userId,
        name: auth.name,
        email: auth.email,
        preferredLang: auth.preferredLang,
        associationId: auth.associationId,
        flatId: auth.flatId,
        role: auth.role,
        occupancyType: auth.occupancyType,
      },
      memberships,
      permissions: allowedPermissions,
      allRoles: ALL_ROLES,
      appConfig: APP_CONFIG,
    });
  });

  app.post('/api/auth/switch-association', (req, res) => {
    const auth = req.auth!;
    const targetId = String(req.body?.associationId || '');
    const mem = db.prepare('SELECT association_id, role FROM memberships WHERE user_id = ? AND association_id = ? AND active = 1').get(
      auth.userId, targetId
    ) as { association_id: string; role: Role } | undefined;
    if (!mem) {
      res.status(403).json({ error: 'Not a member of that association.' });
      return;
    }
    db.prepare('UPDATE sessions SET association_id = ? WHERE token_hash = ?').run(targetId, auth.tokenHash);
    res.json({ ok: true, associationId: targetId, role: mem.role });
  });

  // Mount domain routers
  app.use('/api', createFinanceRouter(db));
  app.use('/api', createOperationsRouter(db));
  app.use('/api', createGovernanceRouter(db));

  // Serve built Vite SPA in production
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { maxAge: '1d' }));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Generic safe error handler
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[server error]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
