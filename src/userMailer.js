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
import { JOB_CATEGORIES, addCustomRole, queryGroups } from './searchKeywords.js';
import { verifyEmail } from './emailCheck.js';
import { judgePost } from './roleFilter.js';
import { aiEnabled, aiFromTemplate } from './tailor/aiWriter.js';
import { ownerHas, setOtherSenders } from './autoMailer.js';
import { mentionsGroup } from './blocklist.js';
import { SKILLS } from './tailor/kb.js';

// "Send from my Gmail": any visitor connects their own Gmail (gmail.send), uploads their own resume PDF, writes their own
// subject and body, pastes recipients, and the mails leave from THEIR Gmail. Fully separate from the owner's mailer:
// own token, own queue, own daily limit. The owner's block list, owner contacts and the 7 day rule still apply.
// Everything per user (Gmail refresh token, resume, template) is stored encrypted, like the owner's Gmail token.
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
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

// history keeps only the last 300 entries, so every address ever mailed is also kept in sentTo
const mailedBefore = (u, email) => (u.sentTo || []).includes(email) || (u.history || []).some((h) => h.email === email && h.status === 'sent');

// the mail text for one recipient: the user's template, adapted by AI when they switched it on
async function bodyFor(u, job) {
  const template = fill(job.followUp ? u.follow?.body || DEFAULT_FOLLOW : u.body, job.email);
  if (!u.ai) return { text: template, ai: false };
  const written = await aiFromTemplate({ template, post: job.post || '', company: companyOf(job.email), followUp: Boolean(job.followUp) });
  return { text: written || template, ai: Boolean(written) };
}

