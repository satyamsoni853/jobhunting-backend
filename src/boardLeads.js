import { hiringJobs } from './jobs.js';
import { siteEmails } from './webLeads.js';
import { enqueueEmails } from './autoMailer.js';
import { offerLeads } from './userMailer.js';
import { loadSelection } from './searchKeywords.js';
import { GROUP_NAME_RE } from './blocklist.js';

// Companies hiring on public job boards. Only an address they wrote themselves is used: in the post, or on their own
// website, and only a hiring mailbox. Nothing is guessed (no made up info@ addresses).
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
export const HIRING_BOX = /^(hr|jobs?|careers?|hiring|talent|recruit[a-z]*|apply|applications?|people|resumes?|cv|work|joinus|join)([._+-][a-z]+)?@/i;
const BOARDS = /(remoteok|remotive|himalayas|jobicy|arbeitnow|workingnomads|jobspresso|linkedin|greenhouse|lever|ashbyhq|workable|google|github|facebook|twitter|youtube|instagram)\./i;

const plain = (s) => String(s || '').toLowerCase().replace(/\b(inc|llc|ltd|gmbh|corp|company|the|ag|bv|pvt)\b/g, '').replace(/[^a-z0-9]/g, '');

// a link in the post counts as the company website only when its domain carries the company's name
export function ownSite(company, text) {
  const name = plain(company);
  if (name.length < 3) return '';
  for (const raw of text.match(/https?:\/\/[^\s<>"')\]]+/g) || []) {
    try {
      const u = new URL(raw);
      const parts = u.hostname.replace(/^www\./, '').split('.');
      const base = plain(parts.at(-2));
      if (!BOARDS.test(u.hostname) && base.length >= 3 && (base === name || (base.length >= 5 && (name.startsWith(base) || base.startsWith(name))))) return u.origin;
    } catch {
      /* not a link */
    }
  }
  return '';
}

export const hiringEmails = (list) => [...new Set(list.map((e) => e.toLowerCase().replace(/\.$/, '')))].filter((e) => HIRING_BOX.test(e));

export async function boardEmails(job, state) {
  const direct = hiringEmails(job.text.match(EMAIL_RE) || []);
  if (direct.length) return direct;
  const site = ownSite(job.company, `${job.text} ${job.url}`);
  if (!site || (state.siteLookups || 0) >= 100) return [];
  state.siteLookups = (state.siteLookups || 0) + 1;
  return hiringEmails(await siteEmails(site));
}

export async function huntBoards(state) {
  const jobs = await hiringJobs(loadSelection());
  const companies = new Set();
  let queued = 0;
  for (const job of jobs) {
    const who = plain(job.company) || job.url;
    if (companies.has(who) || GROUP_NAME_RE.test(`${job.company} ${job.text}`)) continue;
    state.scanned++;
    const emails = (await boardEmails(job, state)).slice(0, 1); // one mail per company
    if (!emails.length) continue;
    companies.add(who);
    state.matched++;
    const text = `${job.title} at ${job.company}. ${job.text}`.slice(0, 6000);
    const r = enqueueEmails(emails, `Job board: ${job.source}`, job.url, text);
    if (r.error) throw new Error(r.error);
    queued += r.accepted || 0;
    state.queued += r.accepted || 0;
    await offerLeads('web', emails, { text, url: job.url });
  }
  console.log(`Job board hunt: ${jobs.length} fitting jobs, ${companies.size} with a hiring email, ${queued} queued`);
}
