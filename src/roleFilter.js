import { customRegex } from './searchKeywords.js';

// Does a LinkedIn post really hire for one of the roles the person selected? Rules only, no AI.
// The title (first lines) counts most, then how often the role words appear in the whole post. A post that is clearly
// about another job (title says "Data Analyst" while only Frontend is selected) is rejected.
const FIELD = {
  frontend: /front[- ]?end|react(?:\.?js)?\b(?!\s*native)|angular(?:\.?js)?|\bvue(?:\.?js)?\b|next\.?js|nuxt|\bui (?:developer|engineer)|javascript developer|typescript developer|web ui/gi,
  backend: /back[- ]?end|node(?:\.?js)?\b|express\.?js|django|flask|fastapi|spring boot|golang|laravel|\bphp\b|asp\.net|server[- ]side|api developer|ruby on rails/gi,
  fullstack: /full[- ]?stack|\bmern\b|\bmean\b/gi,
  mobile: /react[- ]native|flutter|mobile (?:app )?(?:developer|engineer)|android|\bios\b|swift(?:ui)?|kotlin/gi,
  python: /python|django|flask|fastapi/gi,
  java: /\bjava\b(?!\s*script)|spring boot|\bspring\b|hibernate/gi,
  devops: /devops|\bsre\b|site reliability|kubernetes|terraform|aws (?:cloud )?engineer|cloud engineer|ci\/cd|platform engineer/gi,
  aiml: /machine learning|\bml\b engineer|\bai\b (?:engineer|developer)|\bllm\b|data scien|deep learning|\bnlp\b|generative ai/gi,
  wordpress: /wordpress|shopify|woocommerce|webflow/gi,
  mern: /\bmern\b|mongodb.{0,40}react|react.{0,40}node/gi,
  reactjs: /react(?:\.?js)?\b(?!\s*native)/gi,
  nextjs: /next\.?js/gi,
  nodejs: /node(?:\.?js)?\b/gi,
  angular: /angular(?:\.?js)?/gi,
  vue: /\bvue(?:\.?js)?\b|nuxt/gi,
  javascript: /javascript|typescript|\bjs\b|\bts\b/gi,
  php: /\bphp\b|laravel|symfony/gi,
  dotnet: /\.net\b|dotnet|\bc#|asp\.net/gi,
  golang: /golang|\bgo (?:developer|engineer|backend)/gi,
  android: /android|kotlin/gi,
  ios: /\bios\b|swift(?:ui)?|objective-c/gi,
  data: /data (?:analyst|engineer)|\bsql\b|analytics|\betl\b|bigquery|snowflake|power ?bi|tableau/gi,
  qa: /\bqa\b|quality assurance|software tester|\btest(?:er|ing) (?:engineer|role)|\bsdet\b|automation test/gi,
  uiux: /ui\/?ux|product design|ux design|figma/gi,
  blockchain: /blockchain|web3|solidity|smart contract/gi,
  webdev: /web developer|web development|software engineer|software developer|\bswe\b|\bsde\b|developer/gi,
};
// these describe the terms of the job, not the field: they only count when selected
const TERMS = {
  freelancing: /freelanc|contract(?:or)? (?:developer|basis|role|work)|project[- ]basis|part[- ]time|\bgig\b/gi,
  foreign: /dubai|\buae\b|abu dhabi|saudi|qatar|canada|canadian|toronto|vancouver|japan|tokyo|singapore|australia|sydney|\buk\b|london|germany|netherlands|\busa\b|united states|europe|offshore/gi,
  remote: /\bremote\b|work from home|\bwfh\b/gi,
  internship: /intern(?:ship)?\b|fresher|entry[- ]level|junior|graduate|trainee/gi,
};

// a full stack or MERN post is also a fair match for a frontend or backend person, so it never counts as "another job"
const WEB = new Set(['frontend', 'backend', 'fullstack', 'mern', 'reactjs', 'nextjs', 'nodejs', 'angular', 'vue', 'javascript', 'php', 'dotnet', 'golang', 'python', 'java', 'webdev']);
const SOFT = new Set(['fullstack', 'mern', 'javascript']);

const count = (re, text) => (text.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)) || []).length;
const clean = (t) => String(t || '').replace(/https?:\/\/\S+/g, ' ').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, ' ').replace(/\s+/g, ' ').trim();

// score = title matches (first 350 characters) x3 + matches in the rest (max 6)
const score = (re, head, body) => count(re, head) * 3 + Math.min(6, count(re, body));

export function judgePost(rawText, keys) {
  const text = clean(rawText);
  if (text.length < 40 || !keys.length) return { ok: true, why: '' }; // nothing to read, or no role chosen: no filtering
  const head = text.slice(0, 350);
  const body = text.slice(350);

  let selBest = 0;
  let selName = '';
  for (const k of keys) {
    const re = FIELD[k] || TERMS[k] || customRegex(k);
    if (!re) continue;
    const s = score(re, head, body);
    if (s > selBest) { selBest = s; selName = k; }
  }
  if (selBest < 3) {
    // which other field is the post about? (for a clear message)
    let other = '';
    let otherScore = 0;
    for (const [k, re] of Object.entries(FIELD)) {
      if (k === 'webdev' || keys.includes(k)) continue;
      const s = score(re, head, body);
      if (s > otherScore) { otherScore = s; other = k; }
    }
    return { ok: false, why: other && otherScore >= 3 ? `post is about ${other}, not your selected roles` : 'post does not mention your selected roles' };
  }

  // a selected role appears, but the post may really be about something else (title says another job)
  const web = keys.some((k) => WEB.has(k));
  let otherBest = 0;
  let otherName = '';
  for (const [k, re] of Object.entries(FIELD)) {
    if (k === 'webdev' || keys.includes(k) || (web && SOFT.has(k))) continue;
    const s = score(re, head, body);
    if (s > otherBest) { otherBest = s; otherName = k; }
  }
  if (otherBest >= 6 && otherBest > selBest * 1.5) return { ok: false, why: `post is mainly about ${otherName}, not your selected roles` };
  return { ok: true, why: '', role: selName };
}
