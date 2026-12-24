import fs from 'fs';
import path from 'path';
import { dbEnabled, getKv, setKv } from './db.js';

// LinkedIn search queries per job category. The website lets the user multiselect categories,
// the extension then searches every query of the selected categories.
export const JOB_CATEGORIES = {
  freelancing: {
    label: 'Freelancing',
    queries: [
      'looking for freelancer',
      'hiring a freelancer',
      'freelancer in us',
      'need a freelance developer',
      'freelance developer needed',
      'hiring freelance web developer',
      'looking for freelance developer',
      'freelance project developer',
      'hiring freelancers for project',
      'contract developer needed',
      'hiring contract developer',
      'short term project developer',
      'need freelancer for website',
      'looking for freelance react developer',
      'looking for freelance full stack developer',
      'freelance software developer hiring',
      'hiring freelance mobile app developer',
      'freelance opportunity developer',
      'dm me freelance developer',
      'email resume freelance developer',
      'looking for freelancer "@gmail.com"',
      'need a developer for my project "@gmail.com"',
      'freelance project "send your portfolio"',
      'looking for freelance developer "email me"',
      'hiring freelancer "project basis"',
      'need website developer "budget"',
      'need react developer "freelance" "dm"',
      'freelance node js developer needed',
      'agency looking for freelance developer',
      'white label developer needed agency',
      'overflow work developer freelance',
      'startup needs freelance developer mvp',
    ],
  },
  foreign: {
    label: 'Foreign clients (Dubai, Canada, Japan, UK, Australia...)',
    queries: [
      'looking for freelance developer dubai',
      'need web developer dubai "@gmail.com"',
      'uae startup hiring freelance developer',
      'abu dhabi freelance developer needed',
      'saudi arabia freelance web developer needed',
      'qatar freelance developer project',
      'canada freelance developer needed',
      'toronto freelance web developer needed',
      'vancouver startup freelance developer',
      'canadian startup looking for developer contract',
      'japan freelance developer needed',
      'tokyo startup hiring freelance web developer',
      'japan company looking for remote developer english',
      'singapore freelance developer needed',
      'australia freelance web developer needed',
      'sydney startup looking for freelance developer',
      'uk agency looking for freelance developer',
      'london startup needs freelance developer',
      'germany startup looking for freelance developer',
      'netherlands freelance developer needed',
      'usa startup looking for freelance developer "@gmail.com"',
      'remote contract developer worldwide "send your portfolio"',
      'looking for developer from india dubai',
      'looking for offshore developer india',
      'hiring web developer dubai',
      'hiring full stack developer dubai "email"',
      'react developer dubai send your resume',
      'hiring web developer abu dhabi',
      'hiring full stack developer abu dhabi "email"',
      'react developer abu dhabi send your resume',
      'hiring web developer canada',
      'hiring full stack developer canada "email"',
      'react developer canada send your resume',
      'hiring web developer toronto',
      'hiring full stack developer toronto "email"',
      'react developer toronto send your resume',
      'hiring web developer vancouver',
      'hiring full stack developer vancouver "email"',
      'react developer vancouver send your resume',
      'hiring web developer japan',
      'hiring full stack developer japan "email"',
      'react developer japan send your resume',
      'hiring web developer tokyo',
      'hiring full stack developer tokyo "email"',
      'react developer tokyo send your resume',
      'hiring web developer singapore',
      'hiring full stack developer singapore "email"',
      'react developer singapore send your resume',
      'hiring web developer saudi arabia',
      'hiring full stack developer saudi arabia "email"',
      'react developer saudi arabia send your resume',
      'hiring web developer qatar',
      'hiring full stack developer qatar "email"',
      'react developer qatar send your resume',
      'hiring web developer australia',
      'hiring full stack developer australia "email"',
      'react developer australia send your resume',
      'hiring web developer uk',
      'hiring full stack developer uk "email"',
      'react developer uk send your resume',
      'hiring web developer germany',
      'hiring full stack developer germany "email"',
      'react developer germany send your resume',
      'hiring web developer netherlands',
      'hiring full stack developer netherlands "email"',
      'react developer netherlands send your resume',
      'dubai company hiring developer remote from india',
      'canada remote developer contract worldwide',
      'japan hiring developer english speaking remote',
    ],
  },
  frontend: {
    label: 'Frontend Developer',
    queries: [
      'hiring frontend developer',
      'we are hiring frontend developer',
      'looking for frontend developer',
      'frontend developer opening',
      'hiring react developer',
      'looking for react developer',
      'react js developer vacancy',
      'hiring next.js developer',
      'hiring angular developer',
      'hiring vue js developer',
      'hiring ui developer',
      'frontend engineer hiring',
      'hiring javascript developer',
      'hiring typescript developer',
      'frontend developer send resume',
      'frontend developer email your resume',
      'react developer immediate joiner',
      'junior frontend developer hiring',
      'frontend developer opportunity',
      'we are looking for react frontend engineer',
    ],
  },
  backend: {
    label: 'Backend Developer',
    queries: [
      'hiring backend developer',
      'we are hiring backend developer',
      'looking for backend developer',
      'backend developer opening',
      'hiring node.js developer',
      'looking for node js developer',
      'hiring express js developer',
      'hiring python backend developer',
      'hiring django developer',
      'hiring java backend developer',
      'hiring golang developer',
      'hiring php laravel developer',
      'backend engineer hiring',
      'hiring api developer',
      'backend developer send resume',
      'backend developer email your resume',
      'node.js developer immediate joiner',
      'junior backend developer hiring',
      'backend developer opportunity',
      'we are looking for node backend engineer',
    ],
  },
  fullstack: {
    label: 'Full Stack Developer',
    queries: [
      'hiring full stack developer',
      'we are hiring full stack developer',
      'looking for full stack developer',
      'full stack developer opening',
      'hiring mern stack developer',
      'looking for mern developer',
      'hiring mean stack developer',
      'full stack engineer hiring',
      'hiring full stack javascript developer',
      'hiring react node developer',
      'hiring next.js full stack developer',
      'full stack developer send resume',
      'full stack developer email your resume',
      'fullstack developer immediate joiner',
      'junior full stack developer hiring',
      'full stack developer opportunity',
      'we are looking for full stack engineer',
      'hiring full stack python developer',
      'hiring full stack java developer',
      'full stack developer vacancy',
    ],
  },
  remote: {
    label: 'Remote Developer',
    queries: [
      'hiring remote developer',
      'remote developer position',
      'looking for remote developer',
      'remote software engineer hiring',
      'hiring remote react developer',
      'hiring remote node developer',
      'hiring remote full stack developer',
      'hiring remote frontend developer',
      'hiring remote backend developer',
      'work from home developer hiring',
      'work from home software developer',
      'fully remote developer role',
      'remote first company hiring developers',
      'remote developer send resume',
      'remote developer email your resume',
      'remote developer immediate joiner',
      'remote developer job india',
      'remote developer job us',
      'remote junior developer hiring',
      'we are hiring remote engineers',
      'remote react developer "send your resume"',
      'remote full stack developer "email your cv"',
      'hiring remote developer worldwide',
      'remote first startup hiring full stack engineer',
      'remote developer anywhere in the world hiring',
      'hiring remote developer india "@gmail.com"',
      'remote node js developer apply by email',
      'remote next.js developer hiring',
      'remote frontend engineer worldwide',
      'remote backend developer worldwide hiring',
      'fully remote software engineer "careers@"',
      'remote developer apac hiring',
      'remote developer europe india timezone',
      'remote contract react developer usa company',
      'work from anywhere developer hiring',
      'remote junior full stack developer worldwide',
    ],
  },
};

