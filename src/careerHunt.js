import fs from 'fs';
import { fetchText, safeUrl, siteEmails, htmlToText } from './webLeads.js';
import { enqueueEmails } from './autoMailer.js';
import { offerLeads } from './userMailer.js';
import { addManual } from './manualLeads.js';
import { dbEnabled, getKv, setKv } from './db.js';
import { HIRING_BOX } from './boardLeads.js';
import { GROUP_NAME_RE } from './blocklist.js';

// Company career pages (list from the public remoteintech/remote-jobs project). Each hunt reads the next batch.
// A mail goes out only to a hiring address the company itself published (careers@, jobs@, hr@...), and only when
// the page shows a developer opening or the company's listed tech matches the resume.
// An opening without an address goes to the "Reach out by hand" list. Pages that block bots are simply skipped.
const PER_RUN = () => Number(process.env.CAREER_PER_RUN) || 160;
const MY_TECH = /^(javascript|typescript|react|reactnative|react-native|nextjs|node|nodejs|java|python)$/i;
const COMPANIES = JSON.parse(fs.readFileSync(new URL('./careerCompanies.json', import.meta.url), 'utf8'));
const ROLE_RE = /\b(?:front[- ]?end|back[- ]?end|full[- ]?stack|software|web|react(?:\.?js)?|node(?:\.?js)?|javascript|typescript|mern)\s+(?:developer|engineer)\b/gi;
const SENIOR_RE = /(senior|sr\.?|lead|staff|principal|head of|director)[\s,/-]*$/i;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
let cursor = 0;

// the first developer opening that is not a senior one, with the words around it
export function openRole(text) {
  for (const m of text.matchAll(ROLE_RE)) {
    if (SENIOR_RE.test(text.slice(Math.max(0, m.index - 30), m.index))) continue;
    return { title: m[0], around: text.slice(Math.max(0, m.index - 200), m.index + 600) };
  }
  return null;
}

const domain = (u) => new URL(u).hostname.replace(/^www\./, '').split('.').slice(-2).join('.');

export async function checkCompany(c) {
  const url = safeUrl(c.url);
  if (!url) return null;
  const html = await fetchText(url);
  const text = htmlToText(html);
  const role = openRole(text);
  const tech = (c.tech || []).filter((t) => MY_TECH.test(t));
  if ((!role && !tech.length) || GROUP_NAME_RE.test(`${c.name} ${text}`)) return null;
  const own = domain(safeUrl(c.site) || url);
  let emails = [...new Set([...(text.match(EMAIL_RE) || [])].map((e) => e.toLowerCase()))].filter((e) => HIRING_BOX.test(e) && e.split('@')[1].endsWith(own));
  if (!emails.length && safeUrl(c.site)) emails = (await siteEmails(new URL(c.site).origin)).filter((e) => HIRING_BOX.test(e));
  if (!role && !emails.length) return null;
  return { url, role, tech, email: emails[0] || '' };
}

export async function huntCareers(state) {
  if (process.env.CAREER_HUNT === 'false' || !COMPANIES.length) return;
  if (dbEnabled()) cursor = Number(await getKv('careerCursor')) || 0;
  const batch = Array.from({ length: Math.min(PER_RUN(), COMPANIES.length) }, (_, i) => COMPANIES[(cursor + i) % COMPANIES.length]);
  cursor = (cursor + batch.length) % COMPANIES.length;
  if (dbEnabled()) setKv('careerCursor', String(cursor));

  let openings = 0;
  let queued = 0;
  const deadline = Date.now() + 8 * 60 * 1000;
  for (let i = 0; i < batch.length && Date.now() < deadline; i += 6) {
    await Promise.all(
      batch.slice(i, i + 6).map(async (c) => {
        try {
          state.scanned++;
          const found = await checkCompany(c);
          if (!found) return;
          if (found.role) openings++;
          const text = found.role
            ? `${c.name} is hiring a ${found.role.title}. Remote company. ${found.role.around}`
            : `${c.name} is a remote company that takes applications by email. Full stack developer. Tech: ${found.tech.join(', ')}.`;
          if (!found.email) {
            if (addManual({ url: found.url, source: 'Career page', text: `${c.name}: ${found.role.title}` })) state.manual = (state.manual || 0) + 1;
            return;
          }
          state.matched++;
          const r = enqueueEmails([found.email], 'Career page', found.url, text);
          if (r.error) throw new Error(r.error);
          queued += r.accepted || 0;
          state.queued += r.accepted || 0;
          await offerLeads('web', [found.email], { text, url: found.url });
        } catch (e) {
          if (/Sender Gmail/.test(e.message)) throw e;
          /* page gone, blocked or not readable: next one */
        }
      })
    );
  }
  console.log(`Career hunt: ${batch.length} companies, ${openings} with a developer opening, ${queued} queued`);
}
