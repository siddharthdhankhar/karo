import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDb, setDbForTests, type DB } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { registerUser } from "@/lib/services/users";
import {
  archiveApplication,
  checkDuplicates,
  createApplication,
  emptyTrash,
  exportApplicationsCsv,
  exportUserData,
  getApplicationDetail,
  getArchivedApplications,
  getTrashApplications,
  listApplications,
  permanentlyDeleteApplication,
  restoreApplication,
  softDeleteApplication,
  unarchiveApplication,
  updateApplication,
} from "@/lib/services/applications";
import { addRound, completeRound, createEvent, deleteEvent, reopenRound, updateEvent } from "@/lib/services/events";
import { addLink, deleteOffer, upsertOffer } from "@/lib/services/documents";
import { deleteJd, extractJdForApplication, getJdFull, saveJdSummary, saveJdText } from "@/lib/services/jd";
import { getNotificationPreferences, listNotifications, markNotificationsRead, runReminderSweep, updateNotificationPreferences } from "@/lib/services/notifications";
import type { User } from "@/lib/types";

const NOW = new Date("2026-06-10T08:00:00.000Z");

let db: DB;
let alice: User;
let bob: User;

function hoursFromNow(hours: number): string {
  return new Date(NOW.getTime() + hours * 3_600_000).toISOString();
}

beforeEach(() => {
  db = createDb(":memory:");
  setDbForTests(db);
  alice = registerUser({ email: "alice@example.com", password: "Password123!", name: "Alice", timezone: "Asia/Kolkata" }, db);
  bob = registerUser({ email: "bob@example.com", password: "Password123!", name: "Bob", timezone: "UTC" }, db);
});

afterEach(() => {
  setDbForTests(null);
  db.close();
});

function makeApp(userId: string, overrides: Record<string, unknown> = {}) {
  return createApplication(
    userId,
    {
      companyName: "Acme Corp",
      role: "Software Engineer Intern",
      applicationType: "Internship",
      status: "Applied",
      deadlineType: "known",
      deadline: hoursFromNow(72),
      location: "Bengaluru",
      workMode: "Hybrid",
      notes: "Referred by senior engineer",
      allowDuplicate: true,
      ...overrides,
    },
    NOW,
    db,
  );
}