// More categories, 20 queries each: 10 hiring phrases x 2 role names
const PHRASES = [
  'hiring {r}',
  'we are hiring {r}',
  'looking for {r}',
  '{r} opening',
  '{r} vacancy',
  '{r} send resume',
  '{r} email your resume',
  'immediate joiner {r}',
  '{r} opportunity',
  '{r} position',
];
const generated = (label, roles) => ({
  label,
  queries: roles.flatMap((r) => PHRASES.map((p) => p.replace('{r}', r))),
});

Object.assign(JOB_CATEGORIES, {
  internship: generated('Internship / Fresher', ['software intern', 'fresher developer']),
  mobile: generated('Mobile App Developer', ['react native developer', 'flutter developer']),
  python: generated('Python Developer', ['python developer', 'django developer']),
  java: generated('Java Developer', ['java developer', 'spring boot developer']),
  devops: generated('DevOps / Cloud', ['devops engineer', 'aws cloud engineer']),
  aiml: generated('AI / ML Engineer', ['machine learning engineer', 'ai engineer']),
  wordpress: generated('WordPress / Shopify', ['wordpress developer', 'shopify developer']),
  mern: generated('MERN Stack Developer', ['mern stack developer', 'mern developer']),
  reactjs: generated('React JS Developer', ['react js developer', 'react developer']),
  nextjs: generated('Next.js Developer', ['next.js developer', 'nextjs developer']),
  nodejs: generated('Node.js Developer', ['node.js developer', 'nodejs backend developer']),
  angular: generated('Angular Developer', ['angular developer', 'angularjs developer']),
  vue: generated('Vue.js Developer', ['vue js developer', 'vuejs developer']),
  javascript: generated('JavaScript / TypeScript', ['javascript developer', 'typescript developer']),
  php: generated('PHP / Laravel', ['php developer', 'laravel developer']),
  dotnet: generated('.NET / C#', ['.net developer', 'c# developer']),
  golang: generated('Golang Developer', ['golang developer', 'go backend developer']),
  android: generated('Android Developer', ['android developer', 'kotlin developer']),
  ios: generated('iOS Developer', ['ios developer', 'swift developer']),
  data: generated('Data Analyst / Engineer', ['data analyst', 'data engineer']),
  qa: generated('QA / Testing', ['qa engineer', 'software tester']),
  uiux: generated('UI/UX Designer', ['ui ux designer', 'product designer']),
  blockchain: generated('Blockchain / Web3', ['blockchain developer', 'web3 developer']),
  webdev: generated('Web / Software Engineer', ['web developer', 'software engineer']),
});

