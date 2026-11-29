// TALYX enterprise data model.
//
// Conventions
// - Every business row carries `org_id`: tenant isolation is enforced in the
//   service layer (every query is scoped by the caller's organization) and
//   tested in tests/integration/tenancy.test.ts.
// - Employees and positions are shared entities. No domain keeps its own copy
//   of a person or a role; every domain references `employees.id` /
//   `positions.id`.
// - Assessments are append-only history: a new assessment is a new row, and
//   the "current" one is the latest approved/submitted record.
// - Every state-changing service call writes an `audit_logs` row in the same
//   transaction.

import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const orgId = () =>
  uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const roleEnum = pgEnum("role", ["admin", "hrbp", "manager", "employee"]);
export const employeeStatusEnum = pgEnum("employee_status", ["active", "on_leave", "terminated"]);
export const competencyKindEnum = pgEnum("competency_kind", ["competency", "skill"]);
export const competencyCategoryEnum = pgEnum("competency_category", [
  "leadership",
  "technical",
  "behavioral",
  "strategic",
  "functional",
]);

export const cycleStatusEnum = pgEnum("cycle_status", [
  "draft",
  "goal_setting",
  "in_review",
  "calibration",
  "closed",
]);
export const goalLevelEnum = pgEnum("goal_level", ["organization", "department", "individual"]);
export const goalStatusEnum = pgEnum("goal_status", [
  "draft",
  "active",
  "achieved",
  "partially_achieved",
  "not_achieved",
  "cancelled",
]);
export const kpiDirectionEnum = pgEnum("kpi_direction", ["higher_is_better", "lower_is_better"]);
export const kpiFrequencyEnum = pgEnum("kpi_frequency", ["monthly", "quarterly", "semiannual", "annual"]);
export const reviewStatusEnum = pgEnum("review_status", [
  "not_started",
  "self_submitted",
  "manager_submitted",
  "calibrated",
  "finalized",
]);
export const raterEnum = pgEnum("rater", ["self", "manager"]);
export const ratingSubjectEnum = pgEnum("rating_subject", ["goal", "competency"]);
export const feedbackTypeEnum = pgEnum("feedback_type", ["recognition", "constructive", "request"]);
export const feedbackVisibilityEnum = pgEnum("feedback_visibility", ["shared", "manager_only"]);
export const pipStatusEnum = pgEnum("pip_status", ["draft", "active", "completed_successful", "completed_unsuccessful", "cancelled"]);

export const lnaScopeEnum = pgEnum("lna_scope", ["organizational", "departmental", "individual"]);
export const lnaStatusEnum = pgEnum("lna_status", ["draft", "in_review", "approved", "archived"]);
export const gapTypeEnum = pgEnum("gap_type", [
  "performance",
  "competency",
  "skill",
  "strategic_capability",
  "future_capability",
]);
export const gapSourceEnum = pgEnum("gap_source", [
  "performance_review",
  "competency_assessment",
  "kpi_shortfall",
  "strategic_plan",
  "manager_input",
  "manual",
]);
export const rootCauseEnum = pgEnum("root_cause", [
  "knowledge",
  "skill",
  "behavioral",
  "process",
  "technology",
  "organizational",
  "resource",
]);
export const interventionTypeEnum = pgEnum("intervention_type", [
  "formal_learning",
  "coaching",
  "mentoring",
  "job_rotation",
  "stretch_assignment",
  "process_improvement",
  "technology_enablement",
  "organizational_intervention",
]);
export const decisionStatusEnum = pgEnum("decision_status", ["proposed", "approved", "rejected"]);

export const assessmentStatusEnum = pgEnum("assessment_status", ["draft", "submitted", "approved", "rejected"]);
export const poolMemberStatusEnum = pgEnum("pool_member_status", ["nominated", "approved", "rejected", "removed"]);
export const riskLevelEnum = pgEnum("risk_level", ["low", "medium", "high"]);

export const nominationStatusEnum = pgEnum("nomination_status", ["nominated", "approved", "rejected", "withdrawn"]);

export const idpStatusEnum = pgEnum("idp_status", ["draft", "submitted", "active", "completed", "cancelled"]);
export const idpSourceEnum = pgEnum("idp_source", [
  "performance",
  "competency_gap",
  "skill_gap",
  "career_aspiration",
  "talent_assessment",
  "succession",
  "lna",
  "manual",
]);
export const developmentMethodEnum = pgEnum("development_method", [
  "stretch_assignment",
  "job_rotation",
  "on_the_job_project",
  "coaching",
  "mentoring",
  "peer_learning",
  "formal_learning",
  "certification",
]);
export const actionStatusEnum = pgEnum("action_status", ["not_started", "in_progress", "completed", "blocked", "cancelled"]);

