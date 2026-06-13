// Mock data layer for TALYX AI
// Realistic L&D / Talent Management data for prototype demonstration

export type Proficiency = 1 | 2 | 3 | 4 | 5;

export type User = {
  name: string;
  role: string;
  department: string;
  initials: string;
  email: string;
  avatarColor: string;
};

export type Employee = {
  id: string;
  name: string;
  role: string;
  department: string;
  initials: string;
  avatarColor: string;
  performance: number; // 1-3 (low / med / high) — for 9-box
  potential: number;   // 1-3
  retentionRisk: "low" | "medium" | "high";
  readiness: "ready_now" | "ready_1_2" | "ready_3_5" | "not_ready";
  isHiPo: boolean;
  tenure: number; // years
  skillsScore: number; // 0-100
};

export type Competency = {
  id: string;
  name: string;
  category: "Leadership" | "Technical" | "Behavioral" | "Strategic";
  description: string;
  targetLevel: Proficiency;
  currentLevel?: Proficiency;
};

export type CriticalRole = {
  id: string;
  title: string;
  department: string;
  incumbent: string;
  successors: { name: string; readiness: "ready_now" | "ready_1_2" | "ready_3_5"; match: number }[];
  riskLevel: "low" | "medium" | "high" | "critical";
};

export type DevelopmentGoal = {
  id: string;
  competencyName: string;
  currentLevel: Proficiency;
  targetLevel: Proficiency;
  priority: "high" | "medium" | "low";
  method: { experiential: string; social: string; formal: string };
  deadline: string;
  status: "not_started" | "in_progress" | "completed";
  progress: number;
};

// ---- Current user ----
export const currentUser: User = {
  name: "Ibrahim Alwetaid",
  role: "Senior Specialist, L&D",
  department: "People & Culture",
  initials: "IA",
  email: "i.alwetaid@talyx.ai",
  avatarColor: "from-violet-500 to-fuchsia-500",
};

// ---- Dashboard top-line metrics ----
export const orgMetrics = {
  headcount: 1247,
  hipo: 84,
  skillGaps: 156,
  successionReadiness: 68,
  learningCompletion: 82,
  bench: 24,
  criticalRolesAtRisk: 7,
  avgTenure: 4.2,
};

// ---- Chart datasets ----
export const learningCompletionTrend = [
  { month: "Jan", completion: 64, target: 75 },
  { month: "Feb", completion: 68, target: 75 },
  { month: "Mar", completion: 71, target: 75 },
  { month: "Apr", completion: 74, target: 78 },
  { month: "May", completion: 78, target: 78 },
  { month: "Jun", completion: 80, target: 80 },
  { month: "Jul", completion: 82, target: 80 },
];

export const skillCategoryDistribution = [
  { name: "Leadership", value: 32, color: "#7C3AED" },
  { name: "Technical", value: 41, color: "#3B82F6" },
  { name: "Behavioral", value: 18, color: "#10B981" },
  { name: "Strategic", value: 9, color: "#F59E0B" },
];

export const departmentReadiness = [
  { dept: "Technology", ready: 78, gap: 22 },
  { dept: "Finance", ready: 65, gap: 35 },
  { dept: "Operations", ready: 72, gap: 28 },
  { dept: "HR", ready: 81, gap: 19 },
  { dept: "Marketing", ready: 58, gap: 42 },
  { dept: "Strategy", ready: 69, gap: 31 },
];