async function sendOne(u, job, custom) {
  const messageId = `<${crypto.randomBytes(12).toString('hex')}@${u.email.split('@')[1] || 'mail.gmail.com'}>`;
  const made = custom ? null : await bodyFor(u, job);
  const extra = made ? { body: made.text.slice(0, 2000), ai: made.ai } : {};
  const mail = custom || {
    from: `"${u.email.split('@')[0]}" <${u.email}>`,
    to: job.email,
    subject: job.followUp ? `Re: ${job.subject}` : fill(u.subject, job.email),
    text: made.text,
    messageId,
    ...(job.followUp ? { inReplyTo: job.messageId, references: job.messageId } : {}),
    attachments: !job.followUp && u.resume ? [{ filename: u.resume.name, content: Buffer.from(u.resume.b64, 'base64'), contentType: 'application/pdf' }] : [],
  };
  if (process.env.MAIL_DRY_RUN === 'true') return { messageId, threadId: `dry-${messageId}`, ...extra };
  const raw = await new Promise((resolve, reject) => new MailComposer(mail).compile().build((e, buf) => (e ? reject(e) : resolve(buf))));
  const res = await fetch(SEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(u)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: raw.toString('base64url'), ...(job.followUp && job.threadId ? { threadId: job.threadId } : {}) }),
    signal: AbortSignal.timeout(30000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gmail: ${j.error?.message || `status ${res.status}`}`);
  return { messageId, threadId: j.threadId || '', ...extra };
}

const DEFAULT_FOLLOW = 'Hi {{company}} team,\n\nJust following up on my earlier mail in case it got buried. I would be glad to share more details or a quick call if you are still looking.\n\nThank you for your time.';

// hour of day (0-23) in the user's own time zone (tz = minutes east of UTC, sent by their browser)
const localHour = (u, now = Date.now()) => new Date(now + (Number(u.window?.tz) || 0) * 60000).getUTCHours();
const localDay = (u, now = Date.now()) => new Date(now + (Number(u.window?.tz) || 0) * 60000).toISOString().slice(0, 10);
function inWindow(u, now = Date.now()) {
  const w = u.window;
  if (!w?.on) return true;
  const h = localHour(u, now);
  return w.from <= w.to ? h >= w.from && h < w.to : h >= w.from || h < w.to;
}

// ---- replies (only for users who allowed read access: we look at the threads of mails WE sent, nothing else) ----
async function checkReplies(u) {
  if (!u.canRead || !u.refresh) return;
  const now = Date.now();
  if (now - (u.lastCheck || 0) < 20 * 60 * 1000) return;
  u.lastCheck = now;
  const open = (u.history || []).filter((h) => h.status === 'sent' && h.threadId && !h.threadId.startsWith('dry-') && !h.replied && !h.bounced && now - Date.parse(h.at) < 60 * 86400000).slice(-60);
  let changed = false;
  for (const h of open) {
    try {
      const r = await fetch(`${API}/threads/${h.threadId}?format=metadata&metadataHeaders=From`, { headers: { Authorization: `Bearer ${await accessToken(u)}` }, signal: AbortSignal.timeout(20000) });
      if (r.status === 401 || r.status === 403) { u.canRead = false; changed = true; break; }
      if (!r.ok) continue;
      const t = await r.json();
      for (const m of (t.messages || []).slice(1)) {
        const from = (m.payload?.headers || []).find((x) => /^from$/i.test(x.name))?.value || '';
        if (/mailer-daemon|postmaster/i.test(from)) { h.bounced = new Date().toISOString(); changed = true; break; }
        if (!from.toLowerCase().includes(u.email)) { h.replied = new Date().toISOString(); changed = true; break; }
      }
    } catch { /* try again next round */ }
  }
  if (changed || open.length) persist(u);
}

// at most two follow-ups per mail, the set number of days apart, only when replies can be read (so nobody who answered gets nagged)
function queueFollowUps(u) {
  if (!u.follow?.on || !u.canRead) return;
  const now = Date.now();
  if (now - (u.lastCheck || 0) > 6 * 3600 * 1000) return; // replies must have been checked recently
  const days = Math.max(7, Number(u.follow.days) || 7);
  for (const h of u.history || []) {
    if (h.status !== 'sent' || h.kind === 'followup' || h.replied || h.bounced || !h.threadId || h.threadId.startsWith('dry-')) continue;
    const count = h.followUps ?? (h.followedUp ? 1 : 0);
    if (count >= 2 || u.queue.some((j) => j.followUp && j.email === h.email)) continue;
    // the gap is counted from the last mail of this conversation
    if (now - Date.parse(h.lastFollowUpAt || h.at) < days * 86400000 || now - Date.parse(h.at) > 60 * 86400000) continue;
    h.followUps = count + 1;
    h.lastFollowUpAt = new Date().toISOString();
    u.queue.push({ email: h.email, followUp: true, threadId: h.threadId, messageId: h.messageId, subject: h.subject || fill(u.subject, h.email) });
  }
}

async function dailyReport(u) {
  if (!u.report || !u.refresh) return;
  const now = Date.now();
  if (localHour(u, now) < 9 || u.lastReport === localDay(u, now)) return;
  u.lastReport = localDay(u, now);
  const cut = now - 86400000;
  const day = (u.history || []).filter((h) => Date.parse(h.at) > cut);
  const sent = day.filter((h) => h.status === 'sent').length;
  const failed = day.filter((h) => h.status === 'failed').length;
  const replies = (u.history || []).filter((h) => h.replied && Date.parse(h.replied) > cut).length;
  const bounces = (u.history || []).filter((h) => h.bounced && Date.parse(h.bounced) > cut).length;
  persist(u);
  if (!sent && !failed && !replies && !u.queue.length) return;
  const text = `Your Job Hunter report for the last 24 hours\n\nMails sent: ${sent}\nFailed: ${failed}\nReplies: ${u.canRead ? replies : 'reply tracking is off'}\nBounced: ${u.canRead ? bounces : 'reply tracking is off'}\nStill waiting in your queue: ${u.queue.length}\n\nTurn this report off any time on the site.`;
  await sendOne(u, {}, { from: `"Job Hunter" <${u.email}>`, to: u.email, subject: 'Your Job Hunter daily report', text }).catch(() => {});
}

let working = false;
async function tick() {
  if (working) return;
  working = true;
  try {
    const now = Date.now();
    for (const u of users.values()) {
      try {
        await checkReplies(u);
        queueFollowUps(u);
        await dailyReport(u);
      } catch (e) {
        console.error('user extras:', e.message);
      }
      if (!u.queue?.length || now < (u.nextAt || 0)) continue;
      if (usedToday(u) >= DAILY_LIMIT()) continue;
      if (!inWindow(u, now)) continue;
      const job = u.queue.shift();
      if (job.followUp && u.history.some((h) => h.email === job.email && (h.replied || h.bounced))) { persist(u); continue; }
      // an auto find the owner has taken in the meantime is dropped
      if (!job.followUp && (mailedBefore(u, job.email) || (job.auto && ownerHas(job.email)))) { persist(u); continue; }
      u.nextAt = now + (30 + Math.random() * 30) * 1000; // 30-60 s between mails
      const rec = { email: job.email, at: new Date().toISOString(), ...(job.followUp ? { kind: 'followup' } : {}), ...(job.site ? { site: job.site } : {}) };
      try {
        const ids = await sendOne(u, job);
        u.history.push({ ...rec, status: 'sent', ...ids, subject: job.followUp ? job.subject : fill(u.subject, job.email) });
        u.sentDates.push(rec.at);
        if (job.auto) u.autoSent = [...(u.autoSent || []), job.email].slice(-2000);
        u.sentTo = [...new Set([...(u.sentTo || []), ...u.history.filter((h) => h.status === 'sent').map((h) => h.email)])];
      } catch (e) {
        u.history.push({ ...rec, status: 'failed', error: String(e.message).slice(0, 160) });
        if (e.fatal) u.queue = []; // token revoked: stop, user must connect again
      }
      u.history = u.history.slice(-300);
      for (const old of u.history.slice(0, -100)) delete old.body; // the text is kept for the last 100 mails
      u.sentDates = u.sentDates.slice(-300);
      persist(u);
    }
  } finally {
    working = false;
  }
}

// Checks every address and queues the good ones for this user. Used by the paste box and by the LinkedIn extension.
async function enqueueFor(u, list, postText = '', site = 'Pasted by you', auto = '') {
  const found = [...new Set(list.map((e) => String(e).toLowerCase()))].slice(0, 2000);
  const skipped = [];
  let accepted = 0;
  const room = MAX_QUEUE - u.queue.length;
  // a post found by the LinkedIn agent must really hire for one of THIS user's selected roles
  const fit = postText ? judgePost(postText, roles(u)) : { ok: true };
  for (const email of found) {
    let why = '';
    if (!EMAIL_ONE.test(email) || email.length > 120) why = 'not an email';
    else if (!fit.ok) why = fit.why;
    else if (email === u.email) why = 'your own address';
    else if (accepted >= room) why = 'queue full';
    else if (u.queue.some((j) => j.email === email)) why = 'already waiting';
    else if (isBlocked(email)) why = 'not allowed';
    else if (store.has(email) || recentlyMailed(email) || mailedBefore(u, email)) why = 'already mailed';
    else {
      const v = await verifyEmail(email);
      if (!v.ok) why = v.reason;
    }
    // checked again: the same address can arrive twice while the first one is still being verified
    if (!why && u.queue.some((j) => j.email === email)) why = 'already waiting';
    if (why) skipped.push({ email, reason: why });
    else {
      u.queue.push({ email, site, ...(auto ? { auto } : {}), ...(u.ai && postText ? { post: postText.slice(0, 1500) } : {}) });
      accepted++;
    }
  }
  persist(u);
  return { accepted, skipped, found: found.length };
}

const roles = (u) => (u.roles || []).filter((k) => JOB_CATEGORIES[k]);

// ---- finds of the server's own hunt, for visitors who switched it on (off by default) ----
// 'web': hiring posts, only if they fit the user's own roles. 'agency': companies that posted nothing, a few per day.
const AGENCY_PER_USER = () => Number(process.env.AGENCY_PER_USER) || 10;
const autoToday = (u, kind) => (u.autoDay?.date === todayKey() ? u.autoDay[kind] || 0 : 0);
const wants = (u, kind) => Boolean(u.auto?.[kind] && u.refresh && u.subject && u.body) && (kind === 'agency' ? autoToday(u, kind) < AGENCY_PER_USER() : roles(u).length > 0);
export const usersWant = (kind) => [...users.values()].some((u) => wants(u, kind));
const autoTaken = (email) => [...users.values()].some((u) => (u.autoSent || []).includes(email) || u.queue.some((j) => j.auto && j.email === email));

// One address goes to one user only, and never to one the owner has mailed or queued
export async function offerLeads(kind, emails, { text = '', url = '' } = {}) {
  if (mentionsGroup(text)) return 0;
  if (kind === 'web' && text.trim().length < 60) return 0; // too short to judge the role: never mailed on a guess
  let given = 0;
  for (const raw of emails) {
    const email = String(raw).toLowerCase();
    if (ownerHas(email) || autoTaken(email) || [...users.values()].some((u) => u.queue.some((j) => j.email === email))) continue;
    // whoever got the fewest today is asked first
    for (const u of [...users.values()].filter((x) => wants(x, kind)).sort((a, b) => autoToday(a, kind) - autoToday(b, kind))) {
      const r = await enqueueFor(u, [email], kind === 'web' ? text : '', kind === 'agency' ? 'Company websites' : siteOf(url), kind);
      if (!r.accepted) continue;
      u.autoDay = { ...(u.autoDay?.date === todayKey() ? u.autoDay : { date: todayKey() }), [kind]: autoToday(u, kind) + 1 };
      persist(u);
      given++;
      break;
    }
  }
  return given;
}

// which website the address came from; history holds the last 300 mails
const siteOf = (url) => {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    return h.endsWith('linkedin.com') ? 'LinkedIn' : h;
  } catch {
    return 'LinkedIn';
  }
};
function bySite(u) {
  const out = {};
  const row = (name) => (out[name || 'Earlier mails'] ||= { sent: 0, queued: 0, failed: 0 });
  for (const h of u.history || []) if (h.status === 'sent' || h.status === 'failed') row(h.site)[h.status]++;
  for (const j of u.queue || []) if (!j.followUp) row(j.site).queued++;
  return out;
}

const view = (u) => ({
  bySite: bySite(u),
  email: u.email,
  hasResume: Boolean(u.resume),
  resumeName: u.resume?.name || '',
  subject: u.subject || '',
  body: u.body || '',
  dailyLimit: Number.isFinite(DAILY_LIMIT()) ? DAILY_LIMIT() : null,
  sentToday: usedToday(u),
  sentTotal: (u.history || []).filter((h) => h.status === 'sent').length,
  failedTotal: (u.history || []).filter((h) => h.status === 'failed').length,
  repliedTotal: (u.history || []).filter((h) => h.replied).length,
  bouncedTotal: (u.history || []).filter((h) => h.bounced).length,
  followupsTotal: (u.history || []).filter((h) => h.kind === 'followup' && h.status === 'sent').length,
  canRead: Boolean(u.canRead),
  follow: { on: Boolean(u.follow?.on), days: Math.max(7, Number(u.follow?.days) || 7), body: u.follow?.body || '' },
  window: { on: Boolean(u.window?.on), from: u.window?.from ?? 9, to: u.window?.to ?? 18 },
  report: Boolean(u.report),
  ai: Boolean(u.ai),
  aiAvailable: aiEnabled(),
  auto: { web: Boolean(u.auto?.web), agency: Boolean(u.auto?.agency) },
  inWindow: inWindow(u),
  resumeText: u.resumeText || '',
  roles: roles(u),
  waiting: u.queue.map((j) => (j.followUp ? `${j.email} (follow-up)` : j.email)),
  history: u.history.slice(-100).reverse(),
});

// ---------- routes ----------
export function registerUserMailer(app) {
  setOtherSenders(autoTaken);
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
      u.canRead = String(j.scope || '').includes('gmail.readonly');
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
    const url = `${AUTH_URL}?${new URLSearchParams({ client_id: id, redirect_uri: redirectUri(), response_type: 'code', scope: req.body?.replies ? `${SCOPE} ${READ_SCOPE}` : SCOPE, access_type: 'offline', prompt: 'consent', state })}`;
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
    res.json({ selected: roles(req.u), count: queries.length, queries, groups: queryGroups(roles(req.u)) });
  });

  // emails found by the extension: checked and queued, mailed later from this user's Gmail with their template and resume
  app.post('/api/user/enqueue', userAuth, async (req, res) => {
    const u = req.u;
    if (!u.subject || !u.body) return res.status(400).json({ error: 'Save your subject and mail text on the site first.', accepted: 0 });
    if (isBlockedAuthor(req.body?.author || {})) return res.json({ accepted: 0, reason: 'blocked author' });
    const list = (Array.isArray(req.body?.emails) ? req.body.emails : []).slice(0, 20);
    const r = await enqueueFor(u, list.map(String), String(req.body?.postText || '').slice(0, 6000), siteOf(req.body?.postUrl));
    res.json({ accepted: r.accepted, skipped: r.skipped.length, queueLength: u.queue.length });
  });

  // follow-up, send window, daily report
  app.put('/api/user/settings', userAuth, (req, res) => {
    const b = req.body || {};
    const u = req.u;
    const hour = (v, d) => { const n = Math.floor(Number(v)); return n >= 0 && n <= 23 ? n : d; };
    if (b.follow) u.follow = { on: Boolean(b.follow.on), days: Math.min(30, Math.max(7, Math.floor(Number(b.follow.days)) || 7)), body: String(b.follow.body || '').slice(0, 4000) };
    if (b.window) u.window = { on: Boolean(b.window.on), from: hour(b.window.from, 9), to: hour(b.window.to, 18), tz: Math.max(-720, Math.min(840, Math.round(Number(b.window.tz) || 0))) };
    if (b.ai !== undefined) u.ai = Boolean(b.ai);
    if (b.auto) u.auto = { web: Boolean(b.auto.web), agency: Boolean(b.auto.agency) };
    if (b.report !== undefined) {
      u.report = Boolean(b.report);
      if (u.report && !u.window?.tz && b.tz !== undefined) u.window = { ...(u.window || { on: false, from: 9, to: 18 }), tz: Math.max(-720, Math.min(840, Math.round(Number(b.tz) || 0))) };
    }
    persist(u);
    res.json(view(u));
  });

  // what a mail to one company would look like, without sending anything
  app.post('/api/user/preview', userAuth, async (req, res) => {
    const u = req.u;
    if (!u.body) return res.status(400).json({ error: 'Save your mail text first.' });
    if (limited(req, 15, 3600 * 1000)) return res.status(429).json({ error: 'Too many previews, wait a while.' });
    const email = String(req.body?.email || 'hr@example.com').toLowerCase();
    const made = await bodyFor(u, { email: EMAIL_ONE.test(email) ? email : 'hr@example.com' });
    res.json({ subject: fill(u.subject || '', email), text: made.text, ai: made.ai });
  });

  // Resume match: which skills a job post asks for, and which of them the resume text already shows (rules only, no AI)
  app.post('/api/user/match', userAuth, (req, res) => {
    const post = String(req.body?.post || '').slice(0, 12000);
    const resume = String(req.body?.resume || '').slice(0, 20000);
    if (post.trim().length < 30) return res.status(400).json({ error: 'Paste the job post first.' });
    if (resume.trim().length < 30) return res.status(400).json({ error: 'Paste your resume text first.' });
    if (req.body?.save) { req.u.resumeText = resume; persist(req.u); }
    const asked = SKILLS.filter((k) => k.re.test(post));
    const has = (k) => new RegExp(k.re.source, k.re.flags.replace('g', '')).test(resume);
    const matched = asked.filter(has).map((k) => k.name);
    const missing = asked.filter((k) => !has(k)).map((k) => k.name);
    const score = asked.length ? Math.round((matched.length / asked.length) * 100) : 0;
    const years = (post.match(/(\d{1,2})\s*\+?\s*(?:years?|yrs?)/i) || [])[1] || null;
    res.json({ score, matched, missing, years, tip: missing.length ? `Add these only if you really know them: ${missing.slice(0, 8).join(', ')}. Put the matched ones near the top of your resume.` : asked.length ? 'Your resume already shows every skill this post asks for.' : 'No known skills found in this post.' });
  });

  app.post('/api/user/cancel', userAuth, (req, res) => {
    const one = String(req.body?.email || '').toLowerCase().replace(/ \(follow-up\)$/, '');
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
