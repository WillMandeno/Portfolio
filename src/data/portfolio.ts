export type LonLat = [number, number];

export type PlaceId = "auckland" | "waikato" | "sydney" | "stJohns" | "usydCampus" | "stLeonards" | "aucklandCbd" | "otahuhu" | "huayTong" | "tasman" | "worldwide";

export type SceneId = "camperdown" | "stLeonards" | "aucklandCbd" | "otahuhu";

export interface Place {
  name: string;
  coords: LonLat;
  within?: PlaceId;
  detail?: { scene: SceneId; group: string };
  /** For a region between places: no pin of its own, and its callout points at each of these. */
  spans?: PlaceId[];
}

export const places: Record<PlaceId, Place> = {
  auckland: { name: "Auckland", coords: [174.76, -36.85] },
  waikato: { name: "Waikato", coords: [175.28, -37.79] },
  sydney: { name: "Sydney", coords: [151.21, -33.87] },
  stJohns: { name: "Camperdown", coords: [151.181822, -33.887987], within: "sydney", detail: { scene: "camperdown", group: "stJohns" } },
  usydCampus: { name: "Camperdown", coords: [151.187527, -33.888894], within: "sydney", detail: { scene: "camperdown", group: "usyd" } },
  stLeonards: { name: "St Leonards", coords: [151.194362, -33.8231], within: "sydney", detail: { scene: "stLeonards", group: "cAndI" } },
  aucklandCbd: { name: "Auckland CBD", coords: [174.767721, -36.847218], within: "auckland", detail: { scene: "aucklandCbd", group: "m2x" } },
  otahuhu: { name: "Ōtāhuhu", coords: [174.839791, -36.955836], within: "auckland", detail: { scene: "otahuhu", group: "kings" } },
  huayTong: { name: "Huay Tong", coords: [98.98, 19.2] },
  tasman: { name: "Auckland & Sydney", coords: [163.25, -36.25], spans: ["sydney", "auckland"] },
  worldwide: { name: "Worldwide", coords: [97, 5], spans: [] },
};

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export type ViewId = "overview" | "auckland" | "sydney" | "huayTong" | "world";

export const views: Record<ViewId, Bounds> = {
  overview: { west: 147.5, south: -43.5, east: 179, north: -29 },
  auckland: { west: 173.4, south: -38.6, east: 176.4, north: -35.7 },
  sydney: { west: 149.6, south: -35, east: 152.6, north: -32.7 },
  huayTong: { west: 96.5, south: 16.8, east: 101.5, north: 21.4 },
  world: { west: -12, south: -47, east: 180, north: 62 },
};

export const mapDataBounds: Bounds = { west: 85, south: -50, east: 180, north: 36 };

export const viewForPlace: Record<PlaceId, ViewId> = {
  auckland: "auckland",
  waikato: "auckland",
  sydney: "sydney",
  stJohns: "sydney",
  usydCampus: "sydney",
  stLeonards: "sydney",
  aucklandCbd: "auckland",
  otahuhu: "auckland",
  huayTong: "huayTong",
  tasman: "overview",
  worldwide: "world",
};

export interface DetailData {
  origin: LonLat;
  radius: number;
  buildings: { h: number; ring: number[]; group?: string }[];
  roads: number[][];
  green: number[][];
  areas?: Record<string, number[]>;
}

const asDetail = (module: { default: unknown }) => module.default as DetailData;

export const detailScenes: Record<SceneId, () => Promise<DetailData>> = {
  camperdown: () => import("./detail/camperdown.json").then(asDetail),
  stLeonards: () => import("./detail/stLeonards.json").then(asDetail),
  aucklandCbd: () => import("./detail/aucklandCbd.json").then(asDetail),
  otahuhu: () => import("./detail/otahuhu.json").then(asDetail),
};

export interface Route {
  from: PlaceId;
  to: PlaceId;
}

export type SectionId = "experience" | "projects" | "education" | "outside";

export const sections: { id: SectionId; title: string; rolesInRows?: boolean }[] = [
  { id: "experience", title: "Experience", rolesInRows: true },
  { id: "education", title: "Education" },
  { id: "projects", title: "Projects" },
  { id: "outside", title: "Outside of work" },
];

export interface Grade {
  grade: string;
  subject: string;
}

export interface Stat {
  label: string;
  value: string;
  grades?: { caption: string; rows: Grade[] };
}

export interface Photo {
  src: string;
  /** A larger copy for the photo viewer, when one exists. */
  full?: string;
  alt: string;
  width: number;
  height: number;
}

export interface ListEntry {
  title: string;
  detail?: string;
}

export interface Item {
  id: string;
  section: SectionId;
  title: string;
  role?: string;
  when: string;
  current?: boolean;
  place: PlaceId;
  parent?: string;
  summary: string;
  story: string[];
  list?: ListEntry[];
  stat?: Stat;
  link?: { label: string; href: string };
  photos?: Photo[];
  route?: Route;
}