// ---- 9-Box Grid employees ----
export const employees: Employee[] = [
  { id: "e1", name: "Sara Al-Otaibi", role: "Director, Strategy", department: "Strategy", initials: "SA", avatarColor: "from-violet-500 to-purple-500", performance: 3, potential: 3, retentionRisk: "low", readiness: "ready_now", isHiPo: true, tenure: 6.4, skillsScore: 92 },
  { id: "e2", name: "Khalid Mansour", role: "Senior Manager, Tech", department: "Technology", initials: "KM", avatarColor: "from-blue-500 to-cyan-500", performance: 3, potential: 2, retentionRisk: "medium", readiness: "ready_1_2", isHiPo: false, tenure: 4.2, skillsScore: 84 },
  { id: "e3", name: "Layla Hassan", role: "VP, Operations", department: "Operations", initials: "LH", avatarColor: "from-pink-500 to-rose-500", performance: 3, potential: 3, retentionRisk: "low", readiness: "ready_now", isHiPo: true, tenure: 8.1, skillsScore: 95 },
  { id: "e4", name: "Mohammed Al-Saud", role: "Lead Engineer", department: "Technology", initials: "MA", avatarColor: "from-emerald-500 to-teal-500", performance: 2, potential: 3, retentionRisk: "high", readiness: "ready_3_5", isHiPo: true, tenure: 2.8, skillsScore: 78 },
  { id: "e5", name: "Noura Alhammadi", role: "Finance Manager", department: "Finance", initials: "NA", avatarColor: "from-amber-500 to-orange-500", performance: 2, potential: 2, retentionRisk: "low", readiness: "ready_1_2", isHiPo: false, tenure: 5.1, skillsScore: 76 },
  { id: "e6", name: "Yousef Al-Harbi", role: "HR Business Partner", department: "HR", initials: "YH", avatarColor: "from-indigo-500 to-violet-500", performance: 3, potential: 2, retentionRisk: "low", readiness: "ready_1_2", isHiPo: false, tenure: 3.7, skillsScore: 81 },
  { id: "e7", name: "Reem Al-Qahtani", role: "Marketing Lead", department: "Marketing", initials: "RQ", avatarColor: "from-fuchsia-500 to-pink-500", performance: 2, potential: 3, retentionRisk: "medium", readiness: "ready_3_5", isHiPo: true, tenure: 1.9, skillsScore: 73 },
  { id: "e8", name: "Abdulaziz Bin Salman", role: "Sr. Analyst", department: "Strategy", initials: "AB", avatarColor: "from-cyan-500 to-blue-500", performance: 1, potential: 2, retentionRisk: "low", readiness: "not_ready", isHiPo: false, tenure: 1.2, skillsScore: 62 },
  { id: "e9", name: "Hala Al-Zahrani", role: "Product Manager", department: "Technology", initials: "HZ", avatarColor: "from-rose-500 to-red-500", performance: 3, potential: 3, retentionRisk: "medium", readiness: "ready_now", isHiPo: true, tenure: 3.4, skillsScore: 88 },
  { id: "e10", name: "Omar Al-Faisal", role: "Operations Lead", department: "Operations", initials: "OF", avatarColor: "from-teal-500 to-emerald-500", performance: 2, potential: 1, retentionRisk: "low", readiness: "ready_1_2", isHiPo: false, tenure: 7.2, skillsScore: 70 },
  { id: "e11", name: "Fatima Al-Anazi", role: "L&D Specialist", department: "HR", initials: "FA", avatarColor: "from-purple-500 to-violet-500", performance: 1, potential: 3, retentionRisk: "high", readiness: "ready_3_5", isHiPo: true, tenure: 1.5, skillsScore: 68 },
  { id: "e12", name: "Tariq Al-Shahri", role: "Compliance Officer", department: "Finance", initials: "TS", avatarColor: "from-blue-500 to-indigo-500", performance: 1, potential: 1, retentionRisk: "low", readiness: "not_ready", isHiPo: false, tenure: 9.8, skillsScore: 58 },
];

// ---- Critical roles ----
export const criticalRoles: CriticalRole[] = [
  {
    id: "cr1",
    title: "Chief Operating Officer",
    department: "Executive",
    incumbent: "Yasmin Al-Jarallah",
    successors: [
      { name: "Layla Hassan", readiness: "ready_now", match: 92 },
      { name: "Khalid Mansour", readiness: "ready_1_2", match: 78 },
      { name: "Omar Al-Faisal", readiness: "ready_3_5", match: 64 },
    ],
    riskLevel: "low",
  },
  {
    id: "cr2",
    title: "Chief Technology Officer",
    department: "Technology",
    incumbent: "Bandar Al-Saud",
    successors: [
      { name: "Hala Al-Zahrani", readiness: "ready_1_2", match: 84 },
      { name: "Mohammed Al-Saud", readiness: "ready_3_5", match: 71 },
    ],
    riskLevel: "medium",
  },
  {
    id: "cr3",
    title: "VP, People & Culture",
    department: "HR",
    incumbent: "Norah Al-Mutairi",
    successors: [
      { name: "Yousef Al-Harbi", readiness: "ready_1_2", match: 81 },
    ],
    riskLevel: "high",
  },
  {
    id: "cr4",
    title: "Director, Digital Transformation",
    department: "Strategy",
    incumbent: "Vacant",
    successors: [
      { name: "Sara Al-Otaibi", readiness: "ready_now", match: 88 },
    ],
    riskLevel: "critical",
  },
];

