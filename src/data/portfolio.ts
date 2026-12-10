export type LonLat = [number, number];

export type PlaceId = "auckland" | "waikato" | "sydney" | "huayTong";

export const places: Record<PlaceId, { name: string; coords: LonLat }> = {
  auckland: { name: "Auckland", coords: [174.76, -36.85] },
  waikato: { name: "Waikato", coords: [175.28, -37.79] },
  sydney: { name: "Sydney", coords: [151.21, -33.87] },
  huayTong: { name: "Huay Tong", coords: [98.98, 19.2] },
};

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export type ViewId = "overview" | "region" | "auckland" | "sydney" | "huayTong";

export const views: Record<ViewId, Bounds> = {
  overview: { west: 147.5, south: -43.5, east: 179, north: -29 },
  auckland: { west: 173.4, south: -38.6, east: 176.4, north: -35.7 },
  sydney: { west: 149.6, south: -35, east: 152.6, north: -32.7 },
  huayTong: { west: 96.5, south: 16.8, east: 101.5, north: 21.4 },
  region: { west: 96, south: -45, east: 179, north: 23 },
};

export const mapDataBounds: Bounds = { west: 85, south: -50, east: 180, north: 36 };

export const viewForPlace: Record<PlaceId, ViewId> = {
  auckland: "auckland",
  waikato: "auckland",
  sydney: "sydney",
  huayTong: "huayTong",
};

export interface Route {
  from: PlaceId;
  to: PlaceId;
  mode: "flight" | "road";
}

export const flights: Route[] = [
  { from: "auckland", to: "sydney", mode: "flight" },
  { from: "sydney", to: "auckland", mode: "flight" },
  { from: "auckland", to: "sydney", mode: "flight" },
];

export type SectionId = "experience" | "projects" | "education" | "leadership";

export const sections: { id: SectionId; title: string }[] = [
  { id: "experience", title: "Experience" },
  { id: "projects", title: "Projects" },
  { id: "education", title: "Education" },
  { id: "leadership", title: "Leadership & volunteering" },
];

export interface Fact {
  label: string;
  text: string;
}

export interface Grade {
  grade: string;
  subject: string;
}

export interface Stat {
  label: string;
  value: string;
  grades?: { caption: string; rows: Grade[] };
}

export interface Item {
  id: string;
  section: SectionId;
  tier: "headline" | "minor";
  title: string;
  role?: string;
  when: string;
  place: PlaceId;
  summary: string;
  facts: Fact[];
  stat?: Stat;
  link?: { label: string; href: string };
  route?: Route;
}