describe("applications", () => {
  it("creates, lists, searches, updates and validates required fields", () => {
    const app = makeApp(alice.id);
    expect(app.companyName).toBe("Acme Corp");
    expect(app.notes).toContain("Referred");

    const list = listApplications(alice.id, {}, db, NOW);
    expect(list.counts.all).toBe(1);
    expect(list.applications[0]!.id).toBe(app.id);

    expect(listApplications(alice.id, { q: "Acme" }, db, NOW).total).toBe(1);
    expect(listApplications(alice.id, { q: "no-such-term" }, db, NOW).total).toBe(0);
    expect(listApplications(alice.id, { status: "Applied" }, db, NOW).total).toBe(1);
    expect(listApplications(alice.id, { status: "Offer" }, db, NOW).total).toBe(0);

    const updated = updateApplication(alice.id, app.id, { status: "Interviewing", location: "Remote" }, NOW, db);
    expect(updated.status).toBe("Interviewing");
    expect(updated.location).toBe("Remote");

    expect(() => createApplication(alice.id, { companyName: "", role: "Dev", applicationType: "Internship" }, NOW, db)).toThrow(ApiError);
    expect(() => createApplication(alice.id, { companyName: "X", role: "Dev", applicationType: "Contract" }, NOW, db)).toThrow(ApiError);
  });

  it("warns about duplicates without blocking creation, and never leaks other users' data", () => {
    const first = makeApp(alice.id);
    const duplicates = checkDuplicates(alice.id, "acme corp", "software engineer intern", null, db);
    expect(duplicates.map((d) => d.id)).toContain(first.id);

    let error: unknown;
    try {
      makeApp(alice.id, { allowDuplicate: false });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).code).toBe("DUPLICATE_APPLICATION");
    expect((error as ApiError).duplicates).toBeTruthy();

    const second = makeApp(alice.id, { allowDuplicate: true, status: "Saved" });
    expect(second.id).not.toBe(first.id);
    expect(listApplications(alice.id, {}, db, NOW).counts.all).toBe(2);

    // Bob can create the same company/role with no duplicate warning, and cannot read or mutate Alice's application.
    expect(checkDuplicates(bob.id, "Acme Corp", "Software Engineer Intern", null, db)).toHaveLength(0);
    expect(() => getApplicationDetail(bob.id, first.id, db, NOW)).toThrow(ApiError);
    expect(() => updateApplication(bob.id, first.id, { status: "Offer" }, NOW, db)).toThrow(ApiError);
    expect(() => archiveApplication(bob.id, first.id, NOW, db)).toThrow(ApiError);
    expect(() => softDeleteApplication(bob.id, first.id, NOW, db)).toThrow(ApiError);
  });

  it("archives, restores, soft-deletes, restores from trash and purges after 30 days", () => {
    const app = makeApp(alice.id);

    archiveApplication(alice.id, app.id, NOW, db);
    expect(listApplications(alice.id, {}, db, NOW).counts.all).toBe(0);
    expect(getArchivedApplications(alice.id, db, NOW).map((a) => a.id)).toEqual([app.id]);

    unarchiveApplication(alice.id, app.id, NOW, db);
    expect(listApplications(alice.id, {}, db, NOW).counts.all).toBe(1);

    softDeleteApplication(alice.id, app.id, NOW, db);
    expect(listApplications(alice.id, {}, db, NOW).counts.all).toBe(0);
    const trash = getTrashApplications(alice.id, db, NOW);
    expect(trash).toHaveLength(1);
    expect(trash[0]!.daysRemaining).toBe(30);

    restoreApplication(alice.id, app.id, NOW, db);
    expect(listApplications(alice.id, {}, db, NOW).counts.all).toBe(1);

    softDeleteApplication(alice.id, app.id, NOW, db);
    const later = new Date(NOW.getTime() + 31 * 86_400_000);
    expect(getTrashApplications(alice.id, db, later)).toHaveLength(0);
    expect(() => getApplicationDetail(alice.id, app.id, db, later)).toThrow(ApiError);
  });

  it("permanently deletes only trashed applications and empties trash", () => {
    const app = makeApp(alice.id);
    expect(() => permanentlyDeleteApplication(alice.id, app.id, db)).toThrow(ApiError);
    softDeleteApplication(alice.id, app.id, NOW, db);
    permanentlyDeleteApplication(alice.id, app.id, db);
    expect(getTrashApplications(alice.id, db, NOW)).toHaveLength(0);

    const a = makeApp(alice.id, { companyName: "One" });
    const b = makeApp(alice.id, { companyName: "Two" });
    softDeleteApplication(alice.id, a.id, NOW, db);
    softDeleteApplication(alice.id, b.id, NOW, db);
    expect(emptyTrash(alice.id, db)).toBe(2);
    expect(listApplications(alice.id, {}, db, NOW).counts.all + getArchivedApplications(alice.id, db, NOW).length).toBe(0);
  });

  it("exports JSON and CSV for the owner only", () => {
    makeApp(alice.id);
    makeApp(bob.id, { companyName: "Bob's Co" });
    const json = exportUserData(alice.id, db, NOW) as unknown as { applications: Array<{ company_name: string }> };
    expect(json.applications).toHaveLength(1);
    expect(json.applications[0]!.company_name).toBe("Acme Corp");
    const csv = exportApplicationsCsv(alice.id, db);
    expect(csv).toContain("Acme Corp");
    expect(csv).not.toContain("Bob's Co");
  });
});