// ---- Competency library ----
export const competencyLibrary: Competency[] = [
  { id: "c1", name: "Strategic Workforce Planning", category: "Strategic", description: "Aligning talent capacity with long-term organizational objectives.", targetLevel: 4 },
  { id: "c2", name: "Learning Program Design", category: "Technical", description: "Applying ADDIE, 70:20:10, and Kirkpatrick to design effective programs.", targetLevel: 5 },
  { id: "c3", name: "Stakeholder Management", category: "Behavioral", description: "Building trust and influence across senior business stakeholders.", targetLevel: 4 },
  { id: "c4", name: "Data-Driven Decision Making", category: "Technical", description: "Using L&D analytics and ROI frameworks to guide investment.", targetLevel: 4 },
  { id: "c5", name: "Coaching & Mentoring", category: "Behavioral", description: "Applying GROW, OSKAR, and CLEAR models to develop others.", targetLevel: 4 },
  { id: "c6", name: "Change Leadership", category: "Leadership", description: "Driving adoption of new ways of working across teams.", targetLevel: 4 },
  { id: "c7", name: "AI in Learning", category: "Technical", description: "Integrating AI tools and personalization into learning ecosystems.", targetLevel: 4 },
  { id: "c8", name: "Vendor & Budget Management", category: "Strategic", description: "Sourcing, negotiating, and governing external learning partners.", targetLevel: 3 },
];

// ---- IDP ----
export const activeIDP: DevelopmentGoal[] = [
  { id: "g1", competencyName: "Data-Driven Decision Making", currentLevel: 2, targetLevel: 4, priority: "high", method: { experiential: "Lead the L&D dashboard redesign for Q2 reporting.", social: "Bi-weekly mentoring with Head of People Analytics.", formal: "CIPD module on people analytics fundamentals." }, deadline: "Aug 30, 2026", status: "in_progress", progress: 45 },
  { id: "g2", competencyName: "AI in Learning", currentLevel: 3, targetLevel: 4, priority: "high", method: { experiential: "Pilot an AI-powered onboarding assistant for new hires.", social: "Join the regional L&D AI community of practice.", formal: "Anthropic Academy: Applied AI for HR." }, deadline: "Jul 15, 2026", status: "in_progress", progress: 60 },
  { id: "g3", competencyName: "Stakeholder Management", currentLevel: 3, targetLevel: 4, priority: "medium", method: { experiential: "Co-lead the Vision 2030 capability roadmap.", social: "Shadow Director of HR in committee meetings.", formal: "Influencing Without Authority workshop." }, deadline: "Oct 10, 2026", status: "not_started", progress: 0 },
  { id: "g4", competencyName: "Coaching & Mentoring", currentLevel: 3, targetLevel: 4, priority: "medium", method: { experiential: "Coach two early-career talents in Graduate Programme.", social: "Peer coaching circle with three L&D colleagues.", formal: "ICF-aligned coaching foundations workshop." }, deadline: "Sep 20, 2026", status: "in_progress", progress: 25 },
];

// ---- Talent pools ----
export const talentPools = [
  { id: "tp1", name: "Future Leaders", description: "Top 5% identified for leadership track", count: 24, growth: "+12%", color: "violet" },
  { id: "tp2", name: "Technical Specialists", description: "Critical tech and engineering depth", count: 38, growth: "+8%", color: "blue" },
  { id: "tp3", name: "Emerging Talent", description: "Early-career high performers", count: 56, growth: "+24%", color: "emerald" },
  { id: "tp4", name: "Critical Retention", description: "Flight risk requiring intervention", count: 19, growth: "-3%", color: "amber" },
];

// ---- AI insights (mock) ----
export const aiInsights = [
  { id: "i1", text: "3 high-potentials show retention risk. Suggested action: stretch assignments + mentor pairing.", priority: "high" },
  { id: "i2", text: "Marketing team has the largest skill gap in 'Data-Driven Decision Making' (-1.8 avg).", priority: "medium" },
  { id: "i3", text: "Director, Digital Transformation role is vacant — successor Sara Al-Otaibi is ready now.", priority: "high" },
];

export const proficiencyLabels: Record<Proficiency, string> = {
  1: "Novice",
  2: "Developing",
  3: "Proficient",
  4: "Advanced",
  5: "Expert",
};

export function calculateGap(current: Proficiency, target: Proficiency): number {
  return Math.max(0, target - current);
}

export function gapPriority(gap: number): "high" | "medium" | "low" {
  if (gap >= 2) return "high";
  if (gap === 1) return "medium";
  return "low";
}

// ---- Derived helpers (replace hardcoded magic numbers) ----
export const readyNowCount = employees.filter((e) => e.readiness === "ready_now").length;
export const atRiskCount = employees.filter((e) => e.retentionRisk !== "low").length;