// Selected categories survive restarts (same DATA_DIR as the sent log)
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const SELECTION_FILE = path.join(DATA_DIR, 'search-selection.json');

let dbSelection = []; // used instead of the file when a database is connected

// Roles typed in by the user ("what job do you want"). Each becomes a category with generated keywords.
const CUSTOM_FILE = path.join(DATA_DIR, 'custom-roles.json');
const MAX_CUSTOM = 15;
let customRoles = []; // [{key, label}]

const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function registerCustom() {
  for (const k of Object.keys(JOB_CATEGORIES)) if (k.startsWith('custom-')) delete JOB_CATEGORIES[k];
  for (const r of customRoles) JOB_CATEGORIES[r.key] = { ...generated(r.label, [r.label.toLowerCase()]), custom: true };
}

async function persistCustom() {
  if (dbEnabled()) return setKv('customRoles', JSON.stringify(customRoles));
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CUSTOM_FILE, JSON.stringify(customRoles));
}

export function addCustomRole(text) {
  const label = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (label.length < 2) throw new Error('Write the job you want, at least 2 letters');
  const key = `custom-${slug(label)}`;
  if (key === 'custom-') throw new Error('Use letters or numbers');
  if (JOB_CATEGORIES[key]) return key;
  if (customRoles.length >= MAX_CUSTOM) throw new Error(`Only ${MAX_CUSTOM} custom roles allowed, remove one first`);
  customRoles.push({ key, label });
  registerCustom();
  persistCustom();
  return key;
}

