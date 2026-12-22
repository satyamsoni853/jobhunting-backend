import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { encrypt, decrypt } from './smtp.js';
import { dbEnabled, getKv, setKv, delKv } from './db.js';
import { setUserFlow, redirectUri } from './googleAuth.js';
import { store } from './store.js';
import { isBlocked, isBlockedAuthor } from './blocklist.js';
import { JOB_CATEGORIES, addCustomRole } from './searchKeywords.js';
import { verifyEmail } from './emailCheck.js';

// "Send from my Gmail": any visitor connects their own Gmail (gmail.send), uploads their own resume PDF, writes their own
// subject and body, pastes recipients, and the mails leave from THEIR Gmail. Fully separate from the owner's mailer:
// own token, own queue, own daily limit. The owner's block list, owner contacts and the 7 day rule still apply.
// Everything per user (Gmail refresh token, resume, template) is stored encrypted, like the owner's Gmail token.
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const SCOPE = 'https://www.googleapis.com/auth/gmail.send openid email';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const FILE = path.join(DATA_DIR, 'users.enc');

const DAILY_LIMIT = () => Number(process.env.USER_DAILY_LIMIT) || Infinity; // no daily limit unless env is set
const MAX_QUEUE = 5000;
const MAX_RESUME = 2 * 1024 * 1024;
const WEEK = 7 * 24 * 3600 * 1000;
const clean = (v) => (v || '').replace(/\s+/g, '');
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g; // finds addresses in pasted text
const EMAIL_ONE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const users = new Map(); // id -> user
const claims = new Map(); // one-time code -> { token, exp }
const userStates = new Map(); // oauth state -> { returnTo, exp }
const accessCache = new Map(); // id -> { token, exp }
const seen = new Map(); // id -> last time the user's page talked to the server (memory only)
const hits = new Map(); // ip -> [timestamps], tiny rate limit

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const todayKey = () => new Date().toISOString().slice(0, 10);

// ---------- storage ----------
function persist(u) {
  if (dbEnabled()) {
    setKv(`um:${u.id}`, encrypt(u));
    setKv('um_ids', JSON.stringify([...users.keys()]));
    return;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE, encrypt([...users.values()]));
  } catch (e) {
    console.error('Could not persist users:', e.message);
  }
}

export async function initUsers() {
  try {
    if (dbEnabled()) {
      const ids = JSON.parse((await getKv('um_ids')) || '[]');
      for (const id of ids) {
        const blob = await getKv(`um:${id}`);
        // one unreadable record (for example AUTO_API_KEY changed) must not hide the other users
        try {
          if (blob) users.set(id, decrypt(blob));
        } catch {
          console.error(`Could not read saved user ${id}`);
        }
      }
    } else if (fs.existsSync(FILE)) {
      for (const u of decrypt(fs.readFileSync(FILE, 'utf8'))) users.set(u.id, u);
    }
  } catch {
    users.clear(); // AUTO_API_KEY changed: users connect again
  }
}

function drop(u) {
  users.delete(u.id);
  accessCache.delete(u.id);
  if (dbEnabled()) {
    delKv(`um:${u.id}`);
    setKv('um_ids', JSON.stringify([...users.keys()]));
  } else {
    try { fs.writeFileSync(FILE, encrypt([...users.values()])); } catch { /* ignore */ }
  }
}

// ---------- helpers ----------
const limited = (req, max, perMs) => {
  const ip = req.ip || 'x';
  const now = Date.now();
  const list = (hits.get(`${ip}:${max}`) || []).filter((t) => now - t < perMs);
  list.push(now);
  hits.set(`${ip}:${max}`, list);
  return list.length > max;
};

function allowedOrigin(returnTo) {
  const extra = (process.env.FRONTEND_URL || '').split(/[,\s]+/).filter(Boolean);
  const ok = new Set(['https://jobhunting-frontend-two.vercel.app', 'http://localhost:5173', 'http://localhost:4173', ...extra.map((x) => x.replace(/\/$/, ''))]);
  try {
    const o = new URL(returnTo).origin;
    return ok.has(o) ? o : null;
  } catch {
    return null;
  }
}