// ============================================================
// LEARNING DASHBOARD
// ============================================================

export const learningKpis = {
  completionRate: 82,        // %
  learningHours: 14820,      // total hours this cycle
  hoursPerEmployee: 11.9,
  skillsReadiness: 74,       // %
  activeLearners: 1064,
  coursesCompleted: 3271,
};

export const learningHoursTrend = [
  { month: "Jan", hours: 1680, target: 1800 },
  { month: "Feb", hours: 1820, target: 1800 },
  { month: "Mar", hours: 1990, target: 1900 },
  { month: "Apr", hours: 2140, target: 2000 },
  { month: "May", hours: 2280, target: 2100 },
  { month: "Jun", hours: 2410, target: 2200 },
  { month: "Jul", hours: 2500, target: 2300 },
];

export type DeptLearning = {
  dept: string;
  completion: number;   // %
  hours: number;        // avg hours / employee
  readiness: number;    // skills readiness %
  learners: number;
};

export const departmentLearning: DeptLearning[] = [
  { dept: "Technology", completion: 88, hours: 14.2, readiness: 78, learners: 312 },
  { dept: "Finance", completion: 79, hours: 9.8, readiness: 65, learners: 148 },
  { dept: "Operations", completion: 84, hours: 11.5, readiness: 72, learners: 264 },
  { dept: "HR", completion: 91, hours: 13.1, readiness: 81, learners: 86 },
  { dept: "Marketing", completion: 71, hours: 8.4, readiness: 58, learners: 112 },
  { dept: "Strategy", completion: 80, hours: 12.0, readiness: 69, learners: 142 },
];

export type SkillReadinessBand = {
  category: Competency["category"];
  ready: number;       // % at/above target
  developing: number;  // % one level below
  gap: number;         // % two+ below
};

export const skillsReadinessByCategory: SkillReadinessBand[] = [
  { category: "Leadership", ready: 62, developing: 26, gap: 12 },
  { category: "Technical", ready: 74, developing: 18, gap: 8 },
  { category: "Behavioral", ready: 81, developing: 14, gap: 5 },
  { category: "Strategic", ready: 55, developing: 29, gap: 16 },
];

export type Course = {
  id: string;
  title: string;
  category: Competency["category"];
  enrolled: number;
  completion: number; // %
  hours: number;      // duration
  rating: number;     // out of 5
};

export const topCourses: Course[] = [
  { id: "co1", title: "Applied AI for People Teams", category: "Technical", enrolled: 412, completion: 76, hours: 6, rating: 4.8 },
  { id: "co2", title: "Strategic Workforce Planning", category: "Strategic", enrolled: 268, completion: 81, hours: 8, rating: 4.6 },
  { id: "co3", title: "Coaching for Performance (GROW)", category: "Behavioral", enrolled: 354, completion: 88, hours: 5, rating: 4.7 },
  { id: "co4", title: "Leading Through Change", category: "Leadership", enrolled: 221, completion: 69, hours: 7, rating: 4.4 },
  { id: "co5", title: "People Analytics Foundations", category: "Technical", enrolled: 198, completion: 64, hours: 9, rating: 4.5 },
];

// ============================================================
// TALENT REVIEW — calibration sessions
// ============================================================

export type CalibrationSession = {
  id: string;
  name: string;
  scope: string;
  date: string;
  facilitator: string;
  status: "scheduled" | "in_progress" | "completed";
  participants: number;
  calibrated: number;   // employees calibrated
  total: number;        // employees in scope
  agreements: number;   // rating changes agreed
};

export const calibrationSessions: CalibrationSession[] = [
  { id: "cs1", name: "Technology Leadership Review", scope: "Technology · Bands 4–6", date: "Jun 18, 2026", facilitator: "Layla Hassan", status: "scheduled", participants: 6, calibrated: 0, total: 18, agreements: 0 },
  { id: "cs2", name: "Q2 Org-wide Calibration", scope: "All departments · HiPos", date: "Jun 4, 2026", facilitator: "Norah Al-Mutairi", status: "in_progress", participants: 9, calibrated: 11, total: 24, agreements: 4 },
  { id: "cs3", name: "Operations Talent Review", scope: "Operations · Bands 3–5", date: "May 22, 2026", facilitator: "Omar Al-Faisal", status: "completed", participants: 5, calibrated: 16, total: 16, agreements: 7 },
  { id: "cs4", name: "Finance Succession Check", scope: "Finance · Critical roles", date: "May 9, 2026", facilitator: "Noura Alhammadi", status: "completed", participants: 4, calibrated: 9, total: 9, agreements: 3 },
];