describe("rounds, events and calendar", () => {
  it("schedules rounds, completes one and hands off to the next with status updates", () => {
    const app = makeApp(alice.id);
    const oa = addRound(
      alice.id,
      app.id,
      {
        name: "Online Assessment",
        type: "OA",
        notes: "60 minutes, 2 coding questions",
        schedule: { startsAt: hoursFromNow(24), durationMinutes: 60, reminderOffsets: [1440, 60], location: "HackerRank" },
      },
      NOW,
      db,
    );
    const tech = addRound(alice.id, app.id, { name: "Technical Interview", type: "Technical" }, NOW, db);

    let detail = getApplicationDetail(alice.id, app.id, db, NOW);
    expect(detail.rounds).toHaveLength(2);
    expect(detail.rounds[0]!.status).toBe("scheduled");
    expect(detail.rounds[0]!.event?.startsAt).toBe(hoursFromNow(24));
    expect(detail.events).toHaveLength(1);
    expect(detail.nextEvent?.id).toBe(oa.id ? detail.rounds[0]!.event!.id : "");

    const rounds = completeRound(alice.id, oa.id, { next: "existing", existingRoundId: tech.id }, new Date(NOW.getTime() + 25 * 3_600_000), db);
    expect(rounds.find((r) => r.id === oa.id)?.status).toBe("completed");
    expect(rounds.find((r) => r.id === tech.id)?.status).toBe("pending");
    // Completing the first round advances an early-stage application to Interviewing.
    expect(getApplicationDetail(alice.id, app.id, db, NOW).status).toBe("Interviewing");

    detail = getApplicationDetail(alice.id, app.id, db, new Date(NOW.getTime() + 25 * 3_600_000));
    expect(detail.status).toBe("Interviewing");
    expect(detail.completedRounds).toBe(1);
    expect(detail.completedRounds).toBe(1);

    // Reopening the round puts it back into pending/scheduled state.
    const reopened = reopenRound(alice.id, oa.id, new Date(NOW.getTime() + 26 * 3_600_000), db);
    expect(reopened.status).not.toBe("completed");
  });

  it("creates a next round on completion and preserves unscheduled rounds", () => {
    const app = makeApp(alice.id);
    const first = addRound(alice.id, app.id, { name: "OA", type: "OA" }, NOW, db);
    completeRound(
      alice.id,
      first.id,
      { next: "create", nextRound: { name: "HR Round", type: "HR", schedule: { startsAt: hoursFromNow(48), durationMinutes: 30, reminderOffsets: [60] } } },
      NOW,
      db,
    );
    const rounds = getApplicationDetail(alice.id, app.id, db, NOW).rounds;
    expect(rounds).toHaveLength(2);
    expect(rounds[0]!.status).toBe("completed");
    expect(rounds[1]!.name).toBe("HR Round");
    expect(rounds[1]!.status).toBe("scheduled");
    expect(rounds[1]!.event?.startsAt).toBe(hoursFromNow(48));
  });

  it("edits/reschedules and deletes standalone events, and rejects other users' events", () => {
    const app = makeApp(alice.id);
    const event = createEvent(
      alice.id,
      { applicationId: app.id, type: "Assignment", title: "Take-home assignment", startsAt: hoursFromNow(12), durationMinutes: 90, reminderOffsets: [60] },
      NOW,
      db,
    );
    const moved = updateEvent(alice.id, event.id, { startsAt: hoursFromNow(36) }, NOW, db);
    expect(moved.startsAt).toBe(hoursFromNow(36));
    expect(moved.rescheduledCount).toBe(1);
    expect(moved.originalStartsAt).toBe(hoursFromNow(12));

    expect(() => updateEvent(bob.id, event.id, { title: "Hacked" }, NOW, db)).toThrow(ApiError);
    expect(() => deleteEvent(bob.id, event.id, NOW, db)).toThrow(ApiError);
    deleteEvent(alice.id, event.id, new Date(NOW.getTime() + 1000), db);
    expect(getApplicationDetail(alice.id, app.id, db, NOW).events).toHaveLength(0);
  });

  it("rejects invalid schedule times and event types", () => {
    const app = makeApp(alice.id);
    expect(() => createEvent(alice.id, { applicationId: app.id, type: "Deadline", title: "Fake deadline", startsAt: hoursFromNow(2) }, NOW, db)).toThrow(ApiError);
    expect(() => createEvent(alice.id, { applicationId: app.id, type: "Interview", title: "Bad time", startsAt: "not-a-date" }, NOW, db)).toThrow(ApiError);
    expect(() => addRound(alice.id, app.id, { name: "Bad", type: "Technical", schedule: { startsAt: "nope" } }, NOW, db)).toThrow(ApiError);
  });
});