export const approvalStatusEnum = pgEnum("approval_status", ["pending", "approved", "rejected"]);
export const tokenKindEnum = pgEnum("token_kind", ["invite", "password_reset"]);
export const reviewSessionStatusEnum = pgEnum("review_session_status", ["planned", "in_progress", "closed"]);
export const moveTypeEnum = pgEnum("move_type", ["promotion", "lateral", "rotation", "demotion"]);
export const programTypeEnum = pgEnum("program_type", ["course", "workshop", "elearning", "certification", "development_program"]);
export const activityTypeEnum = pgEnum("activity_type", ["session", "module", "assignment", "assessment", "coaching", "project"]);
export const enrollmentStatusEnum = pgEnum("enrollment_status", ["enrolled", "in_progress", "completed", "withdrawn", "failed"]);
export const enrollmentSourceEnum = pgEnum("enrollment_source", ["lna", "idp", "succession", "performance", "manager", "self"]);

// ---------------------------------------------------------------------------
// Foundation: tenancy, identity, organization structure
// ---------------------------------------------------------------------------

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  defaultLocale: text("default_locale").notNull().default("en"),
  /** Demonstration tenant: reports and dashboards label every figure as demo data. */
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  locale: text("locale").notNull().default("en"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: orgId(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => ({ byUser: index("sessions_user_idx").on(t.userId) })
);

/** Single-use invitation and password-reset tokens (only the SHA-256 hash is stored). */
export const userTokens = pgTable(
  "user_tokens",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: orgId(),
    kind: tokenKindEnum("kind").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ byUser: index("user_tokens_user_idx").on(t.userId, t.kind) })
);

/** Sign-in attempts, for rate limiting and lockout. */
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: id(),
    email: text("email").notNull(),
    ip: text("ip"),
    /** SHA-256 of the browser's device cookie, so known devices are not locked out by others' failures. */
    deviceHash: text("device_hash"),
    success: boolean("success").notNull(),
    createdAt: createdAt(),
  },
  (t) => ({
    byEmail: index("login_attempts_email_idx").on(t.email, t.createdAt),
    byEmailDevice: index("login_attempts_email_device_idx").on(t.email, t.deviceHash, t.createdAt),
    byIp: index("login_attempts_ip_idx").on(t.ip, t.createdAt),
  })
);

export const departments = pgTable(
  "departments",
  {
    id: id(),
    orgId: orgId(),
    name: text("name").notNull(),
    nameAr: text("name_ar"),
    parentId: uuid("parent_id").references((): AnyPgColumn => departments.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ orgName: uniqueIndex("departments_org_name_uq").on(t.orgId, t.name) })
);

export const positions = pgTable(
  "positions",
  {
    id: id(),
    orgId: orgId(),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    titleAr: text("title_ar"),
    grade: text("grade"),
    reportsToPositionId: uuid("reports_to_position_id").references((): AnyPgColumn => positions.id, { onDelete: "set null" }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => ({ byOrg: index("positions_org_idx").on(t.orgId) })
);

export const employees = pgTable(
  "employees",
  {
    id: id(),
    orgId: orgId(),
    employeeNo: text("employee_no").notNull(),
    fullName: text("full_name").notNull(),
    fullNameAr: text("full_name_ar"),
    email: text("email").notNull(),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    positionId: uuid("position_id").references(() => positions.id, { onDelete: "set null" }),
    managerId: uuid("manager_id").references((): AnyPgColumn => employees.id, { onDelete: "set null" }),
    hireDate: date("hire_date"),
    status: employeeStatusEnum("status").notNull().default("active"),
    careerAspiration: text("career_aspiration"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    orgNo: uniqueIndex("employees_org_no_uq").on(t.orgId, t.employeeNo),
    orgEmail: uniqueIndex("employees_org_email_uq").on(t.orgId, t.email),
    byManager: index("employees_manager_idx").on(t.managerId),
    byDept: index("employees_dept_idx").on(t.departmentId),
  })
);

/** A user's role within one organization, optionally linked to their employee record. */
export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: orgId(),
    role: roleEnum("role").notNull(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ userOrg: uniqueIndex("memberships_user_org_uq").on(t.userId, t.orgId) })
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    orgId: orgId(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => ({
    byEntity: index("audit_entity_idx").on(t.orgId, t.entityType, t.entityId),
    byTime: index("audit_time_idx").on(t.orgId, t.createdAt),
  })
);

/** Generic approval record for sensitive decisions (talent pool entry, succession, IDP, LNA). */
export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    orgId: orgId(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    status: approvalStatusEnum("status").notNull().default("pending"),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    comment: text("comment"),
    createdAt: createdAt(),
  },
  (t) => ({ byEntity: index("approvals_entity_idx").on(t.orgId, t.entityType, t.entityId) })
);

// ---------------------------------------------------------------------------
// Competency framework (competencies and skills share one model)
// ---------------------------------------------------------------------------

/**
 * Configurable competency categories. Each maps to one built-in category
 * type, which is what the business rules read (e.g. leadership gaps favour
 * experiential development), so custom categories inherit correct behaviour.
 */
