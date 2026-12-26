import type { Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { sha256 } from './crypto.js';
import { hasPermission, type Permission, type Role } from '../shared/modules/circles.js';

export interface AuthContext {
  userId: string;
  email: string;
  phone: string | null;
  name: string;
  preferredLang: 'en' | 'ta';
  associationId: string;
  flatId: string | null;
  role: Role;
  occupancyType: string;
  tokenHash: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function createAuthMiddleware(db: DatabaseSync) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization;
    const token =
      cookies['kk_session'] ||
      (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '');

    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const tokenHash = sha256(token);
    const session = db
      .prepare(
        `SELECT s.token_hash, s.user_id, s.association_id, s.expires_at,
                u.email, u.phone, u.name, u.preferred_lang, u.active, u.deleted_at,
                m.flat_id, m.role, m.occupancy_type, m.verified, m.active as mem_active
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         JOIN memberships m ON m.user_id = s.user_id AND m.association_id = s.association_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as Record<string, unknown> | undefined;

    if (!session || !session.active || session.deleted_at || !session.mem_active) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }
    if (String(session.expires_at) < new Date().toISOString()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      res.status(401).json({ error: 'Session expired' });
      return;
    }

    req.auth = {
      userId: String(session.user_id),
      email: String(session.email || ''),
      phone: session.phone ? String(session.phone) : null,
      name: String(session.name),
      preferredLang: session.preferred_lang === 'ta' ? 'ta' : 'en',
      associationId: String(session.association_id),
      flatId: session.flat_id ? String(session.flat_id) : null,
      role: String(session.role) as Role,
      occupancyType: String(session.occupancy_type || 'owner'),
      tokenHash,
    };
    next();
  };
}

export function requirePerm(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!hasPermission(req.auth.role, permission)) {
      res.status(403).json({ error: `Forbidden: requires ${permission}` });
      return;
    }
    next();
  };
}

/**
 * Simple in-memory sliding-window rate limiter (zero external deps).
 */
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'local'}:${req.path}`;
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    arr.push(now);
    hits.set(key, arr);
    next();
  };
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  // Strict CSP: zero third-party scripts, fonts, images, or trackers!
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  );
  next();
}