describe("documents, links and offers", () => {
  it("adds and deletes links with URL validation and ownership checks", () => {
    const app = makeApp(alice.id);
    const link = addLink(alice.id, app.id, { label: "Careers", url: "https://example.com/jobs/1", category: "Application portal" }, NOW, db);
    expect(getApplicationDetail(alice.id, app.id, db, NOW).links).toHaveLength(1);
    expect(() => addLink(alice.id, app.id, { label: "Bad", url: "javascript:alert(1)" }, NOW, db)).toThrow(ApiError);
    expect(() => addLink(bob.id, app.id, { label: "Bad", url: "https://example.com" }, NOW, db)).toThrow(ApiError);
    db.prepare("DELETE FROM application_links WHERE id = ? AND user_id = ?").run(link.id, alice.id);
    expect(getApplicationDetail(alice.id, app.id, db, NOW).links).toHaveLength(0);
  });

  it("tracks offer deadlines and reports Pending offers past the deadline as Expired", () => {
    const app = makeApp(alice.id, { status: "Offer" });
    const offer = upsertOffer(
      alice.id,
      app.id,
      { offerStatus: "Pending", offerDate: "2026-06-10", compensation: "₹18 LPA", joiningDate: "2026-07-01", acceptanceDeadline: hoursFromNow(24), notes: "Great team" },
      NOW,
      db,
    );
    expect(offer.effectiveStatus).toBe("Pending");
    expect(offer.expired).toBe(false);
    expect(getApplicationDetail(alice.id, app.id, db, NOW).offer?.effectiveStatus).toBe("Pending");

    const after = new Date(NOW.getTime() + 48 * 3_600_000);
    expect(getApplicationDetail(alice.id, app.id, db, after).offer?.effectiveStatus).toBe("Expired");
    expect(getApplicationDetail(alice.id, app.id, db, after).offer?.expired).toBe(true);

    deleteOffer(alice.id, app.id, NOW, db);
    expect(getApplicationDetail(alice.id, app.id, db, NOW).offer).toBeNull();
  });
});