export function removeCustomRole(key) {
  customRoles = customRoles.filter((r) => r.key !== key);
  registerCustom();
  persistCustom();
  saveSelection(loadSelection().filter((k) => k !== key));
}

// Word rule for a custom role (used by the hunter and the jobs list)
export function customRegex(key) {
  const r = customRoles.find((c) => c.key === key);
  return r ? new RegExp(r.label.split(' ').filter((w) => w.length > 1).map(escapeRe).join('.{0,15}'), 'i') : null;
}

export async function initSelection() {
  if (!dbEnabled()) {
    try { customRoles = JSON.parse(fs.readFileSync(CUSTOM_FILE, 'utf8')); } catch { customRoles = []; }
    registerCustom();
    return;
  }
  const v = await getKv('selection');
  dbSelection = v ? JSON.parse(v) : [];
  const c = await getKv('customRoles');
  customRoles = c ? JSON.parse(c) : [];
  registerCustom();
}

export function loadSelection() {
  if (dbEnabled()) return dbSelection.filter((k) => JOB_CATEGORIES[k]);
  try {
    const parsed = JSON.parse(fs.readFileSync(SELECTION_FILE, 'utf8'));
    return parsed.filter((k) => JOB_CATEGORIES[k]);
  } catch {
    return [];
  }
}

export function saveSelection(categories) {
  const valid = [...new Set(categories)].filter((k) => JOB_CATEGORIES[k]);
  if (dbEnabled()) {
    dbSelection = valid;
    setKv('selection', JSON.stringify(valid));
    return valid;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SELECTION_FILE, JSON.stringify(valid));
  return valid;
}

// The same queries grouped by role (each query belongs to the first role that has it), for the agent's live status
export function queryGroups(keys) {
  const seen = new Set();
  const rank = (x) => (x === 'remote' ? 2 : x === 'foreign' ? 1 : 0); // remote first, then foreign
  const ordered = [...keys].sort((a, b) => rank(b) - rank(a));
  return ordered.filter((k) => JOB_CATEGORIES[k]).map((k) => ({
    role: JOB_CATEGORIES[k].label,
    queries: JOB_CATEGORIES[k].queries.filter((q) => (seen.has(q) ? false : (seen.add(q), true))),
  })).filter((g) => g.queries.length);
}

export function selectedQueries() {
  const queries = loadSelection().flatMap((k) => JOB_CATEGORIES[k].queries);
  return [...new Set(queries)];
}

export function registerSearchRoutes(app, authMiddleware) {
  // Public: the website lists the categories and the user's current selection
  app.get('/api/job-categories', (req, res) => {
    res.json({
      categories: Object.entries(JOB_CATEGORIES).map(([key, c]) => ({
        key,
        label: c.label,
        queries: c.queries,
        custom: !!c.custom,
      })),
      selected: loadSelection(),
    });
  });

  // Public like the selection: the user types the job they want, it becomes a role chip
  app.post('/api/job-categories/custom', (req, res) => {
    try {
      const key = addCustomRole(req.body?.label);
      saveSelection([...loadSelection(), key]);
      res.json({ key, selected: loadSelection() });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.delete('/api/job-categories/custom/:key', (req, res) => {
    removeCustomRole(String(req.params.key));
    res.json({ selected: loadSelection() });
  });

  app.put('/api/job-categories/selection', (req, res) => {
    const { selected } = req.body;
    if (!Array.isArray(selected)) return res.status(400).json({ error: 'selected must be an array' });
    res.json({ selected: saveSelection(selected) });
  });

  // Key protected: the extension fetches the queries it should search
  app.get('/api/search-queries', authMiddleware, (req, res) => {
    const queries = selectedQueries();
    res.json({ selected: loadSelection(), count: queries.length, queries, groups: queryGroups(loadSelection()) });
  });
}
