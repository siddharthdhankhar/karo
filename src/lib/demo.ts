import type { DB } from "./db";
import { getDb } from "./db";
import { ensureNotificationPreferences, newId, nowIso } from "./core";
import { hashPassword } from "./services/users";
import { addDaysToDateKey, localDateTimeToUtc, localDateKey } from "./time";
import { saveBuffer } from "./storage";
import { createResume } from "./services/documents";
import { addRoundWithSchedule } from "./services/demo-helpers";
import { addRound, completeRound, createEvent } from "./services/events";
import { archiveApplication, createApplication } from "./services/applications";
import { upsertOffer } from "./services/documents";
import { addLink } from "./services/documents";
import { saveJdSummary, saveJdText } from "./services/jd";
import { extractJdLocally } from "./jd-extractor";

export const DEMO_EMAIL = "demo@karo.local";
export const DEMO_PASSWORD = "DemoKaro!2026";

/**
 * Demo mode hands out a session for a shared, publicly known account, so production must opt in
 * explicitly. Outside production it stays on by default unless switched off.
 */
export function demoEnabled(): boolean {
  if (process.env.NODE_ENV === "test") return false;
  const flag = process.env.KARO_ENABLE_DEMO?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  return process.env.NODE_ENV !== "production";
}

/** Creates the demo user if missing and seeds a realistic workspace once. */
export function ensureDemoUser(db: DB = getDb()): { id: string; email: string; name: string } {
  const existing = db.prepare("SELECT id, email, name FROM users WHERE email = ? COLLATE NOCASE").get(DEMO_EMAIL) as
    | { id: string; email: string; name: string }
    | undefined;
  if (existing) {
    seedDemoWorkspace(existing.id, db);
    return existing;
  }
  const id = newId();
  const at = nowIso();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, name, onboarded, timezone, focus, follow_up_days, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, 'Asia/Kolkata', 'Both', 10, ?, ?)`,
    ).run(id, DEMO_EMAIL, hashPassword(DEMO_PASSWORD), "Aarav Mehta", at, at);
    ensureNotificationPreferences(db, id, at);
  })();
  seedDemoWorkspace(id, db);
  return { id, email: DEMO_EMAIL, name: "Aarav Mehta" };
}

const JD_SWE = `Software Engineer Intern — Platform Team

About the role
You will build reliable backend services and internal tools used by millions of users. You will collaborate with senior engineers, write clean code, and participate in code reviews.

Responsibilities
- Design, build and maintain backend APIs and services
- Write unit and integration tests for new features
- Debug production issues with senior engineers
- Participate in code reviews and design discussions

Requirements
- Currently pursuing a Bachelor's degree in Computer Science or a related field, graduating in 2027
- Strong proficiency in Data Structures and Algorithms
- Experience with at least one of Java, Python, C++ or Go
- Familiarity with SQL and relational databases
- Understanding of Operating Systems and Computer Networks
- Good problem solving and communication skills

Preferred qualifications
- Experience with Docker, Kubernetes or cloud platforms such as AWS or Azure
- Familiarity with React or TypeScript
- Contribution to open-source projects is a plus

Hiring process
1. Online Assessment (60 minutes, Data Structures and Algorithms)
2. Technical Interview (coding and problem solving)
3. Hiring Manager round
4. HR Round

