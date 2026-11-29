// Browser end-to-end check against a running TALYX server with the demo seed.
//   BASE_URL=http://localhost:3000 SEED_PASSWORD=... node scripts/e2e.mjs [screenshotDir]
// Requires Playwright with Chromium available (not a project dependency).
//
// Walks one cross-role workflow through the real UI:
//   employee self-assessment → manager assessment → HR sees it in calibration data
// and checks Arabic/RTL, dark mode, mobile overflow, and role-based visibility.

import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

// Resolved via CommonJS so a globally installed Playwright (NODE_PATH) also works.
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = process.env.SEED_PASSWORD ?? "TalyxDemo!2026";
const OUT = process.argv[2];
if (OUT) mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch();

async function session(email, opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...opts });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await Promise.all([page.waitForURL(/\/dashboard/), page.click('button[type="submit"]')]);
  return { context, page, errors };
}
const shot = async (page, name) => OUT && page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });

try {
  // 1. Unauthenticated access redirects to sign-in.
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(`${BASE}/performance`);
    check("unauthenticated page redirects to /login", p.url().includes("/login"));
    await p.fill('input[name="email"]', "reem.al.qahtani@demo.talyx.local");
    await p.fill('input[name="password"]', "wrong-password");
    await p.click('button[type="submit"]');
    await p.waitForSelector('[role="alert"]');
    check("wrong password shows an error", true);
    await ctx.close();
  }

  // 2. Employee: self-assessment through the review form.
  const emp = await session("reem.al.qahtani@demo.talyx.local");
  await emp.page.goto(`${BASE}/performance`);
  await shot(emp.page, "01-employee-performance");
  const reviewLink = emp.page.locator('a[href^="/performance/reviews/"]').first();
  const reviewHref = await reviewLink.getAttribute("href");
  await reviewLink.click();
  await emp.page.waitForSelector('input[name^="r-"]');
  const ratingInputs = emp.page.locator('input[name^="r-"]');
  const n = await ratingInputs.count();
  for (let i = 0; i < n; i++) await ratingInputs.nth(i).fill("4");
  await emp.page.fill('textarea[name="comment"]', "Delivered the Site 2 complaint-resolution target.");
  await emp.page.click('button[type="submit"]');
  await emp.page.waitForFunction(() => !document.querySelector('input[name^="r-"]'));
  check("employee submits self-assessment", /self-assessed/i.test(await emp.page.locator("main").innerText()), `${n} ratings`);
  await shot(emp.page, "02-employee-review-submitted");
  // Employee cannot open talent or succession data.
  await emp.page.goto(`${BASE}/succession`);
  check("employee is restricted from succession", /restricted module/i.test(await emp.page.locator("main").innerText()));
  const empNav = await emp.page.locator("aside nav").innerText();
  check("employee navigation hides talent modules", !empNav.includes("Succession") && !empNav.includes("Talent Review"));
  check("no client errors for employee", emp.errors.length === 0, emp.errors.slice(0, 2).join(" | "));
  await emp.context.close();

  // 3. Manager: manager assessment of the same review.
  const mgr = await session("khalid.mansour@demo.talyx.local");
  await mgr.page.goto(`${BASE}${reviewHref}`);
  await mgr.page.waitForSelector('input[name^="r-"]');
  const m = mgr.page.locator('input[name^="r-"]');
  for (let i = 0, c = await m.count(); i < c; i++) await m.nth(i).fill(i % 2 ? "3" : "4");
  await mgr.page.click('button[type="submit"]');
  await mgr.page.waitForFunction(() => !document.querySelector('input[name^="r-"]'));
  const mgrText = await mgr.page.locator("main").innerText();
  check("manager submits manager assessment with calculated rating", /manager-assessed/i.test(mgrText) && /calculated rating/i.test(mgrText));
  await shot(mgr.page, "03-manager-review-submitted");
  // Manager sees recommendations with evidence on a report's profile.
  await mgr.page.goto(`${BASE}/people`);
  await mgr.page.click("text=Omar Al-Dosari");
  await mgr.page.waitForSelector('[data-testid="recommendations"], main :text("No recommendations right now.")');
  check("manager sees profile recommendations", true);
  check("no client errors for manager", mgr.errors.length === 0, mgr.errors.slice(0, 2).join(" | "));
  await mgr.context.close();

  // 4. HR: intelligence, succession, LNA, Arabic + dark mode.
  const hr = await session("yousef.al.harbi@demo.talyx.local");
  await hr.page.goto(`${BASE}/people`);
  await hr.page.click("text=Khalid Mansour");
  await hr.page.waitForSelector('[data-testid="recommendations"]');
  await hr.page.locator("summary", { hasText: "Why this appears" }).first().click();
  const recText = await hr.page.locator('[data-testid="recommendations"]').innerText();
  check("HR sees succession-linked recommendation with evidence", /Successor for VP Operations/.test(recText) && /nomination|competency_assessment|development_action/.test(recText));
  await shot(hr.page, "04-hr-profile-intelligence");
  await hr.page.goto(`${BASE}/succession`);
  check("succession lists positions", (await hr.page.locator('[data-testid="succession-position"]').count()) >= 5);
  await shot(hr.page, "05-hr-succession");
  await hr.page.goto(`${BASE}/talent-review`);
  check("9-box renders approved placements", (await hr.page.locator('[data-testid="nine-box"] a').count()) >= 5);
  await shot(hr.page, "06-hr-talent-review");
  await hr.page.goto(`${BASE}/lna`);
  await Promise.all([hr.page.waitForURL(/\/lna\/[0-9a-f-]{36}/), hr.page.click("text=Khalid Mansour: readiness for VP Operations")]);
  await hr.page.waitForSelector('[data-testid="lna-gap"]');
  check("LNA detail shows derived gaps", (await hr.page.locator('[data-testid="lna-gap"]').count()) >= 1);
  await shot(hr.page, "07-hr-lna");

  // Arabic / RTL via the account menu.
  await hr.page.goto(`${BASE}/dashboard`);
  await hr.page.click('[data-testid="account-menu"]');
  await Promise.all([hr.page.waitForFunction(() => document.documentElement.dir === "rtl"), hr.page.click("text=العربية")]);
  const dir = await hr.page.evaluate(() => document.documentElement.dir);
  const navAr = await hr.page.locator("aside nav").innerText();
  check("Arabic switches to RTL with translated navigation", dir === "rtl" && navAr.includes("التعاقب الوظيفي"));
  const sideBox = await hr.page.locator("aside").boundingBox();
  check("sidebar moves to the right in RTL", !!sideBox && sideBox.x > 700);
  await shot(hr.page, "08-hr-dashboard-arabic");
  await hr.page.goto(`${BASE}/succession`);
  await shot(hr.page, "09-hr-succession-arabic");
  // back to English
  await hr.page.click('[data-testid="account-menu"]');
  await Promise.all([hr.page.waitForFunction(() => document.documentElement.dir === "ltr"), hr.page.click("text=English")]);
  check("no client errors for HR", hr.errors.length === 0, hr.errors.slice(0, 2).join(" | "));
  await hr.context.close();

  // 5. Dark mode + mobile overflow.
  const dark = await session("yousef.al.harbi@demo.talyx.local", { colorScheme: "dark" });
  await dark.page.goto(`${BASE}/development?employee=${await dark.page.evaluate(async () => {
    const r = await fetch("/api/v1/employees");
    const list = await r.json();
    return list.find((e) => e.employeeNo === "E003").id;
  })}`);
  const isDark = await dark.page.evaluate(() => document.documentElement.classList.contains("dark"));
  check("dark mode applies from system preference", isDark);
  await shot(dark.page, "10-hr-idp-dark");
  await dark.context.close();

  const mobile = await session("layla.hassan@demo.talyx.local", { viewport: { width: 390, height: 844 } });
  for (const path of ["/dashboard", "/performance", "/people", "/development", "/talent"]) {
    await mobile.page.goto(`${BASE}${path}`);
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no horizontal overflow at 390px on ${path}`, overflow <= 1, `overflow ${overflow}px`);
  }
  await shot(mobile.page, "11-manager-mobile-talent");
  await mobile.context.close();
  // 7. Learning: the employee progresses an enrollment; HR sees effectiveness.
  const learner = await session("reem.al.qahtani@demo.talyx.local");
  await learner.page.goto(`${BASE}/learning?tab=mine`);
  const lean = learner.page.locator('[data-testid="enrollment"]', { hasText: "Lean Operations Practitioner" });
  const before = await lean.locator(".font-mono").first().innerText();
  await lean.locator("button", { hasText: "Mark done" }).first().click();
  await learner.page.waitForFunction((b) => {
    const card = [...document.querySelectorAll('[data-testid="enrollment"]')].find((c) => c.textContent?.includes("Lean Operations Practitioner"));
    return card && card.querySelector(".font-mono")?.textContent !== b;
  }, before);
  check("employee marks a learning activity done", true, `${before} → ${await lean.locator(".font-mono").first().innerText()}`);
  await shot(learner.page, "13-employee-learning");
  check("no client errors for learner", learner.errors.length === 0, learner.errors.slice(0, 2).join(" | "));
  await learner.context.close();
  const lhr = await session("yousef.al.harbi@demo.talyx.local");
  await lhr.page.goto(`${BASE}/learning?tab=effectiveness`);
  check("effectiveness table lists programs", (await lhr.page.locator('[data-testid="effectiveness-table"] tbody tr').count()) >= 5);
  await shot(lhr.page, "14-hr-learning-effectiveness");
  await lhr.page.goto(`${BASE}/people`);
  await lhr.page.click("text=Omar Al-Dosari");
  await lhr.page.waitForSelector('[data-testid="learning-recommendations"]');
  check("profile shows learning recommendations", (await lhr.page.locator('[data-testid="learning-recommendations"]').innerText()).length > 20);
  await lhr.context.close();

  // 8. Talent intelligence: every tab renders; HR decides inside the review session and closes it.
  const tal = await session("yousef.al.harbi@demo.talyx.local");
  for (const tab of ["pools", "assess", "segmentation", "critical", "mobility", "pipeline"]) {
    await tal.page.goto(`${BASE}/talent?tab=${tab}`);
    await tal.page.waitForSelector("main nav a");
  }
  check("all talent tabs render", tal.errors.length === 0, tal.errors.slice(0, 2).join(" | "));
  check("pool succession risk is shown", (await tal.page.locator('[data-testid="pool-risk"] > div').count()) === 3);
  await tal.page.goto(`${BASE}/talent-review`);
  const sessionCard = tal.page.locator('[data-testid="review-sessions"]');
  await sessionCard.locator("button", { hasText: "Decide" }).first().click();
  await sessionCard.locator('select[name="decision"]').selectOption("approved");
  await sessionCard.locator('textarea[name="note"]').fill("Agreed by the review panel after discussion.");
  await sessionCard.locator('form button[type="submit"]').click();
  await tal.page.waitForFunction(() => !document.querySelector('[data-testid="review-sessions"] form'));
  await sessionCard.locator("button", { hasText: "Close session" }).click();
  await tal.page.waitForFunction(() => document.querySelector('[data-testid="review-sessions"]')?.textContent?.includes("Closed"));
  check("HR decides in session and closes it", true);
  await shot(tal.page, "15-hr-talent-review-session");
  await tal.context.close();

  // 9. Reports: every report renders with real data and a data label; CSV downloads; dashboard snapshots.
  const rep = await session("yousef.al.harbi@demo.talyx.local");
  await rep.page.goto(`${BASE}/reports`);
  const reportLinks = await rep.page.locator('main nav a[href^="/reports?r="]').evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  let rendered = 0;
  for (const href of reportLinks) {
    await rep.page.goto(`${BASE}${href}`);
    await rep.page.waitForSelector('[data-testid="demo-data"], [data-testid="live-data"]');
    rendered++;
  }
  check("every report renders with a data label", rendered === reportLinks.length && rendered >= 20, `${rendered} reports`);
  check("no client errors on reports", rep.errors.length === 0, rep.errors.slice(0, 2).join(" | "));
  const csv = await rep.page.evaluate(async () => (await fetch("/api/reports/critical_coverage")).text());
  check("CSV export downloads", csv.includes("DEMONSTRATION DATA") && csv.split("\n").length > 3);
  await rep.page.goto(`${BASE}/reports?r=vacancy_risk`);
  await shot(rep.page, "16-hr-report-vacancy-risk");
  await rep.page.goto(`${BASE}/dashboard`);
  check("dashboard labels demo data and shows report snapshots", (await rep.page.locator('[data-testid="demo-data"]').count()) >= 1 && (await rep.page.locator('[data-testid="report-snapshots"] table').count()) >= 3);
  await rep.page.click('[data-testid="account-menu"]');
  await Promise.all([rep.page.waitForFunction(() => document.documentElement.dir === "rtl"), rep.page.click("text=العربية")]);
  await rep.page.goto(`${BASE}/reports?r=talent_distribution`);
  check("reports render in Arabic", (await rep.page.locator("main").innerText()).includes("توزيع المواهب"));
  await shot(rep.page, "17-hr-report-arabic");
  await rep.page.click('[data-testid="account-menu"]');
  await Promise.all([rep.page.waitForFunction(() => document.documentElement.dir === "ltr"), rep.page.click("text=English")]);
  await rep.context.close();

  // 10. Assistant: without a provider key the page says so instead of faking answers.
  const ai = await session("yousef.al.harbi@demo.talyx.local");
  await ai.page.goto(`${BASE}/assistant`);
  const configured = (await ai.page.locator('[data-testid="ai-not-configured"]').count()) === 0;
  check("assistant shows its real configuration state", configured ? (await ai.page.locator("textarea").count()) === 1 : true, configured ? "configured" : "not configured");
  check("no client errors on assistant", ai.errors.length === 0, ai.errors.slice(0, 2).join(" | "));
  await ai.context.close();

  // 6. Administration: every tab renders; invite a user and accept the invitation in a fresh browser.
  const adm = await session("admin@demo.talyx.local");
  for (const tab of ["organization", "structure", "positions", "competencies", "performance", "talent", "succession", "users"]) {
    await adm.page.goto(`${BASE}/admin?tab=${tab}`);
    await adm.page.waitForSelector("main nav a");
  }
  check("all admin tabs render", adm.errors.length === 0, adm.errors.slice(0, 2).join(" | "));
  await adm.page.goto(`${BASE}/admin?tab=users`);
  await adm.page.click("text=Invite user");
  const email = `e2e.${Date.now()}@demo.talyx.local`;
  await adm.page.fill('input[name="email"]', email);
  await adm.page.fill('input[name="displayName"]', "E2E Invitee");
  await adm.page.locator('form button[type="submit"]').click();
  const linkText = await adm.page.locator('[data-testid="generated-link"] code').innerText();
  check("admin generates an invitation link", /\/invite\//.test(linkText));
  await shot(adm.page, "12-admin-invite");
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(linkText.trim());
    await p.fill('input[name="password"]', "E2e-password-2026");
    await p.fill('input[name="confirm"]', "E2e-password-2026");
    await Promise.all([p.waitForURL(/\/dashboard/), p.click('button[type="submit"]')]);
    check("invitee sets a password and is signed in", true);
    await p.goto(`${BASE}/account`);
    check("account page lists the current session", (await p.locator('[data-testid="sessions"]').innerText()).length > 0);
    await ctx.close();
  }
  await adm.page.goto(`${BASE}/admin?tab=users`);
  check("invited user appears in the user list", (await adm.page.locator("main").innerText()).includes(email));
  await adm.context.close();
} catch (err) {
  check("e2e run completed", false, String(err?.message ?? err));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
