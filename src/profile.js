import fs from 'fs';
import path from 'path';

// The "Satyam" profile: default subject and body written for the current resume. Used by the auto-mailer
// and served to the website, so both always send the same text. AUTO_SUBJECT / AUTO_BODY env can override it.
export const PROFILE = {
  name: 'Satyam Soni',
  email: 'satyam.soni1312@gmail.com',
  subject: 'Application for Full Stack Developer (Next.js, NestJS, React Native) - Satyam Soni',
  body: [
    'Dear Hiring Team,',
    '',
    'I am writing to apply for the Full Stack Developer role at your company. I am a Full Stack Engineer with 2+ years of experience building web and mobile products, backend APIs and AI features with TypeScript, Next.js, React, React Native, NestJS and MySQL, backed by Java (Spring Boot) and Python.',
    '',
    'Most recently I have been building the Golden Sands real estate platform (web, Android and iOS) and an AI-powered multi-company CRM, and I run their production releases with Docker. Before that I built a travel booking platform and a job portal with real-time chat.',
    '',
    'My resume is attached. I can join on 20 days notice and happy to share more details or take a technical round at your convenience.',
    '',
    'Thank you for your time.',
    '',
    'Best regards,',
    'Satyam Soni',
    'Portfolio: https://satyam-soni-video.vercel.app',
    'LinkedIn: https://www.linkedin.com/in/satyam-soni-833873293/',
    'GitHub: https://github.com/satyamsoni853',
  ].join('\n'),
};

// "Application for Full Stack Developer (...) - Name" -> "Application for Full Stack Developer at Acme (...) - Name"
export const subjectAtCompany = (subject, company) =>
  company ? subject.replace(/^(Application for [^(]*?)( \(| - )/, `$1 at ${company}$2`) : subject;

// Same lookup the mailer uses: base64 from env (public repos), else a local file
// Order: RESUME_BASE64 env (an exact copy of the user's own PDF), then a resume file, then one built by the server
// from the master resume data (no setup needed, same one-page ATS layout as the tailored resumes).
let generated = null;
export async function loadResume() {
  const filename = process.env.RESUME_FILENAME || 'Satyam_Soni_Resume.pdf';
  // Since 2026-12-22 the resume that is sent is the one built from the master data (always the current resume, one page ATS).
  // To send an exact PDF of your own instead, set RESUME_PREFER_ENV=true together with RESUME_BASE64 (or the resume file).
  if (process.env.RESUME_PREFER_ENV !== 'true') {
    if (!generated) {
      const { tailorResume, renderPdf } = await import('./tailor/index.js');
      generated = await renderPdf(tailorResume('').content);
    }
    return { filename, buffer: generated };
  }
  // A PDF as base64 is usually too long for one env var (Linux caps one at 128 KB), so a Render Secret File comes first
  const secret = process.env.RESUME_BASE64_FILE || '/etc/secrets/resume_base64.txt';
  const base64 = fs.existsSync(secret) ? fs.readFileSync(secret, 'utf8') : process.env.RESUME_BASE64;
  if (base64) return { filename, buffer: Buffer.from(base64.trim(), 'base64') };
  const file = process.env.RESUME_PATH || path.join(process.cwd(), 'resume', 'resume.pdf');
  if (fs.existsSync(file)) return { filename, buffer: fs.readFileSync(file) };
  if (!generated) {
    const { tailorResume, renderPdf } = await import('./tailor/index.js');
    generated = await renderPdf(tailorResume('').content); // an empty post gives the default full stack layout
  }
  return { filename, buffer: generated };
}

export function registerProfile(app, guard) {
  // Behind the login code (otp.js): the profile text and resume are not public
  app.get('/api/profile/satyam', guard, (req, res) => {
    const subject = process.env.AUTO_SUBJECT || PROFILE.subject;
    const body = process.env.AUTO_BODY ? process.env.AUTO_BODY.replace(/\\n/g, '\n') : PROFILE.body;
    res.json({ name: PROFILE.name, email: PROFILE.email, subject, body });
  });

  app.get('/api/profile/satyam/resume', guard, async (req, res) => {
    const resume = await loadResume();
    if (!resume) return res.status(404).json({ error: 'Resume not configured on the server' });
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${resume.filename}"`);
    res.send(resume.buffer);
  });
}
