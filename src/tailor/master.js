// Master resume as data. The tailor only reorders and selects from this, it never adds anything.
// Every sentence below comes from the candidate's real resume. Do not add claims that are not true.

export const MASTER = {
  name: 'Satyam Soni',
  phone: '+91 9696050128',
  email: 'satyamsoni853@gmail.com', // the address on the current resume; mails are still sent from satyam.soni1312@gmail.com
  linkedin: 'linkedin.com/in/satyam-soni-833873293',
  github: 'github.com/satyamsoni853',
  portfolio: 'satyam-soni-video.vercel.app',

  // Summary sentence per role. `default` is the full stack one.
  summaries: {
    default:
      'Full Stack Engineer with 2+ years of experience building web and mobile products, backend APIs and AI features with TypeScript, Next.js, React, React Native, NestJS and MySQL, backed by Java/Spring Boot and Python. Currently shipping real estate, CRM, telehealth and booking platforms from development to production with Docker.',
    frontend:
      'Frontend Developer with 2+ years of experience building responsive, animated web interfaces with React, Next.js and TypeScript, using Tailwind CSS, Redux and Material UI. Has shipped real estate, CRM, telehealth and booking platforms and integrated REST APIs and real-time features, with backend work in NestJS and Spring Boot. Can join on 20 days notice.',
    react:
      'React Developer with 2+ years of experience building web and mobile products with React, Next.js, TypeScript and React Native, using Redux, Tailwind CSS and Material UI. Has integrated REST APIs and real-time features and also works on the backend with NestJS and Spring Boot. Can join on 20 days notice.',
    nextjs:
      'Next.js Developer with 2+ years of experience building fast, responsive web applications with Next.js, React and TypeScript, including server-side rendering, REST API integration and animated interfaces. Also builds backend APIs with NestJS, Prisma and MySQL. Can join on 20 days notice.',
    backend:
      'Backend Developer with 2+ years of experience building REST APIs and AI features with NestJS, Node.js, Java/Spring Boot and Python (FastAPI, Django) on MySQL, PostgreSQL and MongoDB. Runs releases with Docker and nginx and has a frontend background in React and Next.js. Can join on 20 days notice.',
    java:
      'Java Developer with Spring Boot, Spring and Hibernate experience, building REST APIs on MySQL, PostgreSQL and Oracle SQL, alongside 2+ years of full stack work with NestJS, Next.js and React. Can join on 20 days notice.',
    python:
      'Python Developer with FastAPI and Django experience, building REST APIs and LLM-based features on MySQL, PostgreSQL and MongoDB, alongside 2+ years of full stack work with Next.js, React and NestJS. Can join on 20 days notice.',
    node:
      'Node.js Developer with 2+ years of experience building REST APIs with NestJS, Express.js and Prisma on MySQL, PostgreSQL and MongoDB, with a frontend background in React and Next.js for end to end delivery. Can join on 20 days notice.',
    mern:
      'MERN Stack Developer with 2+ years of experience building web applications with MongoDB, Express.js, React and Node.js, along with Next.js, NestJS, TypeScript and REST API integration. Experience with real-time features using WebSockets. Can join on 20 days notice.',
    angular:
      'Full Stack Developer with 2+ years of experience, exposure to AngularJS applications, and React, Next.js and TypeScript on the frontend with NestJS, Spring Boot and Python on the backend. Can join on 20 days notice.',
    freelance:
      'Full Stack Engineer with 2+ years of experience available for project-based and contract work. Has delivered travel booking, real estate, CRM and telehealth products end to end with Next.js, React, React Native, NestJS and MySQL. Can join on 20 days notice.',
    intern:
      'Computer Science graduate (B.Tech, 2025) and Full Stack Engineer with 2+ years of hands-on experience in Next.js, React, React Native, NestJS and Spring Boot, gained in an engineering team and project roles. Can join on 20 days notice.',
    mobile:
      'Mobile App Developer with 2+ years of experience building cross-platform iOS and Android apps with React Native and Expo, backed by Next.js and React on the web and NestJS, Prisma and MySQL APIs on the backend. Can join on 20 days notice.',
    webdev:
      'Software Engineer with 2+ years of experience building web and mobile products end to end with TypeScript, Next.js, React, NestJS and MySQL, backed by Java/Spring Boot and Python. Can join on 20 days notice.',
  },

  // Skill groups in default order. Ids refer to kb.js. Only skills the candidate really has.
  skillGroups: [
    { group: 'Frontend', ids: ['react', 'nextjs', 'angular', 'redux', 'javascript', 'typescript', 'html', 'tailwind', 'css', 'graphql', 'gsap', 'reactnative', 'framer', 'vite'] },
    { group: 'Backend', ids: ['java', 'springboot', 'nodejs', 'express', 'nestjs', 'python', 'fastapi', 'spring', 'rest', 'hibernate', 'django', 'prisma', 'llm', 'flask', 'maven'] },
    { group: 'Databases', ids: ['mysql', 'postgres', 'mongodb', 'oracle', 'sql'] },
    { group: 'Tools and DevOps', ids: ['git', 'docker', 'nginx', 'linux', 'postman', 'figma', 'websockets'] },
    { group: 'UI Libraries', ids: ['mui', 'shadcn', 'chakra', 'daisyui'] },
    { group: 'Mobile and Data', ids: ['reactnative', 'expo', 'android', 'firebase', 'pandas', 'numpy'] },
  ],

  experience: [
    {
      title: 'Assistant Software Engineer (Full Stack)',
      company: 'Kapoor Wealth Partners',
      dates: 'May 2026 - Present',
      bullets: [
        { text: 'Own web, mobile and API features end to end for the Golden Sands platform and company CRMs.', tags: ['nextjs', 'react', 'reactnative', 'nestjs', 'llm'] },
        { text: 'Built GoldenSocial on the Meta Graph API and X API, turning comments, DMs and lead ads into sales leads.', tags: ['rest', 'nodejs', 'typescript'] },
        { text: 'Shipped the BPAro Care telehealth platform and the GoldenBunk booking platform.', tags: ['nextjs', 'nestjs', 'react', 'mysql'] },
        { text: 'Run dev, QA and production releases with Docker, nginx, PM2, migrations, backups and Grafana.', tags: ['docker', 'nginx', 'linux'] },
      ],
    },
    {
      title: 'Next.js Developer',
      company: 'Cloudfire IT Services (Remote)',
      dates: 'Nov 2025 - May 2026',
      bullets: [
        { text: 'Built websites for Sunspots Holidays (a Toronto travel wholesaler) and Ashwini SD Research using Next.js, React and Tailwind CSS.', tags: ['nextjs', 'react', 'tailwind', 'css'] },
        { text: 'Integrated backend APIs to render packages, flights and plans, with responsive layouts across devices.', tags: ['rest', 'responsive', 'javascript'] },
      ],
    },
    {
      title: 'Front-End Developer',
      company: 'Uniisphere Unified Pvt Ltd',
      dates: 'Nov 2024 - Nov 2025',
      bullets: [
        { text: 'Developed dynamic interfaces for the ProPick job platform using Next.js, React.js, Material UI and ShadCN UI.', tags: ['nextjs', 'react', 'mui', 'shadcn', 'responsive', 'css'] },
        { text: 'Built real-time chat and activity updates using WebSockets and integrated multiple REST APIs for authentication, jobs, profiles, posts and notifications.', tags: ['websockets', 'rest', 'javascript'] },
      ],
    },
    {
      title: 'Java Full Stack Developer',
      company: 'JSpider Training Institute',
      dates: 'Apr 2024 - Apr 2025',
      bullets: [
        { text: 'Java Full Stack training with hands-on projects in Java, SQL, Servlets and React.js.', tags: ['java', 'sql', 'react'] },
      ],
    },
  ],

  projects: [
    { name: 'Golden Sands - Real Estate Platform (Web, Android, iOS)', text: 'UAE property search with maps and price-drop alerts, plus GoldenGenie, an AI property assistant (Next.js, NestJS, React Native, Prisma/MySQL, Django).', tags: ['nextjs', 'nestjs', 'reactnative', 'prisma', 'mysql', 'django', 'llm'] },
    { name: 'KWP CRM - AI-powered Multi-company Business CRM', text: 'Leads, deals and per-company roles, an AI assistant that understands English and Hinglish, and a cold mailer with open and click tracking (Next.js, NestJS, Django, Prisma/MySQL).', tags: ['nextjs', 'nestjs', 'django', 'prisma', 'mysql', 'llm'] },
    { name: 'BPAro Care - Telehealth Platform', text: 'Telehealth platform with LiveKit video consultations and LLM-based reading of medical reports.', tags: ['llm', 'websockets', 'nextjs'] },
    { name: 'Ashwinisdresearch', site: 'ashwinisdresearch.com', text: 'Website for a trading education company, built with Next.js, React and Tailwind CSS with responsive layouts.', tags: ['nextjs', 'react', 'tailwind', 'css'] },
    { name: 'SunspotsHolidays', site: 'sunspotsholidays.com', text: 'Full stack travel booking platform to search and book flights, hotels and car rentals, with real-time search, secure authentication and booking management.', tags: ['rest', 'sql', 'websockets', 'nextjs'] },
  ],

  education: {
    degree: 'B.Tech in Computer Science',
    school: 'Kamala Nehru Institute of Physical and Social Sciences',
    dates: '2021 - 2025',
    other: 'Higher Secondary (12th, 2020): Sangam Modern Inter College | Secondary (10th, 2018): Maharishi Vidya Mandir',
  },

  // Short facts the cover note may use, per tag. Kept to what the resume shows.
  noteFacts: {
    default: 'Most recently I have been building the Golden Sands real estate platform (web, Android and iOS) and an AI-powered multi-company CRM, and I run their production releases with Docker.',
    realtime: 'I built real-time chat for a job portal and social platform with WebSockets, and LiveKit video consultations for a telehealth platform.',
    backend: 'Most recently I built NestJS and Prisma/MySQL backends for a real estate platform and a multi-company CRM, with AI features on top, and I run their releases with Docker and nginx.',
    frontend: 'Most recently I built the Next.js and React Native apps of the Golden Sands real estate platform, and before that animated React interfaces for a job portal and travel websites.',
    freelance: 'I have delivered travel booking, real estate, CRM and telehealth products end to end, and I work well on my own and remotely.',
  },
};