export const competencyCategories = pgTable(
  "competency_categories",
  {
    id: id(),
    orgId: orgId(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    nameAr: text("name_ar"),
    type: competencyCategoryEnum("type").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => ({ orgCode: uniqueIndex("competency_categories_org_code_uq").on(t.orgId, t.code) })
);

/** Labels for the five proficiency levels used across assessments and requirements. */
export const proficiencyLevels = pgTable(
  "proficiency_levels",
  {
    id: id(),
    orgId: orgId(),
    level: integer("level").notNull(),
    label: text("label").notNull(),
    labelAr: text("label_ar"),
    description: text("description"),
  },
  (t) => ({ orgLevel: uniqueIndex("proficiency_levels_org_level_uq").on(t.orgId, t.level) })
);

export const competencies = pgTable(
  "competencies",
  {
    id: id(),
    orgId: orgId(),
    code: text("code").notNull(),
    kind: competencyKindEnum("kind").notNull().default("competency"),
    /** Built-in category type, kept in sync with the configured category. */
    category: competencyCategoryEnum("category").notNull(),
    categoryId: uuid("category_id").references(() => competencyCategories.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    nameAr: text("name_ar"),
    description: text("description"),
    /** Behavioural indicator per proficiency level, keyed "1".."5". */
    levelDescriptors: jsonb("level_descriptors").$type<Record<string, string>>(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => ({ orgCode: uniqueIndex("competencies_org_code_uq").on(t.orgId, t.code) })
);

/** Required proficiency per position: the basis of every competency gap. */
export const positionCompetencies = pgTable(
  "position_competencies",
  {
    positionId: uuid("position_id")
      .notNull()
      .references(() => positions.id, { onDelete: "cascade" }),
    competencyId: uuid("competency_id")
      .notNull()
      .references(() => competencies.id, { onDelete: "cascade" }),
    orgId: orgId(),
    requiredLevel: integer("required_level").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.positionId, t.competencyId] }) })
);

/** Append-only proficiency assessments (self, manager, assessment centre, ...). */
export const competencyAssessments = pgTable(
  "competency_assessments",
  {
    id: id(),
    orgId: orgId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    competencyId: uuid("competency_id")
      .notNull()
      .references(() => competencies.id, { onDelete: "cascade" }),
    level: integer("level").notNull(),
    source: text("source").notNull(), // self | manager | assessment_centre | review
    reviewId: uuid("review_id").references(() => performanceReviews.id, { onDelete: "set null" }),
    assessedBy: uuid("assessed_by").references(() => users.id, { onDelete: "set null" }),
    evidence: text("evidence"),
    assessedAt: timestamp("assessed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ byEmp: index("comp_assess_emp_idx").on(t.employeeId, t.competencyId, t.assessedAt) })
);

export const learningPrograms = pgTable("learning_programs", {
  id: id(),
  orgId: orgId(),
  title: text("title").notNull(),
  titleAr: text("title_ar"),
  description: text("description"),
  programType: programTypeEnum("program_type").notNull().default("course"),
  provider: text("provider"),
  modality: text("modality").notNull().default("blended"), // classroom | online | blended | on_the_job
  durationHours: doublePrecision("duration_hours"),
  /** Competency the program develops, and the level a completer should reach. */
  competencyId: uuid("competency_id").references(() => competencies.id, { onDelete: "set null" }),
  targetLevel: integer("target_level"),
  capacity: integer("capacity"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

/** Components of a program (sessions, modules, assignments…); required ones gate completion. */
export const learningActivities = pgTable(
  "learning_activities",
  {
    id: id(),
    orgId: orgId(),
    programId: uuid("program_id")
      .notNull()
      .references(() => learningPrograms.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    titleAr: text("title_ar"),
    activityType: activityTypeEnum("activity_type").notNull(),
    sequence: integer("sequence").notNull(),
    durationHours: doublePrecision("duration_hours"),
    required: boolean("required").notNull().default(true),
  },
  (t) => ({ byProgram: index("learning_activities_program_idx").on(t.programId, t.sequence) })
);

/** Ordered sequence of programs toward a competency or a target position. */
export const learningPaths = pgTable("learning_paths", {
  id: id(),
  orgId: orgId(),
  title: text("title").notNull(),
  titleAr: text("title_ar"),
  description: text("description"),
  competencyId: uuid("competency_id").references(() => competencies.id, { onDelete: "set null" }),
  targetPositionId: uuid("target_position_id").references(() => positions.id, { onDelete: "set null" }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const learningPathItems = pgTable(
  "learning_path_items",
  {
    pathId: uuid("path_id")
      .notNull()
      .references(() => learningPaths.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => learningPrograms.id, { onDelete: "cascade" }),
    orgId: orgId(),
    sequence: integer("sequence").notNull(),
    required: boolean("required").notNull().default(true),
  },
  (t) => ({ pk: primaryKey({ columns: [t.pathId, t.programId] }) })
);

export const enrollments = pgTable(
  "enrollments",
  {
    id: id(),
    orgId: orgId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => learningPrograms.id, { onDelete: "restrict" }),
    pathId: uuid("path_id").references(() => learningPaths.id, { onDelete: "set null" }),
    status: enrollmentStatusEnum("status").notNull().default("enrolled"),
    source: enrollmentSourceEnum("source").notNull(),
    /** Id of the LNA gap / nomination / review / IDP action behind the enrollment. */
    sourceRef: uuid("source_ref"),
    devActionId: uuid("dev_action_id").references((): AnyPgColumn => developmentActions.id, { onDelete: "set null" }),
    dueDate: date("due_date"),
    enrolledBy: uuid("enrolled_by").references(() => users.id, { onDelete: "set null" }),
    /** Proficiency in the program's competency at enrollment (for effectiveness). */
    baselineLevel: integer("baseline_level"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completionNote: text("completion_note"),
    createdAt: createdAt(),
  },
  (t) => ({
    byEmp: index("enrollments_emp_idx").on(t.orgId, t.employeeId),
    byProgram: index("enrollments_program_idx").on(t.programId, t.status),
  })
);

export const activityCompletions = pgTable(
  "activity_completions",
  {
    id: id(),
    orgId: orgId(),
    enrollmentId: uuid("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => learningActivities.id, { onDelete: "cascade" }),
    score: doublePrecision("score"),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ uq: uniqueIndex("activity_completions_uq").on(t.enrollmentId, t.activityId) })
);

/**
 * Training evaluation (Kirkpatrick): 1 reaction (learner), 2 learning
 * (pre/post score), 3 behaviour (manager observation), 4 results (HR, linked
 * to a business measure). One row per level per enrollment; re-evaluating
 * appends a new row so history is kept.
 */
export const trainingEvaluations = pgTable(
  "training_evaluations",
  {
    id: id(),
    orgId: orgId(),
    enrollmentId: uuid("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    level: integer("level").notNull(),
    rating: integer("rating"),
    preScore: doublePrecision("pre_score"),
    postScore: doublePrecision("post_score"),
    comment: text("comment"),
    kpiId: uuid("kpi_id").references(() => kpis.id, { onDelete: "set null" }),
    evaluatedBy: uuid("evaluated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ byEnrollment: index("training_evals_enrollment_idx").on(t.enrollmentId, t.level) })
);

// ---------------------------------------------------------------------------
// Domain A: Performance management
// ---------------------------------------------------------------------------

/** Configurable performance rating scales; each point has a label in both languages. */
export const ratingScales = pgTable("rating_scales", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  nameAr: text("name_ar"),
  points: jsonb("points").$type<RatingPoint[]>().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const reviewCycles = pgTable("review_cycles", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  status: cycleStatusEnum("status").notNull().default("draft"),
  ratingScaleMax: integer("rating_scale_max").notNull().default(5),
  ratingScaleId: uuid("rating_scale_id").references(() => ratingScales.id, { onDelete: "set null" }),
  /** Share of the overall rating that comes from goals; the rest is competencies. */
  goalsWeight: doublePrecision("goals_weight").notNull().default(0.6),
  createdAt: createdAt(),
});

export const goals = pgTable(
  "goals",
  {
    id: id(),
    orgId: orgId(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => reviewCycles.id, { onDelete: "cascade" }),
    level: goalLevelEnum("level").notNull(),
    parentGoalId: uuid("parent_goal_id").references((): AnyPgColumn => goals.id, { onDelete: "set null" }),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }),
    ownerEmployeeId: uuid("owner_employee_id").references(() => employees.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    /** Percent weight of this goal within its owner's goal set (individual goals). */
    weight: doublePrecision("weight").notNull().default(0),
    status: goalStatusEnum("status").notNull().default("active"),
    dueDate: date("due_date"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    byCycle: index("goals_cycle_idx").on(t.orgId, t.cycleId, t.level),
    byParent: index("goals_parent_idx").on(t.parentGoalId),
    byEmp: index("goals_emp_idx").on(t.employeeId),
  })
);

export const kpis = pgTable(
  "kpis",
  {
    id: id(),
    orgId: orgId(),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    unit: text("unit").notNull(),
    direction: kpiDirectionEnum("direction").notNull().default("higher_is_better"),
    baseline: doublePrecision("baseline"),
    target: doublePrecision("target").notNull(),
    ownerEmployeeId: uuid("owner_employee_id").references(() => employees.id, { onDelete: "set null" }),
    frequency: kpiFrequencyEnum("frequency").notNull().default("quarterly"),
    createdAt: createdAt(),
  },
  (t) => ({ byGoal: index("kpis_goal_idx").on(t.goalId) })
);

export const kpiMeasurements = pgTable(
  "kpi_measurements",
  {
    id: id(),
    orgId: orgId(),
    kpiId: uuid("kpi_id")
      .notNull()
      .references(() => kpis.id, { onDelete: "cascade" }),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    actual: doublePrecision("actual").notNull(),
    note: text("note"),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ kpiPeriod: uniqueIndex("kpi_meas_period_uq").on(t.kpiId, t.periodStart) })
);

export const performanceReviews = pgTable(
  "performance_reviews",
  {
    id: id(),
    orgId: orgId(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => reviewCycles.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    reviewerEmployeeId: uuid("reviewer_employee_id").references(() => employees.id, { onDelete: "set null" }),
    status: reviewStatusEnum("status").notNull().default("not_started"),
    selfComment: text("self_comment"),
    managerComment: text("manager_comment"),
    selfSubmittedAt: timestamp("self_submitted_at", { withTimezone: true }),
    managerSubmittedAt: timestamp("manager_submitted_at", { withTimezone: true }),
    /** Weighted rating computed from manager goal + competency ratings. */
    calculatedRating: doublePrecision("calculated_rating"),
    /** Rating after calibration; null until calibrated. */
    finalRating: doublePrecision("final_rating"),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => ({ cycleEmp: uniqueIndex("reviews_cycle_emp_uq").on(t.cycleId, t.employeeId) })
);

export const reviewRatings = pgTable(
  "review_ratings",
  {
    id: id(),
    orgId: orgId(),
    reviewId: uuid("review_id")
      .notNull()
      .references(() => performanceReviews.id, { onDelete: "cascade" }),
    rater: raterEnum("rater").notNull(),
    subject: ratingSubjectEnum("subject").notNull(),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "cascade" }),
    competencyId: uuid("competency_id").references(() => competencies.id, { onDelete: "cascade" }),
    rating: doublePrecision("rating").notNull(),
    comment: text("comment"),
    createdAt: createdAt(),
  },
  (t) => ({ byReview: index("ratings_review_idx").on(t.reviewId, t.rater) })
);

export const calibrationAdjustments = pgTable(
  "calibration_adjustments",
  {
    id: id(),
    orgId: orgId(),
    reviewId: uuid("review_id")
      .notNull()
      .references(() => performanceReviews.id, { onDelete: "cascade" }),
    sessionName: text("session_name").notNull(),
    fromRating: doublePrecision("from_rating"),
    toRating: doublePrecision("to_rating").notNull(),
    reason: text("reason").notNull(),
    adjustedBy: uuid("adjusted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ byReview: index("calib_review_idx").on(t.reviewId) })
);

export const feedback = pgTable(
  "feedback",
  {
    id: id(),
    orgId: orgId(),
    fromEmployeeId: uuid("from_employee_id").references(() => employees.id, { onDelete: "set null" }),
    toEmployeeId: uuid("to_employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    type: feedbackTypeEnum("type").notNull(),
    visibility: feedbackVisibilityEnum("visibility").notNull().default("shared"),
    competencyId: uuid("competency_id").references(() => competencies.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => ({ byTo: index("feedback_to_idx").on(t.toEmployeeId, t.createdAt) })
);

export const improvementPlans = pgTable("improvement_plans", {
  id: id(),
  orgId: orgId(),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  reviewId: uuid("review_id").references(() => performanceReviews.id, { onDelete: "set null" }),
  managerEmployeeId: uuid("manager_employee_id").references(() => employees.id, { onDelete: "set null" }),
  reason: text("reason").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: pipStatusEnum("status").notNull().default("draft"),
  outcomeNote: text("outcome_note"),
  createdAt: createdAt(),
});

export const improvementObjectives = pgTable("improvement_objectives", {
  id: id(),
  orgId: orgId(),
  planId: uuid("plan_id")
    .notNull()
    .references(() => improvementPlans.id, { onDelete: "cascade" }),
  objective: text("objective").notNull(),
  successCriteria: text("success_criteria").notNull(),
  supportProvided: text("support_provided"),
  dueDate: date("due_date").notNull(),
  status: actionStatusEnum("status").notNull().default("not_started"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Domain B: Learning needs analysis
// ---------------------------------------------------------------------------

export const lnaAnalyses = pgTable(
  "lna_analyses",
  {
    id: id(),
    orgId: orgId(),
    scope: lnaScopeEnum("scope").notNull(),
    title: text("title").notNull(),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }),
    cycleId: uuid("cycle_id").references(() => reviewCycles.id, { onDelete: "set null" }),
    strategicContext: text("strategic_context"),
    status: lnaStatusEnum("status").notNull().default("draft"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => ({ byOrg: index("lna_org_idx").on(t.orgId, t.scope) })
);

export const lnaGaps = pgTable(
  "lna_gaps",
  {
    id: id(),
    orgId: orgId(),
    analysisId: uuid("analysis_id")
      .notNull()
      .references(() => lnaAnalyses.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }),
    competencyId: uuid("competency_id").references(() => competencies.id, { onDelete: "set null" }),
    gapType: gapTypeEnum("gap_type").notNull(),
    source: gapSourceEnum("source").notNull(),
    description: text("description").notNull(),
    currentLevel: doublePrecision("current_level"),
    requiredLevel: doublePrecision("required_level"),
    affectedHeadcount: integer("affected_headcount").notNull().default(1),
    /** 1–5 */
    businessImpact: integer("business_impact").notNull(),
    /** 1–5 */
    urgency: integer("urgency").notNull(),
    priorityScore: doublePrecision("priority_score").notNull(),
    /** Machine-readable pointers to the data the gap was derived from. */
    evidence: jsonb("evidence").$type<EvidenceRef[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: createdAt(),
  },
  (t) => ({ byAnalysis: index("lna_gaps_analysis_idx").on(t.analysisId), byEmp: index("lna_gaps_emp_idx").on(t.employeeId) })
);

export const lnaRootCauses = pgTable("lna_root_causes", {
  id: id(),
  orgId: orgId(),
  gapId: uuid("gap_id")
    .notNull()
    .references(() => lnaGaps.id, { onDelete: "cascade" }),
  category: rootCauseEnum("category").notNull(),
  /** 0–1: how strongly the evidence supports this cause. */
  confidence: doublePrecision("confidence").notNull(),
  evidence: text("evidence").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const lnaInterventions = pgTable("lna_interventions", {
  id: id(),
  orgId: orgId(),
  gapId: uuid("gap_id")
    .notNull()
    .references(() => lnaGaps.id, { onDelete: "cascade" }),
  type: interventionTypeEnum("type").notNull(),
  rationale: text("rationale").notNull(),
  learningProgramId: uuid("learning_program_id").references(() => learningPrograms.id, { onDelete: "set null" }),
  status: decisionStatusEnum("status").notNull().default("proposed"),
  decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
  /** Set when the intervention has been carried into an IDP action. */
  devActionId: uuid("dev_action_id").references((): AnyPgColumn => developmentActions.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Domain C: Talent management
// ---------------------------------------------------------------------------

/** Configurable criteria for the 9-box: how performance and potential are scored and banded. */
export const talentFrameworks = pgTable("talent_frameworks", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  /** Performance rating at or above which the band is "medium" / "high" (on the cycle scale). */
  performanceMediumMin: doublePrecision("performance_medium_min").notNull(),
  performanceHighMin: doublePrecision("performance_high_min").notNull(),
  /** Weighted potential score (1–5) at or above which the band is "medium" / "high". */
  potentialMediumMin: doublePrecision("potential_medium_min").notNull(),
  potentialHighMin: doublePrecision("potential_high_min").notNull(),
  /** [{ key, label, labelAr, weight }] — weights sum to 1. */
  potentialCriteria: jsonb("potential_criteria").$type<PotentialCriterion[]>().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

/** A calibration meeting where submitted talent assessments are decided together. */
export const talentReviewSessions = pgTable("talent_review_sessions", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
  cycleId: uuid("cycle_id").references(() => reviewCycles.id, { onDelete: "set null" }),
  scheduledFor: date("scheduled_for").notNull(),
  status: reviewSessionStatusEnum("status").notNull().default("planned"),
  facilitatorUserId: uuid("facilitator_user_id").references(() => users.id, { onDelete: "set null" }),
  notes: text("notes"),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const talentAssessments = pgTable(
  "talent_assessments",
  {
    id: id(),
    orgId: orgId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    frameworkId: uuid("framework_id")
      .notNull()
      .references(() => talentFrameworks.id, { onDelete: "restrict" }),
    cycleId: uuid("cycle_id").references(() => reviewCycles.id, { onDelete: "set null" }),
    /** Copied from the finalized review at assessment time, so history is stable. */
    performanceRating: doublePrecision("performance_rating").notNull(),
    sourceReviewId: uuid("source_review_id").references(() => performanceReviews.id, { onDelete: "set null" }),
    criteriaRatings: jsonb("criteria_ratings").$type<Record<string, number>>().notNull(),
    /** Evidence behind each potential rating, keyed like criteriaRatings. */
    criteriaEvidence: jsonb("criteria_evidence").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    reviewSessionId: uuid("review_session_id").references((): AnyPgColumn => talentReviewSessions.id, { onDelete: "set null" }),
    potentialScore: doublePrecision("potential_score").notNull(),
    performanceBand: integer("performance_band").notNull(), // 1 low · 2 medium · 3 high
    potentialBand: integer("potential_band").notNull(),
    box: integer("box").notNull(), // 1–9
    flightRisk: riskLevelEnum("flight_risk").notNull().default("low"),
    impactOfLoss: riskLevelEnum("impact_of_loss").notNull().default("medium"),
    rationale: text("rationale").notNull(),
    status: assessmentStatusEnum("status").notNull().default("submitted"),
    assessedBy: uuid("assessed_by").references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    createdAt: createdAt(),
  },
  (t) => ({ byEmp: index("talent_assess_emp_idx").on(t.orgId, t.employeeId, t.createdAt) })
);

export const talentPools = pgTable("talent_pools", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  nameAr: text("name_ar"),
  description: text("description"),
  /** 9-box positions eligible for nomination, e.g. [6, 8, 9]. */
  eligibleBoxes: jsonb("eligible_boxes").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const talentPoolMembers = pgTable(
  "talent_pool_members",
  {
    id: id(),
    orgId: orgId(),
    poolId: uuid("pool_id")
      .notNull()
      .references(() => talentPools.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    /** The approved assessment that justified the nomination. Required. */
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => talentAssessments.id, { onDelete: "restrict" }),
    status: poolMemberStatusEnum("status").notNull().default("nominated"),
    justification: text("justification").notNull(),
    nominatedBy: uuid("nominated_by").references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => ({ poolEmp: uniqueIndex("pool_members_uq").on(t.poolId, t.employeeId) })
);

export const careerPaths = pgTable("career_paths", {
  id: id(),
  orgId: orgId(),
  fromPositionId: uuid("from_position_id")
    .notNull()
    .references(() => positions.id, { onDelete: "cascade" }),
  toPositionId: uuid("to_position_id")
    .notNull()
    .references(() => positions.id, { onDelete: "cascade" }),
  /** Competency profile is taken from the target position's requirements. */
  typicalYears: doublePrecision("typical_years"),
  notes: text("notes"),
});

/** Internal mobility history: every position change, with its type and any succession plan it filled. */
export const employeeMoves = pgTable(
  "employee_moves",
  {
    id: id(),
    orgId: orgId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    fromPositionId: uuid("from_position_id").references(() => positions.id, { onDelete: "set null" }),
    toPositionId: uuid("to_position_id")
      .notNull()
      .references(() => positions.id, { onDelete: "restrict" }),
    moveType: moveTypeEnum("move_type").notNull(),
    effectiveDate: date("effective_date").notNull(),
    /** Set when the move filled a position the employee was an approved successor for. */
    nominationId: uuid("nomination_id").references((): AnyPgColumn => successorNominations.id, { onDelete: "set null" }),
    notes: text("notes"),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ byEmp: index("employee_moves_emp_idx").on(t.orgId, t.employeeId, t.effectiveDate) })
);

// ---------------------------------------------------------------------------
// Domain D: Succession planning
// ---------------------------------------------------------------------------

/** Configurable readiness scale (Ready Now, 1–2 years, ...). */
export const readinessLevels = pgTable(
  "readiness_levels",
  {
    id: id(),
    orgId: orgId(),
    code: text("code").notNull(),
    label: text("label").notNull(),
    labelAr: text("label_ar"),
    sortOrder: integer("sort_order").notNull(),
    /** Counts as cover for the position today (Ready Now). */
    countsAsReadyNow: boolean("counts_as_ready_now").notNull().default(false),
    /** Counts toward pipeline coverage at all (excludes "not yet ready"). */
    countsAsCoverage: boolean("counts_as_coverage").notNull().default(true),
  },
  (t) => ({ orgCode: uniqueIndex("readiness_org_code_uq").on(t.orgId, t.code) })
);

/** Append-only criticality assessments for a position. */
export const positionCriticality = pgTable(
  "position_criticality",
  {
    id: id(),
    orgId: orgId(),
    positionId: uuid("position_id")
      .notNull()
      .references(() => positions.id, { onDelete: "cascade" }),
    /** Each 1–5 */
    strategicImpact: integer("strategic_impact").notNull(),
    talentScarcity: integer("talent_scarcity").notNull(),
    vacancyRisk: integer("vacancy_risk").notNull(),
    timeToFill: integer("time_to_fill").notNull(),
    score: doublePrecision("score").notNull(),
    isCritical: boolean("is_critical").notNull(),
    rationale: text("rationale"),
    assessedBy: uuid("assessed_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ byPos: index("criticality_pos_idx").on(t.positionId, t.createdAt) })
);

export const successionPlans = pgTable(
  "succession_plans",
  {
    id: id(),
    orgId: orgId(),
    positionId: uuid("position_id")
      .notNull()
      .references(() => positions.id, { onDelete: "cascade" }),
    emergencySuccessorId: uuid("emergency_successor_id").references(() => employees.id, { onDelete: "set null" }),
    emergencyNotes: text("emergency_notes"),
    status: text("status").notNull().default("active"), // active | archived
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => ({ orgPos: uniqueIndex("succession_plans_pos_uq").on(t.orgId, t.positionId) })
);

export const successorNominations = pgTable(
  "successor_nominations",
  {
    id: id(),
    orgId: orgId(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => successionPlans.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    readinessLevelId: uuid("readiness_level_id")
      .notNull()
      .references(() => readinessLevels.id, { onDelete: "restrict" }),
    status: nominationStatusEnum("status").notNull().default("nominated"),
    evidence: text("evidence").notNull(),
    nominatedBy: uuid("nominated_by").references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => ({ planEmp: uniqueIndex("nominations_plan_emp_uq").on(t.planId, t.employeeId), byEmp: index("nominations_emp_idx").on(t.employeeId) })
);

/** Readiness re-assessments over time, with evidence. */
export const successorAssessments = pgTable("successor_assessments", {
  id: id(),
  orgId: orgId(),
  nominationId: uuid("nomination_id")
    .notNull()
    .references(() => successorNominations.id, { onDelete: "cascade" }),
  readinessLevelId: uuid("readiness_level_id")
    .notNull()
    .references(() => readinessLevels.id, { onDelete: "restrict" }),
  evidence: text("evidence").notNull(),
  assessedBy: uuid("assessed_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Domain E: Individual development plans
// ---------------------------------------------------------------------------

export const idps = pgTable(
  "idps",
  {
    id: id(),
    orgId: orgId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    cycleId: uuid("cycle_id").references(() => reviewCycles.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    careerAspiration: text("career_aspiration"),
    status: idpStatusEnum("status").notNull().default("draft"),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    /** 1–5 rating of whether the plan closed the gaps it targeted. */
    effectivenessRating: integer("effectiveness_rating"),
    effectivenessNote: text("effectiveness_note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({ byEmp: index("idps_emp_idx").on(t.orgId, t.employeeId) })
);

export const idpObjectives = pgTable("idp_objectives", {
  id: id(),
  orgId: orgId(),
  idpId: uuid("idp_id")
    .notNull()
    .references(() => idps.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  competencyId: uuid("competency_id").references(() => competencies.id, { onDelete: "set null" }),
  source: idpSourceEnum("source").notNull(),
  /** Id of the gap / nomination / assessment / review this objective came from. */
  sourceRef: uuid("source_ref"),
  currentLevel: integer("current_level"),
  targetLevel: integer("target_level"),
  createdAt: createdAt(),
});

export const developmentActions = pgTable(
  "development_actions",
  {
    id: id(),
    orgId: orgId(),
    idpId: uuid("idp_id")
      .notNull()
      .references(() => idps.id, { onDelete: "cascade" }),
    objectiveId: uuid("objective_id")
      .notNull()
      .references(() => idpObjectives.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    method: developmentMethodEnum("method").notNull(),
    ownerEmployeeId: uuid("owner_employee_id").references(() => employees.id, { onDelete: "set null" }),
    learningProgramId: uuid("learning_program_id").references(() => learningPrograms.id, { onDelete: "set null" }),
    startDate: date("start_date").notNull(),
    dueDate: date("due_date").notNull(),
    status: actionStatusEnum("status").notNull().default("not_started"),
    progress: integer("progress").notNull().default(0),
    successCriteria: text("success_criteria").notNull(),
    completionEvidence: text("completion_evidence"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => ({ byIdp: index("dev_actions_idp_idx").on(t.idpId) })
);

export const idpMilestones = pgTable("idp_milestones", {
  id: id(),
  orgId: orgId(),
  idpId: uuid("idp_id")
    .notNull()
    .references(() => idps.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  dueDate: date("due_date").notNull(),
  achievedAt: timestamp("achieved_at", { withTimezone: true }),
});

export const idpFeedback = pgTable("idp_feedback", {
  id: id(),
  orgId: orgId(),
  idpId: uuid("idp_id")
    .notNull()
    .references(() => idps.id, { onDelete: "cascade" }),
  authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Shared JSON types
// ---------------------------------------------------------------------------

export type EvidenceRef = {
  kind:
    | "review"
    | "review_rating"
    | "competency_assessment"
    | "kpi"
    | "kpi_measurement"
    | "talent_assessment"
    | "nomination"
    | "lna_gap"
    | "goal"
    | "development_action";
  id: string;
  /** Short human-readable statement of what this evidence shows. */
  note: string;
};

export type RatingPoint = { value: number; label: string; labelAr?: string; description?: string };

export type PotentialCriterion = {
  key: string;
  label: string;
  labelAr?: string;
  weight: number;
};

// ---------------------------------------------------------------------------
// Relations (for relational queries)
// ---------------------------------------------------------------------------

export const employeesRelations = relations(employees, ({ one }) => ({
  department: one(departments, { fields: [employees.departmentId], references: [departments.id] }),
  position: one(positions, { fields: [employees.positionId], references: [positions.id] }),
}));

export const positionsRelations = relations(positions, ({ one, many }) => ({
  department: one(departments, { fields: [positions.departmentId], references: [departments.id] }),
  requirements: many(positionCompetencies),
}));

export const positionCompetenciesRelations = relations(positionCompetencies, ({ one }) => ({
  position: one(positions, { fields: [positionCompetencies.positionId], references: [positions.id] }),
  competency: one(competencies, { fields: [positionCompetencies.competencyId], references: [competencies.id] }),
}));
