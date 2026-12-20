import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.createdAt, demo: !!u.demo });
const sign = (u) => jwt.sign({ sub: u.id }, config.secret, { expiresIn: '7d' });

export function requireAuth(svc) {
  return wrap(async (req, res, next) => {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
    if (!token) return res.status(401).json({ error: 'Please sign in.' });
    let payload;
    try {
      payload = jwt.verify(token, config.secret);
    } catch {
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }
    const user = await svc.col('users').findOne({ id: payload.sub });
    if (!user) return res.status(401).json({ error: 'Account not found.' });
    req.user = user;
    next();
  });
}

export function authRoutes(svc) {
  const r = Router();
  const users = svc.col('users');

  r.post('/register', wrap(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim() || email.split('@')[0];
    const password = String(req.body?.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (await users.findOne({ email })) return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    const user = { id: crypto.randomUUID(), email, name, passwordHash: await bcrypt.hash(password, 10), createdAt: new Date().toISOString() };
    await users.insertOne(user);
    await svc.logActivity(user.id, 'account', 'Account created');
    res.status(201).json({ token: sign(user), user: publicUser(user) });
  }));

  r.post('/login', wrap(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const user = await users.findOne({ email });
    if (!user || !(await bcrypt.compare(String(req.body?.password || ''), user.passwordHash))) return res.status(401).json({ error: 'Incorrect email or password.' });
    res.json({ token: sign(user), user: publicUser(user) });
  }));

  // One-click demo workspace (local showcase convenience)
  r.post('/demo', wrap(async (req, res) => {
    let user = await users.findOne({ email: 'demo@code0.local' });
    if (!user) {
      user = { id: crypto.randomUUID(), email: 'demo@code0.local', name: 'Demo User', demo: true, passwordHash: await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10), createdAt: new Date().toISOString() };
      await users.insertOne(user);
      await svc.logActivity(user.id, 'account', 'Demo workspace created');
    }
    res.json({ token: sign(user), user: publicUser(user) });
  }));

  r.get('/me', requireAuth(svc), (req, res) => res.json({ user: publicUser(req.user) }));

  r.patch('/me', requireAuth(svc), wrap(async (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name cannot be empty.' });
    await users.updateOne({ id: req.user.id }, { name });
    res.json({ user: publicUser({ ...req.user, name }) });
  }));

  r.post('/password', requireAuth(svc), wrap(async (req, res) => {
    const { current, next } = req.body || {};
    if (!req.user.demo && !(await bcrypt.compare(String(current || ''), req.user.passwordHash))) return res.status(400).json({ error: 'Current password is incorrect.' });
    if (String(next || '').length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    await users.updateOne({ id: req.user.id }, { passwordHash: await bcrypt.hash(String(next), 10) });
    res.json({ ok: true });
  }));

  return r;
}