Location: Bengaluru (Hybrid)
Stipend: ₹80,000 per month
`;

function atLocal(tz: string, dayOffset: number, time: string, now: Date): string {
  const dateKey = addDaysToDateKey(localDateKey(now, tz), dayOffset);
  return localDateTimeToUtc(dateKey, time, tz);
}

function seedDemoWorkspace(userId: string, db: DB) {
  const count = db.prepare("SELECT COUNT(*) AS c FROM applications WHERE user_id = ?").get(userId) as { c: number };
  if (count.c > 0) return;
  const tz = "Asia/Kolkata";
  const now = new Date();

  // Resume library (real stored files).
  const masterKey = saveBuffer(
    Buffer.from("AARAV MEHTA\nMaster Resume\n\nEducation: B.Tech Computer Science (2027)\nSkills: Java, Python, React, SQL, Data Structures, Algorithms\nExperience: Backend Intern — built REST APIs and automated tests.\n", "utf8"),
    ".txt",
  );
  createResume(userId, { name: "Master", version: "v2", isMaster: true, fileName: "Aarav_Mehta_Master_Resume.txt", mimeType: "text/plain", size: 150, storageKey: masterKey }, new Date(now.getTime() - 30 * 86_400_000), db);
  const backendKey = saveBuffer(
    Buffer.from("AARAV MEHTA\nBackend Resume v3\n\nSkills: Java, Spring Boot, Python, FastAPI, PostgreSQL, Redis, Docker, AWS\nProjects: Distributed rate limiter; real-time chat service with WebSockets.\n", "utf8"),
    ".txt",
  );
  const backendResume = createResume(userId, { name: "Backend", version: "v3", fileName: "Aarav_Mehta_Backend_v3.txt", mimeType: "text/plain", size: 160, storageKey: backendKey }, new Date(now.getTime() - 18 * 86_400_000), db);

  // 1. Microsoft — active interview loop.
  const msft = createApplication(
    userId,
    {
      companyName: "Microsoft",
      role: "Software Engineer Intern",
      applicationType: "Internship",
      status: "Interviewing",
      priority: "High",
      sourceType: "Off-campus",
      sourceDetail: "Referral",
      jobDescriptionUrl: "https://careers.microsoft.com/",
      deadlineType: "known",
      deadline: atLocal(tz, 5, "23:59", now),
      location: "Bengaluru",
      workMode: "Hybrid",
      dateApplied: addDaysToDateKey(localDateKey(now, tz), -11),
      resumeId: backendResume.id,
      referral: "Referred by Ananya (Senior SDE)",
      contactPerson: "Priya Sharma — University Recruiter",
      contactEmail: "priya.sharma@example.com",
      salary: "₹80,000 / month",
      notes: "Recruiter reached out on email after the OA. Focus prep on graphs, DP and system design basics.",
      allowDuplicate: true,
    },
    new Date(now.getTime() - 11 * 86_400_000),
    db,
  );
  saveJdText(userId, msft.id, JD_SWE, now, db);
  const jdLocal = extractJdLocally(JD_SWE, "Microsoft", "Software Engineer Intern");
  saveJdSummary(userId, msft.id, { summary: jdLocal }, now, db);
  addLink(userId, msft.id, { label: "Microsoft Careers", url: "https://careers.microsoft.com/", category: "Application portal" }, now, db);
  addLink(userId, msft.id, { label: "OA Platform", url: "https://example.com/oa", category: "OA portal" }, now, db);
  const oa = addRoundWithSchedule(db, userId, msft.id, { name: "Online Assessment", type: "OA", notes: "60 min · 2 coding questions + 10 MCQs" }, { startsAt: atLocal(tz, -6, "10:00", now), durationMinutes: 60, reminderOffsets: [60] }, new Date(now.getTime() - 7 * 86_400_000));
  completeRound(userId, oa.id, { next: "later" }, new Date(now.getTime() - 6 * 86_400_000 + 2 * 3_600_000), db);
  const tech = addRoundWithSchedule(db, userId, msft.id, { name: "Technical Interview", type: "Technical", notes: "DSA + problem solving. Ask about the team's current projects." }, { startsAt: atLocal(tz, 1, "14:00", now), durationMinutes: 60, meetingLink: "https://meet.example.com/msft-tech", reminderOffsets: [1440, 60] }, now);
  void tech;
  addRound(userId, msft.id, { name: "Hiring Manager Round", type: "Managerial", notes: "" }, now, db);
  addRound(userId, msft.id, { name: "HR Round", type: "HR", notes: "" }, now, db);

  // 2. Amazon — deadline approaching.
  createApplication(
    userId,
    {
      companyName: "Amazon",
      role: "SDE Intern",
      applicationType: "Internship",
      status: "Saved",
      priority: "Medium",
      sourceType: "On-campus",
      deadlineType: "known",
      deadline: atLocal(tz, 2, "23:59", now),
      location: "Hyderabad",
      workMode: "On-site",
      resumeId: backendResume.id,
      notes: "Campus portal application. Need to finish the custom resume and get it reviewed before submitting.",
    },
    new Date(now.getTime() - 2 * 86_400_000),
    db,
  );

  // 3. Flipkart — assignment in progress.
  const fk = createApplication(
    userId,
    {
      companyName: "Flipkart",
      role: "Data Analyst Intern",
      applicationType: "Internship",
      status: "In Progress",
      priority: "Medium",
      sourceType: "Off-campus",
      sourceDetail: "LinkedIn",
      deadlineType: "none",
      location: "Bengaluru",
      workMode: "Hybrid",
      dateApplied: addDaysToDateKey(localDateKey(now, tz), -5),
      referral: "",
      notes: "Assignment is a sales forecasting notebook. Dataset shared over email.",
    },
    new Date(now.getTime() - 5 * 86_400_000),
    db,
  );
  const assign = addRoundWithSchedule(db, userId, fk.id, { name: "Take-home Assignment", type: "Assignment", notes: "Forecast weekly sales for 8 weeks. Submit notebook + 5-slide summary." }, { startsAt: atLocal(tz, 3, "20:00", now), durationMinutes: 120, location: "Online submission", reminderOffsets: [1440, 360, 60] }, now);
  void assign;

  // 4. Google — applied, quiet for 14 days.
  const google = createApplication(
    userId,
    {
      companyName: "Google",
      role: "STEP Intern",
      applicationType: "Internship",
      status: "Applied",
      priority: "Medium",
      sourceType: "Off-campus",
      sourceDetail: "Company website",
      deadlineType: "unknown",
      location: "Bengaluru",
      workMode: "Hybrid",
      dateApplied: addDaysToDateKey(localDateKey(now, tz), -14),
      resumeId: backendResume.id,
      notes: "Applied through the careers site. No response yet.",
    },
    new Date(now.getTime() - 15 * 86_400_000),
    db,
  );
  const oldAt = new Date(now.getTime() - 14 * 86_400_000).toISOString();
  db.prepare("UPDATE applications SET last_activity_at = ?, updated_at = ? WHERE id = ?").run(oldAt, oldAt, google.id);
  db.prepare("UPDATE activities SET created_at = ? WHERE application_id = ?").run(oldAt, google.id);

  // 5. Razorpay — offer awaiting decision.
  const rzp = createApplication(
    userId,
    {
      companyName: "Razorpay",
      role: "Software Engineer",
      applicationType: "Placement / Full-time",
      status: "Offer",
      priority: "High",
      sourceType: "Off-campus",
      sourceDetail: "Referral",
      deadlineType: "none",
      location: "Bengaluru",
      workMode: "Hybrid",
      dateApplied: addDaysToDateKey(localDateKey(now, tz), -24),
      salary: "₹18 LPA",
      notes: "Verbal offer confirmed by recruiter; offer letter received on email.",
    },
    new Date(now.getTime() - 24 * 86_400_000),
    db,
  );
  const rzpRounds = [
    { name: "Online Assessment", type: "OA" },
    { name: "Technical Interview", type: "Technical" },
    { name: "Hiring Manager Round", type: "Managerial" },
    { name: "HR Round", type: "HR" },
  ];
  for (const [i, r] of rzpRounds.entries()) {
    const rnd = addRoundWithSchedule(db, userId, rzp.id, { name: r.name, type: r.type, notes: "" }, { startsAt: atLocal(tz, -20 + i * 3, "11:00", now), durationMinutes: 45, reminderOffsets: [60] }, new Date(now.getTime() - (20 - i * 3) * 86_400_000));
    completeRound(userId, rnd.id, { next: "later" }, new Date(now.getTime() - (20 - i * 3) * 86_400_000 + 2 * 3_600_000), db);
  }
  upsertOffer(
    userId,
    rzp.id,
    {
      offerDate: addDaysToDateKey(localDateKey(now, tz), -1),
      position: "Software Engineer",
      compensation: "₹18 LPA (fixed) + ₹2 LPA joining bonus",
      joiningDate: addDaysToDateKey(localDateKey(now, tz), 150),
      acceptanceDeadline: atLocal(tz, 4, "18:00", now),
      offerStatus: "Pending",
      notes: "Compare with MSFT if it converts. Ask about team allocation.",
    },
    now,
    db,
  );
  createEvent(userId, { applicationId: rzp.id, type: "Other", title: "Offer letter review call with mentor", startsAt: atLocal(tz, 1, "18:30", now), durationMinutes: 30, reminderOffsets: [60] }, now, db);

  // 6. Infosys — archived after rejection.
  const infy = createApplication(
    userId,
    {
      companyName: "Infosys",
      role: "Systems Engineer",
      applicationType: "Placement / Full-time",
      status: "Rejected",
      priority: "Low",
      sourceType: "On-campus",
      deadlineType: "none",
      location: "Pune",
      workMode: "On-site",
      dateApplied: addDaysToDateKey(localDateKey(now, tz), -35),
      notes: "Did not clear the technical round. Keep for reference next cycle.",
    },
    new Date(now.getTime() - 35 * 86_400_000),
    db,
  );
  archiveApplication(userId, infy.id, new Date(now.getTime() - 12 * 86_400_000), db);

  // 7. Swiggy — quiet saved application.
  createApplication(
    userId,
    {
      companyName: "Swiggy",
      role: "Frontend Engineer Intern",
      applicationType: "Internship",
      status: "Saved",
      priority: "Low",
      sourceType: "Off-campus",
      sourceDetail: "Wellfound",
      deadlineType: "unknown",
      location: "Remote",
      workMode: "Remote",
      notes: "Found on Wellfound. Check if the role is still open.",
    },
    new Date(now.getTime() - 3 * 86_400_000),
    db,
  );
}
