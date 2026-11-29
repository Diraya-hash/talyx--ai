// Demo tenant. Structural data (org chart, positions, competency framework,
// scales) is inserted directly; everything that is a business event
// (reviews, calibration, talent decisions, succession, LNA, IDPs) goes through
// the real services, so the demo carries a genuine audit trail and exercises
// every workflow and permission rule.
//
// The organization is fictional and clearly labelled as demo data.

import { eq, sql } from "drizzle-orm";
import type { DB } from "./client";
import * as s from "./schema";
import { hashPassword } from "@/server/auth/password";
import { contextForUser } from "@/server/auth/session";
import type { Ctx } from "@/server/context";
import * as perf from "@/server/services/performance";
import * as org from "@/server/services/org";
import * as lna from "@/server/services/lna";
import * as talent from "@/server/services/talent";
import * as succ from "@/server/services/succession";
import * as idp from "@/server/services/idp";
import * as learning from "@/server/services/learning";
import * as talentIntel from "@/server/services/talent-intel";

export const DEMO_ORG_SLUG = "demo-holding";

export async function truncateAll(db: DB) {
  const tables = await db.execute<{ tablename: string }>(
    sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
  );
  if (tables.length === 0) return;
  await db.execute(sql.raw(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`));
}

type EmpKey =
  | "ceo" | "vpops" | "opsmgr" | "sup1" | "sup2" | "cto" | "englead" | "pm"
  | "cfo" | "finmgr" | "hrbp" | "stratdir" | "analyst" | "sup3";

const PEOPLE: {
  key: EmpKey; no: string; name: string; nameAr: string; dept: string; pos: string; manager?: EmpKey;
  hire: string; aspiration?: string;
}[] = [
  { key: "ceo", no: "E001", name: "Faisal Al-Rashid", nameAr: "فيصل الراشد", dept: "Executive", pos: "ceo", hire: "2014-03-01" },
  { key: "vpops", no: "E002", name: "Layla Hassan", nameAr: "ليلى حسن", dept: "Operations", pos: "vpops", manager: "ceo", hire: "2017-09-10", aspiration: "Lead the company as Chief Operating Officer within five years." },
  { key: "opsmgr", no: "E003", name: "Khalid Mansour", nameAr: "خالد منصور", dept: "Operations", pos: "opsmgr", manager: "vpops", hire: "2020-02-16", aspiration: "Move into the VP Operations role and lead a multi-site operation." },
  { key: "sup1", no: "E004", name: "Reem Al-Qahtani", nameAr: "ريم القحطاني", dept: "Operations", pos: "opssup", manager: "opsmgr", hire: "2022-06-05", aspiration: "Become an operations manager and build process improvement expertise." },
  { key: "sup2", no: "E005", name: "Omar Al-Dosari", nameAr: "عمر الدوسري", dept: "Operations", pos: "opssup", manager: "opsmgr", hire: "2021-01-20" },
  { key: "sup3", no: "E006", name: "Maha Al-Shehri", nameAr: "مها الشهري", dept: "Operations", pos: "opssup", manager: "opsmgr", hire: "2023-04-02" },
  { key: "cto", no: "E007", name: "Tariq Al-Mutairi", nameAr: "طارق المطيري", dept: "Technology", pos: "cto", manager: "ceo", hire: "2016-11-01" },
  { key: "englead", no: "E008", name: "Mohammed Al-Saud", nameAr: "محمد السعود", dept: "Technology", pos: "englead", manager: "cto", hire: "2021-08-15", aspiration: "Grow into a technology leadership role." },
  { key: "pm", no: "E009", name: "Hala Al-Zahrani", nameAr: "هالة الزهراني", dept: "Technology", pos: "pm", manager: "cto", hire: "2022-01-09", aspiration: "Lead a business unit end to end." },
  { key: "cfo", no: "E010", name: "Abdullah Al-Ghamdi", nameAr: "عبدالله الغامدي", dept: "Finance", pos: "cfo", manager: "ceo", hire: "2015-05-03" },
  { key: "finmgr", no: "E011", name: "Noura Alhammadi", nameAr: "نورة الحمادي", dept: "Finance", pos: "finmgr", manager: "cfo", hire: "2019-10-12", aspiration: "Succeed the CFO." },
  { key: "hrbp", no: "E012", name: "Yousef Al-Harbi", nameAr: "يوسف الحربي", dept: "Human Resources", pos: "hrbp", manager: "ceo", hire: "2020-07-19" },
  { key: "stratdir", no: "E013", name: "Sara Al-Otaibi", nameAr: "سارة العتيبي", dept: "Strategy", pos: "stratdir", manager: "ceo", hire: "2018-02-25", aspiration: "Take on an enterprise-wide executive role." },
  { key: "analyst", no: "E014", name: "Abdulaziz Bin Salman", nameAr: "عبدالعزيز بن سلمان", dept: "Strategy", pos: "analyst", manager: "stratdir", hire: "2024-01-14" },
];

const DEPARTMENTS = [
  ["Executive", "الإدارة التنفيذية"],
  ["Operations", "العمليات"],
  ["Technology", "التقنية"],
  ["Finance", "المالية"],
  ["Human Resources", "الموارد البشرية"],
  ["Strategy", "الاستراتيجية"],
] as const;

const POSITIONS: { key: string; title: string; titleAr: string; dept: string; grade: string; reportsTo?: string }[] = [
  { key: "ceo", title: "Chief Executive Officer", titleAr: "الرئيس التنفيذي", dept: "Executive", grade: "E1" },
  { key: "vpops", title: "VP Operations", titleAr: "نائب الرئيس للعمليات", dept: "Operations", grade: "E2", reportsTo: "ceo" },
  { key: "opsmgr", title: "Operations Manager", titleAr: "مدير العمليات", dept: "Operations", grade: "M2", reportsTo: "vpops" },
  { key: "opssup", title: "Operations Supervisor", titleAr: "مشرف العمليات", dept: "Operations", grade: "M1", reportsTo: "opsmgr" },
  { key: "cto", title: "Chief Technology Officer", titleAr: "الرئيس التنفيذي للتقنية", dept: "Technology", grade: "E2", reportsTo: "ceo" },
  { key: "englead", title: "Lead Engineer", titleAr: "مهندس رئيسي", dept: "Technology", grade: "P3", reportsTo: "cto" },
  { key: "pm", title: "Product Manager", titleAr: "مدير المنتج", dept: "Technology", grade: "P3", reportsTo: "cto" },
  { key: "cfo", title: "Chief Financial Officer", titleAr: "الرئيس التنفيذي للمالية", dept: "Finance", grade: "E2", reportsTo: "ceo" },
  { key: "finmgr", title: "Finance Manager", titleAr: "مدير المالية", dept: "Finance", grade: "M2", reportsTo: "cfo" },
  { key: "hrbp", title: "HR Business Partner", titleAr: "شريك أعمال الموارد البشرية", dept: "Human Resources", grade: "M2", reportsTo: "ceo" },
  { key: "stratdir", title: "Director, Strategy", titleAr: "مدير الاستراتيجية", dept: "Strategy", grade: "E3", reportsTo: "ceo" },
  { key: "analyst", title: "Senior Analyst", titleAr: "محلل أول", dept: "Strategy", grade: "P2", reportsTo: "stratdir" },
];

const COMPETENCIES: { code: string; kind: "competency" | "skill"; category: "leadership" | "technical" | "behavioral" | "strategic" | "functional"; name: string; nameAr: string }[] = [
  { code: "LEAD-PEOPLE", kind: "competency", category: "leadership", name: "People Leadership", nameAr: "قيادة الأفراد" },
  { code: "LEAD-CHANGE", kind: "competency", category: "leadership", name: "Leading Change", nameAr: "قيادة التغيير" },
  { code: "STRAT", kind: "competency", category: "strategic", name: "Strategic Thinking", nameAr: "التفكير الاستراتيجي" },
  { code: "DECIDE", kind: "competency", category: "strategic", name: "Decision Making", nameAr: "اتخاذ القرار" },
  { code: "COMM", kind: "competency", category: "behavioral", name: "Communication", nameAr: "التواصل" },
  { code: "COLLAB", kind: "competency", category: "behavioral", name: "Collaboration", nameAr: "التعاون" },
  { code: "CUST", kind: "competency", category: "behavioral", name: "Customer Focus", nameAr: "التركيز على العميل" },
  { code: "DATA", kind: "skill", category: "technical", name: "Data Analysis", nameAr: "تحليل البيانات" },
  { code: "PROC", kind: "skill", category: "functional", name: "Process Excellence", nameAr: "تميز العمليات" },
  { code: "FIN", kind: "skill", category: "functional", name: "Financial Acumen", nameAr: "الفطنة المالية" },
  { code: "ARCH", kind: "skill", category: "technical", name: "Solution Architecture", nameAr: "هندسة الحلول" },
];

/** Required proficiency (1–5) per position. */
const REQUIREMENTS: Record<string, Record<string, number>> = {
  ceo: { "LEAD-PEOPLE": 5, "LEAD-CHANGE": 5, STRAT: 5, DECIDE: 5, COMM: 5, FIN: 4 },
  vpops: { "LEAD-PEOPLE": 5, "LEAD-CHANGE": 4, STRAT: 4, DECIDE: 4, PROC: 4, FIN: 3 },
  opsmgr: { "LEAD-PEOPLE": 4, PROC: 4, DATA: 3, COMM: 4, DECIDE: 3 },
  opssup: { "LEAD-PEOPLE": 3, PROC: 3, CUST: 4, COMM: 3 },
  cto: { "LEAD-PEOPLE": 4, STRAT: 5, ARCH: 4, DECIDE: 4, "LEAD-CHANGE": 4 },
  englead: { ARCH: 4, DATA: 3, COLLAB: 4, "LEAD-PEOPLE": 3 },
  pm: { CUST: 4, DATA: 4, COMM: 4, STRAT: 3 },
  cfo: { FIN: 5, STRAT: 4, DECIDE: 5, "LEAD-PEOPLE": 4 },
  finmgr: { FIN: 4, DATA: 4, COMM: 3, "LEAD-PEOPLE": 3 },
  hrbp: { COMM: 4, COLLAB: 4, "LEAD-CHANGE": 3, DATA: 3 },
  stratdir: { STRAT: 5, DECIDE: 4, COMM: 4, "LEAD-PEOPLE": 4 },
  analyst: { DATA: 4, STRAT: 3, COMM: 3 },
};

/**
 * FY2025 manager ratings (1–5): [goal ratings], {competency ratings}.
 * Khalid is the reference case from the product brief: strong results, but a
 * people-leadership gap against both his current role and the VP role.
 */
const FY25: Record<EmpKey, { goals: [number, number]; comps: Record<string, number> }> = {
  ceo: { goals: [4, 4], comps: { "LEAD-PEOPLE": 4, "LEAD-CHANGE": 5, STRAT: 5, DECIDE: 4, COMM: 4, FIN: 4 } },
  vpops: { goals: [4, 5], comps: { "LEAD-PEOPLE": 4, "LEAD-CHANGE": 4, STRAT: 4, DECIDE: 4, PROC: 5, FIN: 3 } },
  opsmgr: { goals: [5, 4], comps: { "LEAD-PEOPLE": 2, PROC: 5, DATA: 4, COMM: 3, DECIDE: 4 } },
  sup1: { goals: [4, 3], comps: { "LEAD-PEOPLE": 3, PROC: 3, CUST: 4, COMM: 4 } },
  sup2: { goals: [2, 2], comps: { "LEAD-PEOPLE": 2, PROC: 2, CUST: 3, COMM: 2 } },
  sup3: { goals: [3, 3], comps: { "LEAD-PEOPLE": 3, PROC: 2, CUST: 4, COMM: 3 } },
  cto: { goals: [4, 3], comps: { "LEAD-PEOPLE": 3, STRAT: 4, ARCH: 5, DECIDE: 4, "LEAD-CHANGE": 3 } },
  englead: { goals: [5, 4], comps: { ARCH: 5, DATA: 4, COLLAB: 3, "LEAD-PEOPLE": 2 } },
  pm: { goals: [5, 4], comps: { CUST: 5, DATA: 4, COMM: 4, STRAT: 4 } },
  cfo: { goals: [4, 4], comps: { FIN: 5, STRAT: 4, DECIDE: 4, "LEAD-PEOPLE": 4 } },
  finmgr: { goals: [5, 5], comps: { FIN: 4, DATA: 5, COMM: 4, "LEAD-PEOPLE": 3 } },
  hrbp: { goals: [4, 4], comps: { COMM: 4, COLLAB: 5, "LEAD-CHANGE": 3, DATA: 3 } },
  stratdir: { goals: [4, 4], comps: { STRAT: 5, DECIDE: 4, COMM: 5, "LEAD-PEOPLE": 3 } },
  analyst: { goals: [3, 3], comps: { DATA: 3, STRAT: 2, COMM: 3 } },
};

const CRITERION_EVIDENCE: Record<string, string> = {
  learning_agility: "Took on unfamiliar scope during the year and was productive within weeks.",
  drive: "Sets stretching targets unprompted and follows through under pressure.",
  adaptability: "Handled the 2025 restructuring and site changes with sustained results.",
  enterprise_view: "Frames decisions in terms of cross-functional and company-level impact.",
};

export async function seedDemo(db: DB, opts: { password: string }) {
  const passwordHash = await hashPassword(opts.password);

  // ---------- Structure ----------
  const [o] = await db.insert(s.organizations).values({ name: "Demo Holding Co.", slug: DEMO_ORG_SLUG, isDemo: true }).returning();
  const orgId = o.id;

  const dept: Record<string, string> = {};
  for (const [name, nameAr] of DEPARTMENTS) {
    const [d] = await db.insert(s.departments).values({ orgId, name, nameAr }).returning();
    dept[name] = d.id;
  }
  const pos: Record<string, string> = {};
  for (const p of POSITIONS) {
    const [row] = await db
      .insert(s.positions)
      .values({ orgId, title: p.title, titleAr: p.titleAr, grade: p.grade, departmentId: dept[p.dept], reportsToPositionId: p.reportsTo ? pos[p.reportsTo] : null })
      .returning();
    pos[p.key] = row.id;
  }
  const emp = {} as Record<EmpKey, string>;
  for (const p of PEOPLE) {
    const [row] = await db
      .insert(s.employees)
      .values({
        orgId,
        employeeNo: p.no,
        fullName: p.name,
        fullNameAr: p.nameAr,
        email: `${p.name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "")}@demo.talyx.local`,
        departmentId: dept[p.dept],
        positionId: pos[p.pos],
        managerId: p.manager ? emp[p.manager] : null,
        hireDate: p.hire,
        careerAspiration: p.aspiration ?? null,
      })
      .returning();
    emp[p.key] = row.id;
  }

  // Every employee can sign in. Role follows the org chart: HR → hrbp,
  // people with reports → manager, everyone else → employee.
  const managers = new Set(PEOPLE.map((p) => p.manager).filter(Boolean));
  const userOf = {} as Record<EmpKey, string>;
  const allEmps = await db.select().from(s.employees).where(eq(s.employees.orgId, orgId));
  for (const p of PEOPLE) {
    const e = allEmps.find((x) => x.id === emp[p.key])!;
    const [u] = await db.insert(s.users).values({ email: e.email, passwordHash, displayName: p.name }).returning();
    const role = p.key === "hrbp" ? "hrbp" : managers.has(p.key) ? "manager" : "employee";
    await db.insert(s.memberships).values({ userId: u.id, orgId, role, employeeId: e.id });
    userOf[p.key] = u.id;
  }
  const [adminUser] = await db
    .insert(s.users)
    .values({ email: "admin@demo.talyx.local", passwordHash, displayName: "Platform Administrator" })
    .returning();
  await db.insert(s.memberships).values({ userId: adminUser.id, orgId, role: "admin" });

  const catIds: Record<string, string> = {};
  for (const [i, [type, name, nameAr]] of ([
    ["leadership", "Leadership", "القيادة"],
    ["strategic", "Strategic", "الاستراتيجية"],
    ["behavioral", "Behavioral", "السلوكية"],
    ["technical", "Technical", "التقنية"],
    ["functional", "Functional", "الوظيفية"],
  ] as const).entries()) {
    const [row] = await db.insert(s.competencyCategories).values({ orgId, code: type, name, nameAr, type, sortOrder: i }).returning();
    catIds[type] = row.id;
  }
  await db.insert(s.proficiencyLevels).values(
    ([
      [1, "Awareness", "إلمام"],
      [2, "Developing", "قيد التطوير"],
      [3, "Proficient", "متمكن"],
      [4, "Advanced", "متقدم"],
      [5, "Expert", "خبير"],
    ] as const).map(([level, label, labelAr]) => ({ orgId, level, label, labelAr }))
  );
  await db.insert(s.ratingScales).values({
    orgId,
    name: "Standard 5-point",
    nameAr: "المقياس الخماسي القياسي",
    points: [
      { value: 1, label: "Unsatisfactory", labelAr: "غير مرضٍ" },
      { value: 2, label: "Needs improvement", labelAr: "يحتاج إلى تحسين" },
      { value: 3, label: "Meets expectations", labelAr: "يلبي التوقعات" },
      { value: 4, label: "Exceeds expectations", labelAr: "يتجاوز التوقعات" },
      { value: 5, label: "Outstanding", labelAr: "متميز" },
    ],
  });

  const comp: Record<string, string> = {};
  for (const c of COMPETENCIES) {
    const [row] = await db
      .insert(s.competencies)
      .values({
        orgId,
        ...c,
        categoryId: catIds[c.category],
        levelDescriptors: { "1": "Awareness", "2": "Developing", "3": "Proficient", "4": "Advanced", "5": "Expert / role model" },
      })
      .returning();
    comp[c.code] = row.id;
  }
  for (const [pkey, reqs] of Object.entries(REQUIREMENTS)) {
    await db.insert(s.positionCompetencies).values(
      Object.entries(reqs).map(([code, lvl]) => ({ orgId, positionId: pos[pkey], competencyId: comp[code], requiredLevel: lvl }))
    );
  }

  const programs: Record<string, string> = {};
  for (const [key, title, titleAr, hours, code] of [
    ["lead", "Leading Through Others", "القيادة من خلال الآخرين", 24, "LEAD-PEOPLE"],
    ["lean", "Lean Operations Practitioner", "ممارس العمليات الرشيقة", 32, "PROC"],
    ["data", "Applied Analytics for Managers", "التحليلات التطبيقية للمديرين", 16, "DATA"],
    ["fin", "Finance for Non-Finance Leaders", "المالية لغير الماليين", 12, "FIN"],
  ] as const) {
    const [row] = await db
      .insert(s.learningPrograms)
      .values({ orgId, title, titleAr, durationHours: hours, modality: "blended", provider: "Internal Academy", competencyId: comp[code], targetLevel: 3, programType: "course" })
      .returning();
    programs[key] = row.id;
  }
  const [academy] = await db
    .insert(s.learningPrograms)
    .values({
      orgId,
      title: "Operations Leadership Academy",
      titleAr: "أكاديمية قيادة العمليات",
      description: "Six-month cohort for operations managers preparing for multi-site leadership.",
      programType: "development_program",
      modality: "blended",
      durationHours: 60,
      provider: "Internal Academy",
      competencyId: comp["LEAD-PEOPLE"],
      targetLevel: 4,
      capacity: 12,
    })
    .returning();
  programs.academy = academy.id;
  const activityPlan: Record<string, [string, string, "session" | "module" | "assignment" | "assessment" | "coaching" | "project", number, boolean][]> = {
    lead: [
      ["Delegation and accountability", "التفويض والمساءلة", "session", 8, true],
      ["Coaching conversations", "محادثات التوجيه", "session", 8, true],
      ["Delegation plan with your manager", "خطة التفويض مع المدير", "assignment", 4, true],
      ["Pre/post leadership assessment", "تقييم القيادة القبلي والبعدي", "assessment", 4, true],
    ],
    lean: [
      ["Lean foundations", "أساسيات العمليات الرشيقة", "module", 8, true],
      ["Standard work and visual management", "العمل القياسي والإدارة المرئية", "session", 12, true],
      ["Improvement project on your site", "مشروع تحسين في موقعك", "project", 12, true],
    ],
    data: [
      ["Reading operational data", "قراءة البيانات التشغيلية", "module", 8, true],
      ["Building a capacity model", "بناء نموذج للطاقة الاستيعابية", "assignment", 8, true],
    ],
    fin: [["Budgets and cost drivers", "الموازنات ومحركات التكلفة", "session", 12, true]],
    academy: [
      ["Leading leaders (residential)", "قيادة القادة (حضوري)", "session", 16, true],
      ["Executive coaching (6 sessions)", "التوجيه التنفيذي (٦ جلسات)", "coaching", 9, true],
      ["Cross-site operating review project", "مشروع مراجعة تشغيلية متعددة المواقع", "project", 30, true],
      ["Peer learning circle", "حلقة التعلم بين الأقران", "session", 5, false],
    ],
  };
  for (const [key, list] of Object.entries(activityPlan)) {
    await db.insert(s.learningActivities).values(
      list.map(([title, titleAr, activityType, durationHours, required], i) => ({ orgId, programId: programs[key], title, titleAr, activityType, durationHours, required, sequence: i + 1 }))
    );
  }

  const ctx = async (k: EmpKey | "admin"): Promise<Ctx> => contextForUser(db, k === "admin" ? adminUser.id : userOf[k]);
  const admin = await ctx("admin");
  const hr = await ctx("hrbp");

  await succ.configureReadiness(db, admin, {
    levels: [
      { code: "ready_now", label: "Ready now", labelAr: "جاهز الآن", countsAsReadyNow: true, countsAsCoverage: true },
      { code: "ready_1_2", label: "Ready in 1–2 years", labelAr: "جاهز خلال ١–٢ سنة", countsAsReadyNow: false, countsAsCoverage: true },
      { code: "ready_3_5", label: "Ready in 3–5 years", labelAr: "جاهز خلال ٣–٥ سنوات", countsAsReadyNow: false, countsAsCoverage: true },
      { code: "not_ready", label: "Not yet ready", labelAr: "غير جاهز بعد", countsAsReadyNow: false, countsAsCoverage: false },
    ],
  });
  const levels = Object.fromEntries((await succ.listReadinessLevels(db, hr)).map((l) => [l.code, l.id]));

  await talent.publishFramework(db, hr, {
    name: "TALYX Potential Model v1",
    performanceMediumMin: 3,
    performanceHighMin: 4,
    potentialMediumMin: 3,
    potentialHighMin: 4,
    potentialCriteria: [
      { key: "learning_agility", label: "Learning agility", labelAr: "سرعة التعلم", weight: 0.3 },
      { key: "drive", label: "Drive and ambition", labelAr: "الدافعية والطموح", weight: 0.25 },
      { key: "adaptability", label: "Adaptability", labelAr: "القدرة على التكيف", weight: 0.25 },
      { key: "enterprise_view", label: "Enterprise perspective", labelAr: "المنظور المؤسسي", weight: 0.2 },
    ],
  });
  const pools = {
    leaders: await talent.createPool(db, hr, { name: "Future Leaders", nameAr: "قادة المستقبل", description: "Approved high-performance, high-potential employees prepared for executive roles.", eligibleBoxes: [8, 9] }),
    specialists: await talent.createPool(db, hr, { name: "Critical Specialists", nameAr: "المتخصصون الحرجون", description: "Scarce technical and functional expertise to retain.", eligibleBoxes: [3, 6, 9] }),
    emerging: await talent.createPool(db, hr, { name: "Emerging Talent", nameAr: "المواهب الناشئة", description: "High potential that is still building a performance record.", eligibleBoxes: [4, 7, 8] }),
  };

  // ---------- FY2025: full cycle, closed ----------
  const fy25 = await perf.createCycle(db, hr, { name: "FY2025 Annual Review", periodStart: "2025-01-01", periodEnd: "2025-12-31", goalsWeight: 0.6 });
  await perf.advanceCycle(db, hr, fy25.id); // goal_setting
  const goals25 = await cascadeGoals(db, fy25.id, hr, ctx, dept, emp, "2025");
  await perf.advanceCycle(db, hr, fy25.id); // in_review

  const reviews25 = await perf.listReviews(db, hr, fy25.id);
  const reviewOf = (k: EmpKey) => reviews25.find((r) => r.employeeId === emp[k])!;
  for (const p of PEOPLE) {
    const r = FY25[p.key];
    const g = goals25[p.key];
    const reqs = REQUIREMENTS[PEOPLE.find((x) => x.key === p.key)!.pos];
    const self = await ctx(p.key);
    await perf.submitSelfAssessment(db, self, reviewOf(p.key).id, {
      comment: "Self-assessment for FY2025.",
      goalRatings: g.map((goalId, i) => ({ goalId, rating: Math.min(5, r.goals[i] + (p.key === "sup2" ? 2 : 0)) })),
      competencyRatings: Object.keys(reqs).map((code) => ({ competencyId: comp[code], rating: Math.min(5, (r.comps[code] ?? 3) + 1) })),
    });
    // The CEO has no manager in TALYX: HR records the board's assessment.
    const reviewer = p.manager ? await ctx(p.manager) : hr;
    await perf.submitManagerAssessment(db, reviewer, reviewOf(p.key).id, {
      comment: p.key === "opsmgr"
        ? "Outstanding delivery: throughput and cost targets exceeded. Team engagement dropped and two supervisors escalated decisions he should have delegated."
        : "Manager assessment for FY2025.",
      goalRatings: g.map((goalId, i) => ({ goalId, rating: r.goals[i] })),
      competencyRatings: Object.keys(reqs).map((code) => ({
        competencyId: comp[code],
        rating: r.comps[code] ?? 3,
        comment: p.key === "opsmgr" && code === "LEAD-PEOPLE" ? "Rarely delegates; supervisors report limited coaching and unclear priorities." : null,
      })),
    });
  }
  await perf.advanceCycle(db, hr, fy25.id); // calibration
  await perf.calibrateReview(db, hr, reviewOf("finmgr").id, {
    sessionName: "FY2025 Finance & Strategy calibration",
    toRating: 4.6,
    reason: "Rating moved up: led the ERP finance close project that the goal set under-weighted; agreed by the calibration panel.",
  });
  await perf.calibrateReview(db, hr, reviewOf("analyst").id, {
    sessionName: "FY2025 Finance & Strategy calibration",
    toRating: 3,
    reason: "Rounded to the panel's agreed level; first full year in role, delivery met expectations.",
  });
  for (const p of PEOPLE) await perf.finalizeReview(db, p.key === "hrbp" ? admin : hr, reviewOf(p.key).id);
  await perf.advanceCycle(db, hr, fy25.id); // closed

  // Assessment-centre evidence for the leadership bench.
  for (const [k, code, lvl, ev] of [
    ["opsmgr", "STRAT", 3, "Leadership assessment centre, March 2026: sound operational strategy, limited enterprise view."],
    ["opsmgr", "LEAD-CHANGE", 3, "Leadership assessment centre, March 2026: led the site consolidation change with support."],
    ["opsmgr", "FIN", 3, "Leadership assessment centre, March 2026: comfortable with budgets and cost drivers."],
    ["pm", "LEAD-PEOPLE", 3, "Leadership assessment centre, March 2026: leads cross-functional squads informally."],
    ["pm", "PROC", 3, "Leadership assessment centre, March 2026: introduced delivery cadence for product squads."],
    ["vpops", "STRAT", 4, "Executive assessment, March 2026."],
    ["stratdir", "LEAD-CHANGE", 4, "Executive assessment, March 2026."],
  ] as const) {
    await org.recordCompetencyAssessment(db, hr, emp[k], { competencyId: comp[code], level: lvl, source: "assessment_centre", evidence: ev });
  }

  // ---------- Talent: assessments by line managers, decided by HR ----------
  const talentInputs: [EmpKey, Record<string, number>, "low" | "medium" | "high", "low" | "medium" | "high", string][] = [
    ["opsmgr", { learning_agility: 4, drive: 5, adaptability: 4, enterprise_view: 4 }, "medium", "high", "Consistently exceeds operational targets; learns fast when given new scope; aspires to the VP role. People leadership is the clear development gap."],
    ["sup1", { learning_agility: 4, drive: 4, adaptability: 3, enterprise_view: 3 }, "low", "medium", "Solid first-line supervisor with strong customer focus and growing process skills."],
    ["sup2", { learning_agility: 2, drive: 2, adaptability: 3, enterprise_view: 2 }, "medium", "low", "Below expectations on throughput and quality; needs structured support in the current role."],
    ["englead", { learning_agility: 4, drive: 4, adaptability: 4, enterprise_view: 3 }, "high", "high", "Deep architecture expertise that is hard to replace; strong learning agility; external offers likely."],
    ["pm", { learning_agility: 5, drive: 4, adaptability: 4, enterprise_view: 4 }, "medium", "high", "Exceptional customer and data orientation; operates beyond the role; ready for broader scope."],
    ["finmgr", { learning_agility: 4, drive: 4, adaptability: 4, enterprise_view: 4 }, "low", "high", "Calibrated top performer in finance; strong analytical leadership; natural CFO successor."],
    ["analyst", { learning_agility: 4, drive: 4, adaptability: 4, enterprise_view: 3 }, "low", "low", "First full year; strong learning agility and drive, performance still building."],
    ["vpops", { learning_agility: 4, drive: 4, adaptability: 4, enterprise_view: 5 }, "low", "high", "Proven executive with enterprise view; credible CEO successor in the medium term."],
    ["stratdir", { learning_agility: 4, drive: 4, adaptability: 3, enterprise_view: 5 }, "medium", "high", "Strong strategist with board exposure; people leadership is the development area."],
  ];
  const assessmentOf: Partial<Record<EmpKey, string>> = {};
  for (const [k, ratings, flight, impact, rationale] of talentInputs) {
    const p = PEOPLE.find((x) => x.key === k)!;
    const assessor = await ctx(p.manager!);
    // Evidence per criterion: what the assessor observed, so no rating is undocumented.
    const criteriaEvidence = Object.fromEntries(
      Object.entries(ratings).map(([key, r]) => [key, `${CRITERION_EVIDENCE[key]} Rated ${r}/5 for ${PEOPLE.find((x) => x.key === k)!.name}.`])
    );
    const a = await talent.submitTalentAssessment(db, assessor, { employeeId: emp[k], criteriaRatings: ratings, criteriaEvidence, flightRisk: flight, impactOfLoss: impact, rationale });
    assessmentOf[k] = a.id;
  }
  const reviewSession = await talentIntel.createReviewSession(db, hr, {
    name: "FY2025 Talent Review",
    scheduledFor: "2026-02-10",
    notes: "Organization-wide talent review chaired by the CEO; HR facilitates.",
  });
  await talentIntel.advanceReviewSession(db, hr, reviewSession.id, {});
  for (const k of ["opsmgr", "sup1", "sup2", "englead", "pm", "finmgr", "analyst", "vpops"] as EmpKey[]) {
    await talent.decideTalentAssessment(db, k === "vpops" ? admin : hr, assessmentOf[k]!, { decision: "approved", note: "Reviewed in the FY2025 talent review; inputs and rationale accepted.", sessionId: reviewSession.id });
  }
  // Sara's assessment is left pending so the decision queue is real.

  const layla = await ctx("vpops");
  const khalidPool = await talent.nominateToPool(db, layla, pools.leaders.id, {
    employeeId: emp.opsmgr,
    justification: "Box 9 on the FY2025 assessment; aspires to VP Operations; leadership gap is being addressed through his IDP.",
  });
  await talent.decidePoolMember(db, hr, khalidPool.id, { decision: "approved", note: "Approved in the FY2025 talent review." });
  const tariq = await ctx("cto");
  const engPool = await talent.nominateToPool(db, tariq, pools.specialists.id, {
    employeeId: emp.englead,
    justification: "Sole owner of the platform architecture; high flight risk and high impact of loss.",
  });
  await talent.decidePoolMember(db, hr, engPool.id, { decision: "approved", note: "Approved; retention plan agreed." });
  const hala = await talent.nominateToPool(db, tariq, pools.leaders.id, {
    employeeId: emp.pm,
    justification: "Box 9 with enterprise perspective; candidate for a business-unit leadership track.",
  });
  void hala; // left pending for HR's decision

  // ---------- Succession ----------
  const crit: [string, number, number, number, number, string][] = [
    ["ceo", 5, 5, 3, 5, "Enterprise leadership; board-appointed; long external search."],
    ["vpops", 5, 4, 3, 4, "Runs 60% of headcount and the cost base; scarce multi-site experience."],
    ["cto", 5, 4, 3, 4, "Owns the technology strategy and the platform roadmap."],
    ["cfo", 5, 4, 2, 4, "Regulatory sign-off and capital allocation."],
    ["englead", 4, 5, 4, 4, "Single point of knowledge for the core platform."],
    ["opsmgr", 3, 3, 3, 3, "Important, with internal options in the supervisor bench."],
    ["analyst", 2, 2, 2, 2, "Readily filled from the market."],
  ];
  for (const [k, a, b, c, d, why] of crit) {
    await succ.assessCriticality(db, hr, pos[k], { strategicImpact: a, talentScarcity: b, vacancyRisk: c, timeToFill: d, rationale: why });
  }
  const plan = async (k: string) => succ.createPlan(db, hr, { positionId: pos[k] });
  const plans = { ceo: await plan("ceo"), vpops: await plan("vpops"), cto: await plan("cto"), cfo: await plan("cfo"), englead: await plan("englead") };

  const nominate = async (planKey: keyof typeof plans, k: EmpKey, level: string, evidence: string, approve: boolean) => {
    const n = await succ.nominateSuccessor(db, hr, plans[planKey].id, { employeeId: emp[k], readinessLevelId: levels[level], evidence });
    if (approve) await succ.decideNomination(db, admin, n.id, { decision: "approved", note: "Approved by the talent committee." });
    return n;
  };
  await nominate("ceo", "vpops", "ready_1_2", "Executive assessment 2026 and FY2025 rating 4.3; needs board exposure and finance depth.", true);
  await nominate("ceo", "stratdir", "ready_3_5", "Strong strategic profile; people leadership not yet at executive level.", true);
  const khalidNom = await nominate("vpops", "opsmgr", "ready_1_2", "FY2025 rating 4.2 and box 9; people leadership at 2 against 5 required for VP Operations.", true);
  await nominate("vpops", "pm", "ready_3_5", "Box 9 with enterprise view; no operations line experience yet.", false);
  await nominate("cto", "englead", "ready_3_5", "Technical depth is there; leadership and strategy gaps.", true);
  await nominate("cto", "pm", "ready_1_2", "Product and data leadership; strong stakeholder management.", false);
  await nominate("cfo", "finmgr", "ready_now", "Calibrated top performer; covered the CFO role during his leave in Q3 2025.", true);
  await succ.setEmergencySuccessor(db, hr, plans.ceo.id, { employeeId: emp.vpops, notes: "Interim CEO by board resolution until a permanent appointment." });
  await succ.setEmergencySuccessor(db, hr, plans.cfo.id, { employeeId: emp.finmgr, notes: null });
  await succ.reassessReadiness(db, hr, khalidNom.id, {
    readinessLevelId: levels.ready_1_2,
    evidence: "Re-assessed after the March 2026 assessment centre: strategy and change at 3; people leadership still the critical gap.",
  });

  // ---------- Career paths and mobility history ----------
  for (const [from, to, years] of [
    ["opssup", "opsmgr", 3],
    ["opsmgr", "vpops", 4],
    ["vpops", "ceo", 5],
    ["englead", "cto", 5],
    ["pm", "cto", 5],
    ["finmgr", "cfo", 4],
    ["analyst", "stratdir", 5],
  ] as const) {
    await talentIntel.createCareerPath(db, hr, { fromPositionId: pos[from], toPositionId: pos[to], typicalYears: years });
  }
  // Historical moves predate TALYX; they are loaded as records rather than replayed.
  await db.insert(s.employeeMoves).values([
    { orgId, employeeId: emp.opsmgr, fromPositionId: pos.opssup, toPositionId: pos.opsmgr, moveType: "promotion", effectiveDate: "2023-01-15", notes: "Promoted after leading the Site 2 turnaround.", recordedBy: userOf.hrbp },
    { orgId, employeeId: emp.vpops, fromPositionId: pos.opsmgr, toPositionId: pos.vpops, moveType: "promotion", effectiveDate: "2021-03-01", notes: "Appointed VP Operations.", recordedBy: userOf.hrbp },
    { orgId, employeeId: emp.pm, fromPositionId: pos.englead, toPositionId: pos.pm, moveType: "rotation", effectiveDate: "2026-02-01", notes: "Rotation from engineering into product to broaden business exposure.", recordedBy: userOf.hrbp },
  ]);

  // ---------- LNA: individual (manager-led, HR-approved) ----------
  const ind = await lna.createAnalysis(db, layla, { scope: "individual", title: "Khalid Mansour: readiness for VP Operations", employeeId: emp.opsmgr });
  const indGaps = await lna.generateGaps(db, layla, ind.id);
  const leadGap = indGaps.find((g) => g.competencyId === comp["LEAD-PEOPLE"])!;
  await lna.rateGap(db, layla, leadGap.id, { businessImpact: 5, urgency: 4 });
  await lna.addRootCause(db, layla, leadGap.id, { category: "skill", confidence: 0.7, evidence: "Has never led managers; delegation and coaching skills untested at scale (FY2025 manager comments)." });
  await lna.addRootCause(db, layla, leadGap.id, { category: "behavioral", confidence: 0.45, evidence: "Tends to take over escalations himself under deadline pressure (supervisor feedback)." });
  const stretch = await lna.proposeIntervention(db, layla, leadGap.id, { type: "stretch_assignment", rationale: "Lead the three-site supervisor team for six months with decision rights delegated to supervisors." });
  const coach = await lna.proposeIntervention(db, layla, leadGap.id, { type: "coaching", rationale: "Executive coaching on delegation and coaching conversations, fortnightly for six months." });
  const course = await lna.proposeIntervention(db, layla, leadGap.id, { type: "formal_learning", rationale: "Foundational frameworks for leading through others.", learningProgramId: programs.lead });
  await lna.submitAnalysis(db, layla, ind.id);
  for (const iv of [stretch, coach, course]) await lna.decideIntervention(db, hr, iv.id, { decision: "approved" });
  await lna.approveAnalysis(db, hr, ind.id);
  await lna.carryInterventionToIdp(db, layla, stretch.id, { startDate: "2026-01-15", dueDate: "2026-07-15", successCriteria: "Supervisors resolve 80% of escalations without him; team engagement back to 70%+." });
  await lna.carryInterventionToIdp(db, layla, coach.id, { startDate: "2026-01-15", dueDate: "2027-01-31", successCriteria: "Coach and manager observe delegation in three consecutive monthly reviews." });
  await lna.carryInterventionToIdp(db, layla, course.id, { startDate: "2026-02-01", dueDate: "2026-03-31", successCriteria: "Programme completed and a delegation plan agreed with the VP." });

  // ---------- LNA: departmental (HR-led), left in review ----------
  const opsLna = await lna.createAnalysis(db, hr, {
    scope: "departmental",
    title: "Operations FY2026 learning needs",
    departmentId: dept.Operations,
    strategicContext: "Margin target of 18% and a 15-point customer-satisfaction lift require consistent process discipline across sites.",
  });
  const opsGaps = await lna.generateGaps(db, hr, opsLna.id);
  const procGap = opsGaps.find((g) => g.competencyId === comp.PROC);
  if (procGap) {
    await lna.rateGap(db, hr, procGap.id, { businessImpact: 4, urgency: 4 });
    await lna.addRootCause(db, hr, procGap.id, { category: "process", confidence: 0.65, evidence: "Each site runs a different shift hand-over procedure; no standard work exists (site audits, 2026)." });
    await lna.addRootCause(db, hr, procGap.id, { category: "skill", confidence: 0.35, evidence: "Two of three supervisors have no lean training." });
    await lna.proposeIntervention(db, hr, procGap.id, { type: "process_improvement", rationale: "Design and roll out standard work for shift hand-over across all sites." });
    await lna.proposeIntervention(db, hr, procGap.id, { type: "formal_learning", rationale: "Lean practitioner certification for supervisors once standard work exists.", learningProgramId: programs.lean });
  }
  await lna.addGap(db, hr, opsLna.id, {
    gapType: "future_capability",
    source: "strategic_plan",
    description: "Data-driven capacity planning: sites will move to demand-forecast staffing in 2027.",
    competencyId: comp.DATA,
    affectedHeadcount: 5,
    businessImpact: 4,
    urgency: 3,
    evidenceNote: "FY2026–2028 operations strategy, workstream 3.",
  });
  await lna.submitAnalysis(db, hr, opsLna.id);

  // ---------- IDP: Khalid's plan built from LNA + succession, approved ----------
  const khalid = await ctx("opsmgr");
  const plansK = await idp.listIdps(db, khalid, emp.opsmgr);
  const kIdp = plansK[0];
  await idp.addObjective(db, layla, kIdp.id, {
    title: "Build strategic thinking to level 4 for VP Operations",
    competencyId: comp.STRAT,
    source: "succession",
    sourceRef: khalidNom.id,
    currentLevel: 3,
    targetLevel: 4,
  });
  const full = await idp.getIdp(db, layla, kIdp.id);
  const stratObj = full.objectives.find((o) => o.competencyId === comp.STRAT)!;
  await idp.addAction(db, layla, kIdp.id, {
    objectiveId: stratObj.id,
    title: "Shadow the VP in the FY2027 operating plan",
    description: "Co-author the operations section of the FY2027 strategic plan with the VP.",
    method: "on_the_job_project",
    startDate: "2026-09-01",
    dueDate: "2026-12-15",
    successCriteria: "Operations plan section accepted by the executive committee.",
  });
  await idp.addAction(db, layla, kIdp.id, {
    objectiveId: stratObj.id,
    title: "Mentoring with the Director, Strategy",
    description: "Monthly mentoring on enterprise strategy and trade-offs.",
    method: "mentoring",
    ownerEmployeeId: emp.stratdir,
    startDate: "2026-03-01",
    dueDate: "2026-12-31",
    successCriteria: "Mentor confirms independent framing of two strategic options papers.",
  });
  await idp.addMilestone(db, khalid, kIdp.id, { title: "Mid-point review with VP Operations", dueDate: "2026-07-31" });
  await idp.submitIdp(db, khalid, kIdp.id);
  await idp.approveIdp(db, layla, kIdp.id);
  const approved = await idp.getIdp(db, khalid, kIdp.id);
  const actions = approved.objectives.flatMap((o) => o.actions);
  // The IDP's formal-learning action is delivered through a real enrollment;
  // completing its activities completes the action with evidence.
  const course2 = actions.find((a) => a.method === "formal_learning")!;
  const leadEnrollment = await learning.enroll(db, layla, { employeeId: emp.opsmgr, programId: programs.lead, source: "idp", devActionId: course2.id, dueDate: "2026-03-31" });
  for (const a of (await learning.listEnrollments(db, khalid, emp.opsmgr)).find((x) => x.id === leadEnrollment.id)!.activities) {
    await learning.completeActivity(db, khalid, leadEnrollment.id, { activityId: a.id, score: a.activityType === "assessment" ? 81 : null });
  }
  await learning.evaluate(db, khalid, leadEnrollment.id, { level: 1, rating: 4, comment: "Practical; the delegation plan exercise was the most useful part." });
  await learning.evaluate(db, hr, leadEnrollment.id, { level: 2, preScore: 52, postScore: 81 });
  await learning.evaluate(db, layla, leadEnrollment.id, { level: 3, rating: 4, competencyLevel: 3, comment: "Delegates weekly site reviews to supervisors and coaches rather than taking over escalations." });
  const stretch2 = actions.find((a) => a.method === "stretch_assignment")!;
  await idp.updateAction(db, khalid, stretch2.id, { status: "in_progress", progress: 60 });
  const coach2 = actions.find((a) => a.method === "coaching")!;
  await idp.updateAction(db, khalid, coach2.id, { status: "in_progress", progress: 45 });
  await idp.addIdpFeedback(db, layla, kIdp.id, { body: "Delegation is visibly improving: two supervisors now run the weekly site reviews." });

  // ---------- FY2026: live cycle in review ----------
  const fy26 = await perf.createCycle(db, hr, { name: "FY2026 Annual Review", periodStart: "2026-01-01", periodEnd: "2026-12-31", goalsWeight: 0.6 });
  await perf.advanceCycle(db, hr, fy26.id);
  const goals26 = await cascadeGoals(db, fy26.id, hr, ctx, dept, emp, "2026");
  await perf.advanceCycle(db, hr, fy26.id); // in_review
  const reviews26 = await perf.listReviews(db, hr, fy26.id);
  // Khalid and Omar have self-assessed; managers can now complete theirs. Reem has not started.
  for (const k of ["opsmgr", "sup2", "englead"] as EmpKey[]) {
    const reqs = REQUIREMENTS[PEOPLE.find((x) => x.key === k)!.pos];
    await perf.submitSelfAssessment(db, await ctx(k), reviews26.find((r) => r.employeeId === emp[k])!.id, {
      comment: "FY2026 self-assessment.",
      goalRatings: goals26[k].map((goalId) => ({ goalId, rating: 4 })),
      competencyRatings: Object.keys(reqs).map((code) => ({ competencyId: comp[code], rating: 4 })),
    });
  }

  // Continuous feedback
  const fb: [EmpKey, EmpKey, "recognition" | "constructive" | "request", "shared" | "manager_only", string, string?][] = [
    ["sup1", "opsmgr", "recognition", "shared", "Thank you for backing the new hand-over checklist at Site 2.", undefined],
    ["vpops", "opsmgr", "constructive", "shared", "In the Q2 review you answered for the supervisors three times. Let them present their own numbers.", "LEAD-PEOPLE"],
    ["sup2", "opsmgr", "request", "shared", "Could we agree which decisions I can take without escalating?", "LEAD-PEOPLE"],
    ["opsmgr", "sup1", "recognition", "shared", "Customer complaints at Site 2 down 30% since you introduced the call-back rule.", "CUST"],
    ["vpops", "opsmgr", "constructive", "manager_only", "Discussed with HR: engagement in his team fell 12 points; coaching starts in January.", "LEAD-PEOPLE"],
  ];
  for (const [from, to, type, visibility, body, code] of fb) {
    await perf.giveFeedback(db, await ctx(from), { toEmployeeId: emp[to], type, visibility, body, competencyId: code ? comp[code] : null });
  }

  // Learning across the operations team.
  const khalidMgr = await ctx("opsmgr");
  const maha = await ctx("sup3");
  const mahaLean = await learning.enroll(db, khalidMgr, { employeeId: emp.sup3, programId: programs.lean, source: "manager", dueDate: "2026-09-30" });
  for (const a of (await learning.listEnrollments(db, maha, emp.sup3))[0].activities) await learning.completeActivity(db, maha, mahaLean.id, { activityId: a.id });
  await learning.evaluate(db, maha, mahaLean.id, { level: 1, rating: 5, comment: "The site project made it real." });
  await learning.evaluate(db, khalidMgr, mahaLean.id, { level: 3, rating: 4, competencyLevel: 3, comment: "Runs the Site 3 hand-over with standard work; repeat errors down." });
  const reemCtx = await ctx("sup1");
  const reemLean = await learning.enroll(db, khalidMgr, { employeeId: emp.sup1, programId: programs.lean, source: "manager", dueDate: "2026-12-31" });
  const reemActs = (await learning.listEnrollments(db, reemCtx, emp.sup1))[0].activities;
  await learning.completeActivity(db, reemCtx, reemLean.id, { activityId: reemActs[0].id });
  await learning.enroll(db, khalidMgr, { employeeId: emp.sup2, programId: programs.data, source: "performance", sourceRef: reviewOf("sup2").id, dueDate: "2026-12-31" });
  await learning.enroll(db, hr, { employeeId: emp.opsmgr, programId: programs.academy, source: "succession", sourceRef: khalidNom.id, dueDate: "2027-06-30" });
  await learning.createPath(db, hr, {
    title: "Operations leadership path",
    titleAr: "مسار القيادة في العمليات",
    description: "From first-line supervisor to multi-site operations leader.",
    targetPositionId: pos.opsmgr,
    programIds: [programs.lead, programs.lean, programs.data],
  });

  // Improvement plan for sustained under-performance (FY2025 rating 2).
  const khalidCtx = await ctx("opsmgr");
  await perf.createImprovementPlan(db, khalidCtx, {
    employeeId: emp.sup2,
    reviewId: reviewOf("sup2").id,
    reason: "FY2025 finalized rating of 2: throughput 18% below target and repeated quality escapes on night shift.",
    startDate: "2026-02-01",
    endDate: "2026-05-31",
    objectives: [
      { objective: "Bring night-shift throughput to target", successCriteria: "Weekly throughput at or above 95% of target for 8 consecutive weeks.", supportProvided: "Daily stand-up support from the operations manager for the first month.", dueDate: "2026-05-15" },
      { objective: "Eliminate repeat quality escapes", successCriteria: "Zero repeat defects of the same type for 6 weeks.", supportProvided: "Quality engineer pairing on root-cause analysis.", dueDate: "2026-05-31" },
    ],
  });

  return { orgId, users: { admin: adminUser.id, ...userOf } };
}

/** Org → department → individual goal cascade with KPIs and actuals. */
async function cascadeGoals(
  db: DB,
  cycleId: string,
  hr: Ctx,
  ctx: (k: EmpKey) => Promise<Ctx>,
  dept: Record<string, string>,
  emp: Record<EmpKey, string>,
  year: string
) {
  const og = {
    margin: await perf.createGoal(db, hr, { cycleId, level: "organization", title: `Raise operating margin to ${year === "2025" ? 16 : 18}%`, dueDate: `${year}-12-31` }),
    cx: await perf.createGoal(db, hr, { cycleId, level: "organization", title: "Lift customer satisfaction (CSAT) to 85%", dueDate: `${year}-12-31` }),
    bench: await perf.createGoal(db, hr, { cycleId, level: "organization", title: "Ready-now successor for every critical role", dueDate: `${year}-12-31` }),
  };
  await perf.createKpi(db, hr, { goalId: og.margin.id, name: "Operating margin", unit: "%", baseline: 13, target: year === "2025" ? 16 : 18, frequency: "quarterly" });
  const deptGoal = async (d: string, parent: string, title: string) =>
    perf.createGoal(db, hr, { cycleId, level: "department", departmentId: dept[d], parentGoalId: parent, title, dueDate: `${year}-12-31` });
  const dg = {
    ops: await deptGoal("Operations", og.margin.id, "Cut cost per order by 8% across all sites"),
    opsCx: await deptGoal("Operations", og.cx.id, "Resolve 90% of service requests within SLA"),
    tech: await deptGoal("Technology", og.cx.id, "Ship the customer self-service platform"),
    fin: await deptGoal("Finance", og.margin.id, "Close monthly books in 5 working days"),
    hr: await deptGoal("Human Resources", og.bench.id, "Talent reviews and IDPs for every critical-role successor"),
    strat: await deptGoal("Strategy", og.margin.id, "Portfolio review of all strategic initiatives"),
    exec: await deptGoal("Executive", og.margin.id, "Deliver the annual operating plan"),
  };
  const map: Record<EmpKey, [string, string, string, string]> = {
    ceo: [dg.exec.id, "Deliver the annual operating plan", dg.exec.id, "Board-approved strategy refresh"],
    vpops: [dg.ops.id, "Cost per order down 8%", dg.opsCx.id, "Service SLA at 90%"],
    opsmgr: [dg.ops.id, "Throughput per shift +10% across three sites", dg.opsCx.id, "Site SLA compliance at 92%"],
    sup1: [dg.opsCx.id, "Site 2 complaint resolution within SLA", dg.ops.id, "Reduce overtime hours 15%"],
    sup2: [dg.ops.id, "Night-shift throughput to target", dg.opsCx.id, "Zero repeat quality escapes"],
    sup3: [dg.ops.id, "Site 3 throughput to target", dg.opsCx.id, "Hand-over checklist adoption at 100%"],
    cto: [dg.tech.id, "Self-service platform live", dg.tech.id, "Platform availability 99.9%"],
    englead: [dg.tech.id, "Platform architecture delivered", dg.tech.id, "Mean time to restore under 1 hour"],
    pm: [dg.tech.id, "Self-service adoption at 40% of requests", dg.tech.id, "Product NPS above 40"],
    cfo: [dg.fin.id, "Five-day close", dg.fin.id, "Working capital release of 5%"],
    finmgr: [dg.fin.id, "Five-day close delivered", dg.fin.id, "Budget variance reporting by day 7"],
    hrbp: [dg.hr.id, "Talent reviews for all critical roles", dg.hr.id, "IDP for every successor"],
    stratdir: [dg.strat.id, "Initiative portfolio rationalised", dg.strat.id, "Strategy cascade into scorecards"],
    analyst: [dg.strat.id, "Initiative benefits tracker live", dg.strat.id, "Quarterly portfolio review pack"],
  };
  const result = {} as Record<EmpKey, [string, string]>;
  for (const [k, [p1, t1, p2, t2]] of Object.entries(map) as [EmpKey, [string, string, string, string]][]) {
    const c = await ctx(k);
    // Employees set their own goals; managers/HR may also set them.
    const g1 = await perf.createGoal(db, c, { cycleId, level: "individual", employeeId: emp[k], parentGoalId: p1, title: t1, weight: 60, dueDate: `${year}-12-31` });
    const g2 = await perf.createGoal(db, c, { cycleId, level: "individual", employeeId: emp[k], parentGoalId: p2, title: t2, weight: 40, dueDate: `${year}-12-31` });
    result[k] = [g1.id, g2.id];
  }
  // KPIs with actuals for operations goals.
  const opsKpi = await perf.createKpi(db, await ctx("opsmgr"), { goalId: result.opsmgr[0], name: "Orders per shift", unit: "orders", baseline: 400, target: 440, frequency: "quarterly" });
  const nightKpi = await perf.createKpi(db, await ctx("opsmgr"), { goalId: result.sup2[0], name: "Night-shift orders per shift", unit: "orders", baseline: 380, target: 420, frequency: "quarterly" });
  const csat = await perf.createKpi(db, await ctx("sup1"), { goalId: result.sup1[0], name: "Complaints resolved within SLA", unit: "%", baseline: 70, target: 90, frequency: "quarterly" });
  const q = year === "2025" ? ["2025-01-01", "2025-04-01", "2025-07-01", "2025-10-01"] : ["2026-01-01", "2026-04-01", "2026-07-01"];
  const ends: Record<string, string> = { "01": "03-31", "04": "06-30", "07": "09-30", "10": "12-31" };
  const series: [string, number[], EmpKey][] = [
    [opsKpi.id, year === "2025" ? [410, 425, 446, 452] : [448, 455, 461], "opsmgr"],
    [nightKpi.id, year === "2025" ? [372, 366, 381, 379] : [390, 398, 404], "opsmgr"],
    [csat.id, year === "2025" ? [74, 79, 84, 88] : [87, 89, 91], "sup1"],
  ];
  for (const [kpiId, vals, who] of series) {
    const c = await ctx(who);
    for (const [i, start] of q.entries()) {
      await perf.recordMeasurement(db, c, kpiId, { periodStart: start, periodEnd: `${year}-${ends[start.slice(5, 7)]}`, actual: vals[i] });
    }
  }
  return result;
}