export const items: Item[] = [
  {
    id: "consultant",
    section: "experience",
    title: "Commercial & Infrastructure",
    role: "Undergraduate Innovation and Technology Consultant",
    when: "May 2026 – now",
    current: true,
    place: "stLeonards",
    summary: "Co-leading full-stack software development projects for internal and commercial use.",
    story: [
      "Responsible for making and implementing major architectural decisions across application design, version control, CI/CD, cloud infrastructure, security, DevOps, data management and documentation.",
    ],
  },
  {
    id: "tutor",
    section: "experience",
    title: "St John's College",
    role: "Academic Tutor",
    when: "Aug 2025 – now",
    current: true,
    place: "stJohns",
    summary: "Tutoring STEM and Commerce subjects.",
    story: [],
    list: [
      { title: "INFO1113", detail: "Object Oriented Programming in Java" },
      { title: "ELEC1601", detail: "Introduction to Computer Systems" },
      { title: "BUSS1040", detail: "Economics for Business Decision Making" },
      { title: "BUSS1030", detail: "Accounting for Business Decision Making" },
      { title: "FINC2011", detail: "Corporate Finance I" },
    ],
  },
  {
    id: "m2x",
    section: "experience",
    title: "M2X Group",
    role: "Software Engineer Intern",
    when: "Nov 2024 – Feb 2025",
    place: "aucklandCbd",
    summary: "Delivered two major intern projects across M2X's web codebase.",
    story: [
      "Built and integrated an AI image recognition service invoked via webhooks, with a web interface for client-specific prompt configuration.",
      "Migrated Cloud Run functions from v1 to v2, writing scripts to automate the code changes across webhooks and Pub/Sub services.",
    ],
  },
  {
    id: "landscaping",
    section: "experience",
    title: "Humphrey's Landscaping",
    role: "Labourer",
    when: "Dec 2025 – Feb 2026",
    place: "auckland",
    summary: "Worked as a labourer over the summer holiday.",
    story: [],
  },
  {
    id: "berries",
    section: "experience",
    title: "Berry business",
    role: "With my siblings",
    when: "Summers 2018 – 2023",
    place: "auckland",
    summary: "Ran a profitable business with my siblings.",
    story: ["Six summers importing berries from the Waikato to Auckland and selling them out of our garage."],
    route: { from: "waikato", to: "auckland" },
  },
  {
    id: "mg-capital",
    section: "projects",
    title: "MG Capital",
    role: "Quant research platform and fund",
    when: "Now",
    place: "sydney",
    summary: "A personal investment fund co-run with a friend, backed by a full-stack quant research platform I built from scratch.",
    story: [
      "Four independent factor strategies across the ASX 200 (momentum, mean reversion, quality + value, and FinBERT news sentiment) update automatically each day after market close, and combine into one ranking that guides real capital allocation decisions.",
      "The fund tracker manages real NAV, investor units and holdings, with a public investor portal for outside investors. Next up is a backtesting engine, then an ML layer to learn the factor weights.",
    ],
    link: { label: "Visit the site", href: "https://mg-capital.vercel.app" },
  },
  {
    id: "animation-engine",
    section: "projects",
    title: "Multithreaded animation engine",
    role: "C · systems programming",
    when: "Semester 1, 2026",
    place: "sydney",
    summary: "A 2D animation library in C, and a multithreaded server that builds animations for remote clients.",
    story: [
      "Built for COMP2017, one of my favourite subjects at uni so far. I wrote the library from scratch: canvases, sprites and layered animations. With no garbage collector to fall back on, it taught me to track every allocation carefully and think hard about memory and ownership.",
      "The server was the part I enjoyed most. A pool of worker threads pulls jobs from a mutex-guarded queue, while clients connect over named pipes using a custom RPC protocol I designed. Getting the concurrency right was really challenging but rewarding, and it's what made me want to keep working with systems programming.",
    ],
    link: { label: "Code on GitHub", href: "https://github.com/WillMandeno/animate-engine" },
  },
  {
    id: "sclub",
    section: "projects",
    title: "SClub website",
    role: "Full-stack web app",
    when: "Summer 2025/26",
    place: "sydney",
    summary: "A full-stack web app for the St John's College Student Club, built single-handedly.",
    story: [
      "With a busy social calendar for around 300 students, events were spread across group chats and platforms, so I built one central place where any student could create and manage them.",
      "The requirements evolved as I went. The House President asked for pending events and admin roles, which taught me to respond quickly to feedback and write flexible, maintainable code.",
    ],
    link: { label: "Code on GitHub", href: "https://github.com/WillMandeno/SClubWebsite" },
  },
  {
    id: "inkball",
    section: "projects",
    title: "Inkball",
    role: "Java · object-oriented design",
    when: "Semester 2, 2024",
    place: "sydney",
    summary: "A 2D game in Java, built for INFO1113.",
    story: [
      "The focus was on applying object-oriented paradigms (generics, interfaces, inheritance, abstract classes and lambdas) to design a clean, modular system rather than simply producing a working game.",
      "It strengthened my understanding of writing maintainable, extensible code, while significantly improving my Java.",
    ],
    link: { label: "Code on GitHub", href: "https://github.com/WillMandeno/Inkball" },
  },
  {
    id: "usyd",
    section: "education",
    title: "University of Sydney",
    role: "BE (Hons) / BCom · Software Engineering and Finance",
    when: "2024 – 2028",
    place: "usydCampus",
    summary: "Third year Software Engineering & Finance Student",
    stat: { label: "WAM", value: "88%" },
    story: [],
    list: [
      { title: "Chancellor's Award Scholarship" },
      { title: "Meurer Prize for Excellence in First Year", detail: "2024" },
      { title: "Dean's List for Academic Excellence", detail: "2024 & 2025" },
      { title: "Thomas Lynch Scholarship", detail: "2026" },
      { title: "Dalyell Scholar" },
      { title: "JP Morgan Investment Banking Case Competition", detail: "2025" },
    ],
  },
  {
    id: "st-johns-resident",
    section: "education",
    parent: "usyd",
    title: "St John's College",
    role: "Resident",
    when: "2024 – 2026",
    place: "stJohns",
    summary: "My home for three years: a residential college on the edge of campus.",
    story: [
      "Johns is where I built my network in Sydney and made lifelong friends. College life was rich in culture, from formals to inter-college sport and music competitions, and in 2026 I was on the House Committee as External Affairs Secretary.",
    ],
  },
  {
    id: "kings",
    section: "education",
    title: "King's College",
    role: "Secondary school",
    when: "2019 – 2023",
    place: "otahuhu",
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
    story: [],
    list: [
      { title: "NZQA Scholarships in Calculus & Physics", detail: "2023" },
      { title: "First in Accounting", detail: "2021, 2022 & 2023" },
      { title: "Headmaster's Prize for Service", detail: "2023" },
      { title: "Senior Prefect", detail: "2023" },
      { title: "Head of Culture", detail: "2023" },
      { title: "Deputy Head of House", detail: "2023" },
      { title: "Duke of Edinburgh Bronze, Silver, Gold", detail: "2020 – 2022" },
    ],
  },
  {
    id: "huay-tong",
    section: "outside",
    title: "Volunteer construction worker",
    when: "Jul 2025",
    place: "huayTong",
    summary: "Volunteered with a small group of friends to help build a concrete water tank for the village's farms.",
    story: [
      "Over five days we completed the entire base and one of the two wall layers. With no power tools, it was all by hand: mixing concrete, bending and tying rebar, and preparing formwork in the heat.",
      "Instructions were often brief due to a language barrier, so much of the learning came from watching and working closely alongside a local builder, Takae. Everyone in the village was welcoming and constantly smiling, which made it a grounding and deeply rewarding experience.",
    ],
    photos: [
      { src: "/images/huay-tong/building.webp", alt: "Volunteers tying rebar for the tank walls under a shade cloth", width: 360, height: 480 },
      { src: "/images/huay-tong/tank.webp", alt: "A finished concrete water tank, full of water", width: 360, height: 480 },
      { src: "/images/huay-tong/team.webp", alt: "The volunteer team with locals in front of the village greenhouses", width: 1024, height: 768 },
    ],
  },
  {
    id: "music",
    section: "outside",
    title: "Music",
    role: "Bass, keys and guitar",
    when: "High school – now",
    place: "tasman",
    summary: "Performed and recorded with a number of bands, including in professional studios.",
    story: [
      "Through high school I played in The Expectation, an original band with six songs on Spotify and a songwriting competition win. I also played in a jazz combo, writing our own songs and competing at the Tauranga Youth Jazz Nationals, where we won awards for arranging and musicianship. These days I keep music going with a makeshift home recording studio and the occasional performance.",
    ],
    photos: [
      { src: "/images/music/bass.webp", full: "/images/music/bass-full.webp", alt: "Playing bass on stage under blue lights, in a gold satin shirt", width: 400, height: 601 },
      { src: "/images/music/combo.webp", full: "/images/music/combo-full.webp", alt: "A school jazz combo on stage at a youth jazz competition", width: 1024, height: 621 },
    ],
  },
  {
    id: "outdoors",
    section: "outside",
    title: "Outdoors",
    when: "Ongoing",
    place: "worldwide",
    summary: "Sport and the outdoors are a big part of how I spend my time.",
    story: [
      "I play tennis and regularly train at the gym to stay fit. Back in New Zealand I mountain bike most weekends, and I try to fit a hike into every trip, most recently in Montenegro. I also scuba dive and go fishing whenever I get the chance.",
    ],
    photos: [
      { src: "/images/outdoors/montenegro.webp", full: "/images/outdoors/montenegro-full.webp", alt: "Two hikers on a grassy ridge facing rocky peaks in Montenegro", width: 450, height: 600 },
      { src: "/images/outdoors/biking.webp", full: "/images/outdoors/biking-full.webp", alt: "A black dog on a mountain bike trail through pine forest, seen over the handlebars", width: 450, height: 597 },
      { src: "/images/outdoors/swim.webp", full: "/images/outdoors/swim-full.webp", alt: "Three friends swimming in a turquoise bay below limestone cliffs", width: 450, height: 600 },
      { src: "/images/outdoors/gym.webp", full: "/images/outdoors/gym-full.webp", alt: "A rooftop lap pool at a Sydney gym on a clear morning", width: 450, height: 600 },
    ],
  },
];