async function accessToken(u) {
  const c = accessCache.get(u.id);
  if (c && Date.now() < c.exp - 60000) return c.token;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clean(process.env.GOOGLE_CLIENT_ID), client_secret: clean(process.env.GOOGLE_CLIENT_SECRET), refresh_token: u.refresh, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(20000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw Object.assign(new Error(`Gmail login failed (${j.error_description || j.error || res.status}). Connect Gmail again.`), { fatal: j.error === 'invalid_grant' });
  accessCache.set(u.id, { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 });
  return j.access_token;
}

const companyOf = (email) => {
  const d = email.split('@')[1] || '';
  if (/^(gmail|yahoo|outlook|hotmail|icloud|proton|protonmail|aol|live|rediffmail)\./i.test(d)) return 'your team';
  const w = d.split('.')[0] || 'your team';
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const fill = (t, email) => t.replace(/\{\{\s*company\s*\}\}/gi, companyOf(email)).replace(/\{\{\s*email\s*\}\}/gi, email);

const usedToday = (u) => (u.sentDates || []).filter((d) => d.startsWith(todayKey())).length;

// An address mailed by any user (or the owner) in the last 7 days is never mailed again
function recentlyMailed(email) {
  const cut = Date.now() - WEEK;
  for (const u of users.values()) if ((u.history || []).some((h) => h.email === email && h.status === 'sent' && Date.parse(h.at) > cut)) return true;
  return false;
}

async function sendOne(u, job) {
  const mail = {
    from: `"${u.email.split('@')[0]}" <${u.email}>`,
    to: job.email,
    subject: fill(u.subject, job.email),
    text: fill(u.body, job.email),
    attachments: u.resume ? [{ filename: u.resume.name, content: Buffer.from(u.resume.b64, 'base64'), contentType: 'application/pdf' }] : [],
  };
  if (process.env.MAIL_DRY_RUN === 'true') return;
  const raw = await new Promise((resolve, reject) => new MailComposer(mail).compile().build((e, buf) => (e ? reject(e) : resolve(buf))));
  const res = await fetch(SEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(u)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: raw.toString('base64url') }),
    signal: AbortSignal.timeout(30000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gmail: ${j.error?.message || `status ${res.status}`}`);
}

let working = false;
async function tick() {
  if (working) return;
  working = true;
  try {
    const now = Date.now();
    for (const u of users.values()) {
      if (!u.queue?.length || now < (u.nextAt || 0)) continue;
      if (usedToday(u) >= DAILY_LIMIT()) continue;
      const job = u.queue.shift();
      u.nextAt = now + (30 + Math.random() * 30) * 1000; // 30-60 s between mails
      const rec = { email: job.email, at: new Date().toISOString() };
      try {
        await sendOne(u, job);
        u.history.push({ ...rec, status: 'sent' });
        u.sentDates.push(rec.at);
      } catch (e) {
        u.history.push({ ...rec, status: 'failed', error: String(e.message).slice(0, 160) });
        if (e.fatal) u.queue = []; // token revoked: stop, user must connect again
      }
      u.history = u.history.slice(-300);
      u.sentDates = u.sentDates.slice(-300);
      persist(u);
    }
  } finally {
    working = false;
  }
}

// Checks every address and queues the good ones for this user. Used by the paste box and by the LinkedIn extension.
async function enqueueFor(u, list) {
  const found = [...new Set(list.map((e) => String(e).toLowerCase()))].slice(0, 2000);
  const skipped = [];
  let accepted = 0;
  const room = MAX_QUEUE - u.queue.length;
  for (const email of found) {
    let why = '';
    if (!EMAIL_ONE.test(email) || email.length > 120) why = 'not an email';
    else if (email === u.email) why = 'your own address';
    else if (accepted >= room) why = 'queue full';
    else if (u.queue.some((j) => j.email === email)) why = 'already waiting';
    else if (isBlocked(email)) why = 'not allowed';
    else if (store.has(email) || recentlyMailed(email) || (u.history || []).some((h) => h.email === email && h.status === 'sent')) why = 'already mailed recently';
    else {
      const v = await verifyEmail(email);
      if (!v.ok) why = v.reason;
    }
    if (why) skipped.push({ email, reason: why });
    else {
      u.queue.push({ email });
      accepted++;
    }
  }
  persist(u);
  return { accepted, skipped, found: found.length };
}

const roles = (u) => (u.roles || []).filter((k) => JOB_CATEGORIES[k]);

const view = (u) => ({
  email: u.email,
  hasResume: Boolean(u.resume),
  resumeName: u.resume?.name || '',
  subject: u.subject || '',
  body: u.body || '',
  dailyLimit: Number.isFinite(DAILY_LIMIT()) ? DAILY_LIMIT() : null,
  sentToday: usedToday(u),
  sentTotal: (u.history || []).filter((h) => h.status === 'sent').length,
  failedTotal: (u.history || []).filter((h) => h.status === 'failed').length,
  roles: roles(u),
  waiting: u.queue.map((j) => j.email),
  history: u.history.slice(-60).reverse(),
});

// ---------- routes ----------
export function registerUserMailer(app) {
  const userAuth = (req, res, next) => {
    const t = String(req.header('X-User-Token') || '');
    const h = t ? sha(t) : '';
    const u = h && [...users.values()].find((x) => (x.tokens || []).includes(h));
    if (!u) return res.status(401).json({ error: 'Connect your Gmail first.' });
    req.u = u;
    seen.set(u.id, Date.now());
    next();
  };

  // The Google callback (shared with the owner flow) hands the user sign-ins to this
  setUserFlow({
    takeState(state) {
      const s = userStates.get(state);
      userStates.delete(state);
      return s && s.exp > Date.now() ? s : null;
    },
    async finish(code, s, res) {
      const fail = (m) => res.status(400).send(`<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;background:#0a0a0f;color:#f3f4f6;display:grid;place-items:center;min-height:100vh"><div style="text-align:center;max-width:420px"><h2>⚠️ Could not connect</h2><p>${m}</p><p><a style="color:#fb923c" href="${s.returnTo}">Back to the site</a></p></div>`);
      const r = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: String(code), client_id: clean(process.env.GOOGLE_CLIENT_ID), client_secret: clean(process.env.GOOGLE_CLIENT_SECRET), redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(20000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) return fail(`Google did not give a token (${j.error_description || j.error || r.status}).`);
      if (!String(j.scope || '').includes('gmail.send')) return fail('Please tick the permission to send email, then try again.');
      const info = await (await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${j.access_token}` }, signal: AbortSignal.timeout(15000) })).json().catch(() => ({}));
      const email = String(info.email || '').toLowerCase();
      if (!email || info.email_verified === false) return fail('Could not read your Gmail address.');
      let u = [...users.values()].find((x) => x.email === email);
      if (!u) {
        u = { id: crypto.randomBytes(8).toString('hex'), email, refresh: '', resume: null, subject: '', body: '', queue: [], history: [], sentDates: [], tokens: [], nextAt: 0 };
        users.set(u.id, u);
      }
      if (j.refresh_token) u.refresh = j.refresh_token;
      if (!u.refresh) return fail('Google did not return a long-lived login. Remove the app at myaccount.google.com/permissions and connect again.');
      accessCache.delete(u.id);
      const token = crypto.randomBytes(32).toString('hex');
      u.tokens = [...(u.tokens || []), sha(token)].slice(-5);
      persist(u);
      const claim = crypto.randomBytes(16).toString('hex');
      claims.set(claim, { token, exp: Date.now() + 2 * 60 * 1000 });
      res.redirect(`${s.returnTo}#um_claim=${claim}`);
    },
  });

  // Step 1: the site asks for the Google sign-in address
  app.post('/api/user/connect', (req, res) => {
    if (limited(req, 12, 3600 * 1000)) return res.status(429).json({ error: 'Too many tries, wait a while.' });
    const id = clean(process.env.GOOGLE_CLIENT_ID);
    if (!id || !clean(process.env.GOOGLE_CLIENT_SECRET)) return res.status(503).json({ error: 'Gmail login is not set up on the server.' });
    const origin = allowedOrigin(req.body?.returnTo);
    if (!origin) return res.status(400).json({ error: 'Unknown site address.' });
    const now = Date.now();
    for (const [k, v] of userStates) if (v.exp < now) userStates.delete(k);
    const state = crypto.randomBytes(16).toString('hex');
    userStates.set(state, { returnTo: `${origin}/`, exp: now + 10 * 60 * 1000 });
    const url = `${AUTH_URL}?${new URLSearchParams({ client_id: id, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state })}`;
    res.json({ url });
  });

  // Step 2: the site trades the one-time code in the address for its session token
  app.post('/api/user/claim', (req, res) => {
    if (limited(req, 30, 3600 * 1000)) return res.status(429).json({ error: 'Too many tries.' });
    const c = claims.get(String(req.body?.claim || ''));
    claims.delete(String(req.body?.claim || ''));
    if (!c || c.exp < Date.now()) return res.status(400).json({ error: 'Link expired, connect again.' });
    res.json({ token: c.token });
  });

  // Public totals only (no names, no emails)
  app.get('/api/user/stats', (req, res) => {
    const now = Date.now();
    const all = [...users.values()];
    res.json({
      usedTotal: all.length,
      onlineNow: all.filter((u) => now - (seen.get(u.id) || 0) < 5 * 60 * 1000).length,
      sendingNow: all.filter((u) => (u.queue || []).length > 0).length,
      mailsSent: all.reduce((n, u) => n + (u.history || []).filter((h) => h.status === 'sent').length, 0),
    });
  });

  app.get('/api/user/me', userAuth, (req, res) => res.json(view(req.u)));

  app.put('/api/user/template', userAuth, (req, res) => {
    const subject = String(req.body?.subject || '').trim().slice(0, 2000);
    const body = String(req.body?.body || '').slice(0, 8000);
    if (!subject || !body.trim()) return res.status(400).json({ error: 'Write a subject and a mail text.' });
    req.u.subject = subject;
    req.u.body = body;
    persist(req.u);
    res.json(view(req.u));
  });

  // Resume: the PDF itself is the request body (Content-Type application/pdf), the name is in X-Filename
  app.put('/api/user/resume', userAuth, express.raw({ type: 'application/pdf', limit: MAX_RESUME }), (req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.subarray(0, 4).toString() !== '%PDF') return res.status(400).json({ error: 'Upload a PDF file (max 2 MB).' });
    const name = decodeURIComponent(String(req.header('X-Filename') || 'resume.pdf')).replace(/[^\w .()-]/g, '_').slice(0, 80) || 'resume.pdf';
    req.u.resume = { name: name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`, b64: buf.toString('base64') };
    persist(req.u);
    res.json(view(req.u));
  });

  app.delete('/api/user/resume', userAuth, (req, res) => {
    req.u.resume = null;
    persist(req.u);
    res.json(view(req.u));
  });

  // Paste recipients: only the addresses are taken, then checked and queued
  app.post('/api/user/send', userAuth, async (req, res) => {
    const u = req.u;
    if (!u.subject || !u.body) return res.status(400).json({ error: 'Save your subject and mail text first.' });
    if (limited(req, 20, 3600 * 1000)) return res.status(429).json({ error: 'Too many requests, wait a while.' });
    const { accepted, skipped, found } = await enqueueFor(u, String(req.body?.recipients || '').match(EMAIL_RE) || []);
    persist(u);
    res.json({ accepted, skipped, found, ...view(u) });
  });


  // ---- LinkedIn extension (runs in the user's own browser, sends the user's session token) ----
  app.get('/api/user/roles', userAuth, (req, res) => res.json({ selected: roles(req.u) }));

  app.put('/api/user/roles', userAuth, (req, res) => {
    if (!Array.isArray(req.body?.selected)) return res.status(400).json({ error: 'selected must be an array' });
    req.u.roles = [...new Set(req.body.selected)].filter((k) => JOB_CATEGORIES[k]);
    persist(req.u);
    res.json({ selected: roles(req.u) });
  });

  // the user types their own job: it becomes a chip and is selected for this user only
  app.post('/api/user/roles/custom', userAuth, (req, res) => {
    try {
      const key = addCustomRole(req.body?.label);
      req.u.roles = [...new Set([...roles(req.u), key])];
      persist(req.u);
      res.json({ key, selected: roles(req.u) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // the searches the extension should run on LinkedIn: the keywords of this user's roles
  app.get('/api/user/queries', userAuth, (req, res) => {
    const queries = [...new Set(roles(req.u).flatMap((k) => JOB_CATEGORIES[k].queries))];
    res.json({ selected: roles(req.u), count: queries.length, queries });
  });

  // emails found by the extension: checked and queued, mailed later from this user's Gmail with their template and resume
  app.post('/api/user/enqueue', userAuth, async (req, res) => {
    const u = req.u;
    if (!u.subject || !u.body) return res.status(400).json({ error: 'Save your subject and mail text on the site first.', accepted: 0 });
    if (isBlockedAuthor(req.body?.author || {})) return res.json({ accepted: 0, reason: 'blocked author' });
    const list = (Array.isArray(req.body?.emails) ? req.body.emails : []).slice(0, 20);
    const r = await enqueueFor(u, list.map(String));
    res.json({ accepted: r.accepted, skipped: r.skipped.length, queueLength: u.queue.length });
  });

  app.post('/api/user/cancel', userAuth, (req, res) => {
    const one = String(req.body?.email || '').toLowerCase();
    req.u.queue = one ? req.u.queue.filter((j) => j.email !== one) : [];
    persist(req.u);
    res.json(view(req.u));
  });

  // Log out of this browser only
  app.post('/api/user/logout', userAuth, (req, res) => {
    const h = sha(String(req.header('X-User-Token')));
    req.u.tokens = req.u.tokens.filter((x) => x !== h);
    persist(req.u);
    res.json({ ok: true });
  });

  // Delete everything: token revoked at Google, resume, template and queue removed
  app.delete('/api/user/account', userAuth, async (req, res) => {
    const u = req.u;
    await fetch(REVOKE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: u.refresh }), signal: AbortSignal.timeout(10000) }).catch(() => {});
    drop(u);
    res.json({ ok: true });
  });

  setInterval(() => tick().catch((e) => console.error('user mailer tick:', e.message)), 15000).unref();
}