export const items: Item[] = [
  {
    id: "consultant",
    section: "experience",
    tier: "headline",
    title: "Commercial & Infrastructure",
    role: "Undergraduate Consultant (Technology)",
    when: "May 2026 – now",
    place: "sydney",
    summary: "Co-leading full-stack software development projects for internal and commercial use.",
    facts: [
      { label: "Architecture", text: "Responsible for making and implementing major architectural decisions" },
      {
        label: "Across",
        text: "Application design, version control, CI/CD, cloud infrastructure, security, DevOps, data management and documentation",
      },
    ],
  },
  {
    id: "m2x",
    section: "experience",
    tier: "headline",
    title: "M2X Group",
    role: "Software Engineer Intern",
    when: "Nov 2024 – Feb 2025",
    place: "auckland",
    summary: "Delivered two projects in M2X's production web codebase.",
    facts: [
      { label: "AI image recognition", text: "A service invoked by production webhooks, with a web interface for client-specific prompts" },
      { label: "Cloud Run migration", text: "Scripted the move from v1 to v2 across webhooks and Pub/Sub services" },
    ],
  },
  {
    id: "tutor",
    section: "experience",
    tier: "minor",
    title: "St John's College",
    role: "Academic Tutor",
    when: "Aug 2025 – now",
    place: "sydney",
    summary: "Tutoring a range of university-level subjects.",
    facts: [
      { label: "INFO1113", text: "Object-Oriented Programming in Java" },
      { label: "ELEC1601", text: "Introduction to Computer Systems" },
      { label: "BUSS1040", text: "Economics for Business Decision Making" },
      { label: "BUSS1030", text: "Accounting for Business Decision Making" },
      { label: "FINC2011", text: "Corporate Finance I" },
    ],
  },
  {
    id: "berries",
    section: "experience",
    tier: "minor",
    title: "Berry business",
    role: "With my siblings",
    when: "Summers 2018 – 2023",
    place: "auckland",
    summary: "Ran a profitable business with my siblings.",
    facts: [
      { label: "Source", text: "Berries from the Waikato" },
      { label: "Shop", text: "Sold out of our garage in Auckland" },
      { label: "Run", text: "Six summers in a row" },
    ],
    route: { from: "waikato", to: "auckland", mode: "road" },
  },
  {
    id: "landscaping",
    section: "experience",
    tier: "minor",
    title: "Humphrey's Landscaping",
    role: "Labourer",
    when: "Dec 2025 – Feb 2026",
    place: "auckland",
    summary: "A summer of hard physical work.",
    facts: [{ label: "Work", text: "Labouring through the uni summer break" }],
  },
  {
    id: "mg-capital",
    section: "projects",
    tier: "headline",
    title: "MG Capital",
    role: "Quant research platform and fund",
    when: "Now",
    place: "sydney",
    summary: "Four factor strategies across the ASX 200 guide a real fund I co-run with a friend.",
    facts: [
      { label: "Signals", text: "Momentum, mean reversion, quality + value and FinBERT sentiment, combined into one ranking" },
      { label: "Automation", text: "Runs daily after market close on GitHub Actions" },
      { label: "Fund", text: "Tracks real NAV and investor units, with a public investor portal" },
      { label: "Stack", text: "FastAPI, pandas, Supabase and Vue 3" },
    ],
    link: { label: "Visit the site", href: "https://mg-capital.vercel.app" },
  },
  {
    id: "animation-engine",
    section: "projects",
    tier: "headline",
    title: "Multithreaded animation engine",
    role: "C · systems programming",
    when: "Semester 1, 2026",
    place: "sydney",
    summary: "A thread-pool server that builds animations for remote clients.",
    facts: [
      { label: "Concurrency", text: "Worker threads pull jobs from a mutex-guarded queue" },
      { label: "IPC", text: "Clients connect over named pipes with a custom RPC protocol" },
      { label: "Memory", text: "A 2D animation library with manual memory management" },
    ],
    link: { label: "Code on GitHub", href: "https://github.com/WillMandeno/animate-engine" },
  },
  {
    id: "sclub",
    section: "projects",
    tier: "minor",
    title: "SClub website",
    role: "Full-stack web app",
    when: "Summer 2025/26",
    place: "sydney",
    summary: "An events platform for St John's College, built solo.",
    facts: [
      { label: "Features", text: "Event creation with an admin approval process" },
      { label: "Stack", text: "FastAPI, Postgres, Vue and Docker" },
    ],
    link: { label: "Code on GitHub", href: "https://github.com/WillMandeno/SClubWebsite" },
  },
  {
    id: "inkball",
    section: "projects",
    tier: "minor",
    title: "Inkball",
    role: "Java · object-oriented design",
    when: "Semester 2, 2024",
    place: "sydney",
    summary: "A 2D game built around clean abstractions and interfaces.",
    facts: [
      { label: "Concepts", text: "Generics, interfaces, inheritance and lambdas" },
      { label: "Build", text: "Gradle" },
    ],
    link: { label: "Code on GitHub", href: "https://github.com/WillMandeno/Inkball" },
  },
  {
    id: "usyd",
    section: "education",
    tier: "headline",
    title: "University of Sydney",
    role: "BE (Hons) / BCom · Software Engineering and Finance",
    when: "2024 – 2028",
    place: "sydney",
    summary: "The Chancellor's Award three years running.",
    stat: { label: "WAM", value: "88.36" },
    facts: [
      { label: "Chancellor's Award", text: "2024, 2025 and 2026" },
      { label: "Prizes", text: "Dean's List, Meurer Prize, Thomas Lynch Scholarship" },
      { label: "Program", text: "Dalyell Scholar" },
    ],
  },
  {
    id: "kings",
    section: "education",
    tier: "headline",
    title: "King's College",
    role: "Secondary school",
    when: "2019 – 2023",
    place: "auckland",
    summary: "Cambridge A Levels and NZQA Scholarships.",
    stat: {
      label: "Equivalent ATAR",
      value: "99.95",
      grades: {
        caption: "Cambridge A Levels",
        rows: [
        { grade: "A*", subject: "Mathematics" },
        { grade: "A*", subject: "Physics" },
        { grade: "A*", subject: "Computer Science" },
        { grade: "A*", subject: "Accounting" },
        { grade: "A", subject: "Further Mathematics" },
        ],
      },
    },
    facts: [
      { label: "NZQA Scholarships", text: "Calculus and Physics" },
      { label: "Accounting", text: "First in 2021, 2022 and 2023" },
      { label: "Leadership", text: "Senior Prefect and Head of Culture" },
      { label: "Duke of Edinburgh", text: "Gold Award" },
    ],
  },
  {
    id: "external-affairs",
    section: "leadership",
    tier: "minor",
    title: "St John's College",
    role: "External Affairs Secretary",
    when: "2026",
    place: "sydney",
    summary: "Running the college's careers networking evening and Anzac Day events.",
    facts: [
      { label: "Careers evening", text: "Representatives from every industry speaking and networking with students" },
      { label: "House Committee", text: "Part of large general decisions for the college" },
    ],
  },
  {
    id: "jp-morgan",
    section: "leadership",
    tier: "minor",
    title: "JP Morgan Investment Banking Case Competition",
    role: "With two friends",
    when: "2025",
    place: "sydney",
    summary: "A strategic advisory proposal for Endeavour Group.",
    facts: [
      { label: "Client", text: "Endeavour Group" },
      { label: "Analysis", text: "Financial modelling and valuation" },
    ],
  },
  {
    id: "huay-tong",
    section: "leadership",
    tier: "minor",
    title: "Huay Tong, northern Thailand",
    role: "Volunteer construction",
    when: "Jul 2025",
    place: "huayTong",
    summary: "Helped build a concrete water tank for a rural village's farms.",
    facts: [
      { label: "By hand", text: "No power tools: rebar, formwork and concrete mixed by hand" },
      { label: "Team", text: "Worked alongside a local builder, Takae" },
      { label: "Progress", text: "Finished the base and the first wall layer in five days" },
    ],
    route: { from: "sydney", to: "huayTong", mode: "flight" },
  },
];
