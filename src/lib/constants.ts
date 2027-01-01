export const APPLICATION_STATUSES = [
  "Saved",
  "Applied",
  "In Progress",
  "Interviewing",
  "Offer",
  "Rejected",
  "Withdrawn",
  "On Hold",
  "No Response",
  "Cancelled",
  "Archived",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** Statuses a user can pick directly in add/edit forms (Archived has its own action). */
export const SELECTABLE_STATUSES = [
  "Saved",
  "Applied",
  "In Progress",
  "Interviewing",
  "Offer",
  "Rejected",
  "Withdrawn",
  "On Hold",
  "No Response",
  "Cancelled",
] as const;

export const PRIMARY_STATUSES = [
  "Saved",
  "Applied",
  "In Progress",
  "Interviewing",
  "Offer",
  "Rejected",
  "Withdrawn",
] as const;

export const APPLICATION_TYPES = ["Internship", "Placement / Full-time"] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export const WORK_MODES = ["On-site", "Hybrid", "Remote", "Unspecified"] as const;
export const PRIORITIES = ["High", "Medium", "Low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const SOURCE_TYPES = ["On-campus", "Off-campus"] as const;
export const DEADLINE_TYPES = ["known", "none", "unknown"] as const;

export const ROUND_TYPES = [
  "OA",
  "Technical",
  "HR",
  "Assignment",
  "Managerial",
  "GD",
  "Hackathon",
  "Other",
] as const;
export type RoundType = (typeof ROUND_TYPES)[number];

export const ROUND_STATUSES = ["pending", "scheduled", "completed", "missed", "cancelled"] as const;
export type RoundStatus = (typeof ROUND_STATUSES)[number];

export const EVENT_TYPES = [
  "Interview",
  "Technical",
  "HR",
  "Managerial",
  "OA",
  "Assessment",
  "Assignment",
  "GD",
  "Hackathon",
  "Deadline",
  "Offer deadline",
  "Other",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_STATUSES = ["scheduled", "completed", "missed", "cancelled"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const OFFER_STATUSES = ["Pending", "Accepted", "Declined", "Expired"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export const DOCUMENT_CATEGORIES = [
  "Resume",
  "JD",
  "Cover Letter",
  "OA Instructions",
  "Assignment",
  "Offer Letter",
  "Other",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const UPLOAD_DOCUMENT_CATEGORIES = [
  "Cover Letter",
  "OA Instructions",
  "Assignment",
  "Offer Letter",
  "Other",
] as const;

export const LINK_CATEGORIES = [
  "Application portal",
  "OA portal",
  "Interview link",
  "Coding platform",
  "Recruiter LinkedIn",
  "Other",
] as const;

export const DEFAULT_REMINDER_OFFSETS = [1440, 60];
export const REMINDER_OPTIONS = [
  { value: 10080, label: "1 week before" },
  { value: 4320, label: "3 days before" },
  { value: 1440, label: "1 day before" },
  { value: 360, label: "6 hours before" },
  { value: 60, label: "1 hour before" },
  { value: 15, label: "15 minutes before" },
] as const;

export type NotificationType =
  | "deadline_approaching"
  | "oa_scheduled"
  | "interview_scheduled"
  | "interview_approaching"
  | "next_round_scheduled"
  | "follow_up_reminder"
  | "daily_summary"
  | "weekly_summary"
  | "offer_deadline"
  | "schedule_change";

export interface NotificationTypeMeta {
  type: NotificationType;
  label: string;
  description: string;
  defaultInApp: boolean;
  defaultBrowser: boolean;
}

export const NOTIFICATION_TYPES: NotificationTypeMeta[] = [
  {
    type: "deadline_approaching",
    label: "Application deadline approaching",
    description: "When a saved deadline for an application is coming up.",
    defaultInApp: true,
    defaultBrowser: true,
  },
  {
    type: "oa_scheduled",
    label: "OA scheduled",
    description: "When an online assessment is added or about to start.",
    defaultInApp: true,
    defaultBrowser: true,
  },
  {
    type: "interview_scheduled",
    label: "Interview scheduled",
    description: "When an interview or interview-style round is put on your calendar.",
    defaultInApp: true,
    defaultBrowser: true,
  },
  {
    type: "interview_approaching",
    label: "Interview approaching",
    description: "Reminders before an interview, technical, HR or managerial round.",
    defaultInApp: true,
    defaultBrowser: true,
  },
  {
    type: "next_round_scheduled",
    label: "Next round scheduled",
    description: "When an assignment, GD, hackathon or other next round is scheduled or due.",
    defaultInApp: true,
    defaultBrowser: true,
  },
  {
    type: "follow_up_reminder",
    label: "Follow-up reminder",
    description: "When an active application has been quiet for your follow-up window.",
    defaultInApp: true,
    defaultBrowser: false,
  },
  {
    type: "daily_summary",
    label: "Daily upcoming-events summary",
    description: "A morning digest of recruitment events for today and tomorrow.",
    defaultInApp: true,
    defaultBrowser: false,
  },
  {
    type: "weekly_summary",
    label: "Weekly placement summary",
    description: "A Monday overview of your applications and the week ahead.",
    defaultInApp: true,
    defaultBrowser: false,
  },
  {
    type: "offer_deadline",
    label: "Offer deadline",
    description: "When an offer acceptance deadline is approaching.",
    defaultInApp: true,
    defaultBrowser: true,
  },
  {
    type: "schedule_change",
    label: "Schedule change",
    description: "When an event, round or deadline is rescheduled or cancelled.",
    defaultInApp: true,
    defaultBrowser: true,
  },
];

export const NOTIFICATION_TYPE_MAP: Record<NotificationType, NotificationTypeMeta> = Object.fromEntries(
  NOTIFICATION_TYPES.map((item) => [item.type, item]),
) as Record<NotificationType, NotificationTypeMeta>;

export const ROUND_TEMPLATES = [
  {
    id: "internship",
    name: "Internship",
    description: "A common internship sequence. Add only the rounds that apply to you.",
    rounds: [
      { name: "Online Assessment", type: "OA" as RoundType },
      { name: "Technical Interview", type: "Technical" as RoundType },
      { name: "HR Round", type: "HR" as RoundType },
    ],
  },
  {
    id: "placement",
    name: "Placement",
    description: "A full-time sequence covering assessment through HR.",
    rounds: [
      { name: "Online Assessment", type: "OA" as RoundType },
      { name: "Technical Interview", type: "Technical" as RoundType },
      { name: "Managerial Round", type: "Managerial" as RoundType },
      { name: "HR Round", type: "HR" as RoundType },
    ],
  },
  {
    id: "custom",
    name: "Custom",
    description: "Start with one blank round and name it yourself.",
    rounds: [{ name: "", type: "Other" as RoundType }],
  },
] as const;

export const INTERVIEW_EVENT_TYPES: string[] = ["Interview", "Technical", "HR", "Managerial"];

export function isInterviewEventType(type: string): boolean {
  return INTERVIEW_EVENT_TYPES.includes(type);
}

export function roundTypeToEventType(type: string): EventType {
  if (type === "OA" || type === "Technical" || type === "HR" || type === "Assignment" || type === "GD" || type === "Hackathon" || type === "Managerial") {
    return type;
  }
  return "Other";
}

export function eventNotificationType(eventType: string, approaching: boolean): NotificationType {
  if (isInterviewEventType(eventType)) {
    return approaching ? "interview_approaching" : "interview_scheduled";
  }
  if (eventType === "OA" || eventType === "Assessment") {
    return "oa_scheduled";
  }
  return "next_round_scheduled";
}

export function statusTone(status: string): "neutral" | "accent" | "blue" | "violet" | "green" | "red" | "amber" | "muted" {
  switch (status) {
    case "Saved":
      return "neutral";
    case "Applied":
      return "blue";
    case "In Progress":
      return "accent";
    case "Interviewing":
      return "violet";
    case "Offer":
      return "green";
    case "Rejected":
    case "Cancelled":
      return "red";
    case "Withdrawn":
    case "No Response":
      return "muted";
    case "On Hold":
    case "Archived":
      return "amber";
    default:
      return "neutral";
  }
}

export function priorityTone(priority: string): "red" | "amber" | "muted" {
  if (priority === "High") return "red";
  if (priority === "Medium") return "amber";
  return "muted";
}