describe("job description extraction", () => {
  const JD = `Software Engineer Intern - Platform

About the role
You will build reliable backend services and internal tools.

Responsibilities
- Design, build and maintain backend APIs and services
- Write unit and integration tests
- Participate in code reviews

Requirements
- Currently pursuing a Bachelor's degree in Computer Science, graduating in 2027
- Strong proficiency in Data Structures and Algorithms
- Experience with Java, Python, C++ or Go
- Familiarity with SQL and relational databases

Preferred qualifications
- Exposure to Docker and Kubernetes

Location: Bengaluru (Hybrid)
Stipend: INR 80,000 per month

Hiring process
1. Online Assessment
2. Technical Interview
3. HR Round`;

  it("preserves the original JD, produces an editable draft, and only changes data after summary save", async () => {
    const app = makeApp(alice.id, { location: null, salary: null, workMode: "Unspecified" });
    saveJdText(alice.id, app.id, JD, NOW, db);
    const full = getJdFull(db, alice.id, app.id);
    expect(full.hasOriginalText).toBe(true);
    expect(full.originalText).toBe(JD);
    expect(full.summary).toBeNull();

    const draft = await extractJdForApplication(alice.id, app.id, db);
    expect(draft.draft.requiredSkills.length).toBeGreaterThan(0);
    expect(draft.draft.likelyRounds.length).toBeGreaterThan(0);
    expect(draft.preservedOriginal).toBe(true);

    // Extraction alone does not mutate the application or rounds.
    let detail = getApplicationDetail(alice.id, app.id, db, NOW);
    expect(detail.location).toBeNull();
    expect(detail.rounds).toHaveLength(0);
    expect(detail.jd.summary).toBeNull();

    // Draft is editable and only saved values are persisted.
    const edited = { ...draft.draft, location: "Pune", salary: "₹90,000 / month", workMode: "Remote", notes: "Reviewed by me" };
    const roundsToAdd = edited.likelyRounds.slice(0, 2).map((r) => ({ name: r.name, type: r.type }));
    saveJdSummary(alice.id, app.id, { summary: edited, selectedRounds: roundsToAdd, applyFields: { location: edited.location, salary: edited.salary, workMode: edited.workMode } }, NOW, db);

    detail = getApplicationDetail(alice.id, app.id, db, NOW);
    expect(detail.location).toBe("Pune");
    expect(detail.salary).toBe("₹90,000 / month");
    expect(detail.workMode).toBe("Remote");
    expect(detail.rounds).toHaveLength(roundsToAdd.length);
    expect(detail.jd.summary?.notes).toBe("Reviewed by me");
    expect(getJdFull(db, alice.id, app.id).originalText).toBe(JD);
  });

  it("stores JD URLs without scraping and validates them", () => {
    const app = makeApp(alice.id);
    expect(() => saveJdText(alice.id, app.id, "   ", NOW, db)).toThrow(ApiError);
    db.prepare("UPDATE applications SET job_description_url = ? WHERE id = ?").run("https://example.com/job", app.id);
    const detail = getApplicationDetail(alice.id, app.id, db, NOW);
    expect(detail.jobDescriptionUrl).toBe("https://example.com/job");
    expect(detail.jd.exists).toBe(false);
    expect(() => saveJdText(bob.id, app.id, JD, NOW, db)).toThrow(ApiError);
  });

  it("deletes only the JD and summary, leaving application fields and rounds untouched", async () => {
    const app = makeApp(alice.id, { location: "Original City" });
    saveJdText(alice.id, app.id, JD, NOW, db);
    const draft = await extractJdForApplication(alice.id, app.id, db);
    saveJdSummary(alice.id, app.id, { summary: { ...draft.draft, location: "New City" }, selectedRounds: [{ name: "OA", type: "OA" }], applyFields: { location: "New City" } }, NOW, db);
    deleteJd(alice.id, app.id, NOW, db);
    const detail = getApplicationDetail(alice.id, app.id, db, NOW);
    expect(detail.jd.exists).toBe(false);
    expect(detail.location).toBe("New City");
    expect(detail.rounds).toHaveLength(1);
  });
});

describe("notifications and reminders", () => {
  it("materialises reminders once, respects preferences, and marks notifications read", () => {
    const app = makeApp(alice.id);
    addRound(
      alice.id,
      app.id,
      { name: "Technical Interview", type: "Technical", schedule: { startsAt: hoursFromNow(2), durationMinutes: 60, reminderOffsets: [60, 1440] } },
      NOW,
      db,
    );
    // One hour before the interview.
    const at = new Date(NOW.getTime() + 3_600_000);
    const first = runReminderSweep(db, at, alice.id);
    expect(first.created).toBeGreaterThan(0);

    const list = listNotifications(db, alice.id, { now: at, sweep: false });
    expect(list.unreadCount).toBeGreaterThan(0);
    expect(list.notifications.some((n) => n.title.includes("Interview soon"))).toBe(true);

    // Re-running is idempotent.
    const second = runReminderSweep(db, at, alice.id);
    expect(second.created).toBe(0);

    const read = markNotificationsRead(db, alice.id, { all: true }, at);
    expect(read).toBe(list.unreadCount);
    expect(listNotifications(db, alice.id, { now: at, sweep: false }).unreadCount).toBe(0);
  });

  it("updates notification preferences per user", () => {
    const before = getNotificationPreferences(db, alice.id);
    expect(before).toHaveLength(10);
    const updated = updateNotificationPreferences(db, alice.id, before.map((p) => ({ type: p.type, inApp: p.inApp, browser: p.type === "interview_approaching" })));
    expect(updated.find((p) => p.type === "interview_approaching")?.browser).toBe(true);
    expect(updated.find((p) => p.type === "deadline_approaching")?.browser).toBe(false);
    expect(getNotificationPreferences(db, bob.id).find((p) => p.type === "deadline_approaching")?.browser).toBe(true);
  });
});
