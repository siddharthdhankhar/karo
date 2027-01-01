import type {
  ApplicationStatus,
  ApplicationType,
  EventStatus,
  EventType,
  NotificationType,
  OfferStatus,
  Priority,
  RoundStatus,
  RoundType,
} from "./constants";

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  onboarded: boolean;
  timezone: string;
  focus: string;
  followUpDays: number;
  hasPassword: boolean;
  createdAt: string;
}

export interface ResumeSnapshot {
  resumeId: string;
  name: string;
  version: string | null;
  documentId: string | null;
  fileName: string | null;
  mimeType: string | null;
  size: number | null;
  isMaster?: boolean;
}

export interface ResumeItem {
  id: string;
  name: string;
  version: string | null;
  isMaster: boolean;
  documentId: string | null;
  fileName: string | null;
  mimeType: string | null;
  size: number | null;
  createdAt: string;
  updatedAt: string;
  usageCount: number;
}

export interface DocumentItem {
  id: string;
  applicationId: string | null;
  category: string;
  name: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface ExternalLinkItem {
  id: string;
  label: string;
  url: string;
  category: string;
  createdAt: string;
}

export interface RoundEventItem {
  id: string;
  type: EventType | string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  durationMinutes: number | null;
  location: string | null;
  meetingLink: string | null;
  notes: string;
  status: EventStatus;
  reminderOffsets: number[];
  originalStartsAt: string | null;
  rescheduledCount: number;
  completedAt: string | null;
}

export interface RoundItem {
  id: string;
  applicationId: string;
  name: string;
  type: RoundType | string;
  customType: string | null;
  position: number;
  status: RoundStatus;
  notes: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  event: RoundEventItem | null;
}

export interface EventSource {
  source: "event" | "deadline" | "offer_deadline";
}

export interface EventItem extends RoundEventItem, EventSource {
  applicationId: string;
  companyName: string;
  role: string;
  roundId: string | null;
  roundName: string | null;
  allDay: boolean;
  createdAt: string | null;
}

export interface DeadlineInfo {
  deadline: string | null;
  deadlineType: "known" | "none" | "unknown";
}

export interface OfferItem {
  id: string;
  offerDate: string | null;
  position: string | null;
  compensation: string | null;
  joiningDate: string | null;
  acceptanceDeadline: string | null;
  offerStatus: OfferStatus;
  /** Pending offers past their acceptance deadline are shown as Expired without mutating stored data. */
  effectiveStatus: OfferStatus;
  expired: boolean;
  notes: string;
  updatedAt: string;
}

export interface AutoPriority {
  level: Priority;
  score: number;
  reason: string;
  factors: string[];
}

export interface NextEventSummary {
  id: string;
  source: "event" | "deadline" | "offer_deadline";
  type: string;
  title: string;
  startsAt: string;
  status: EventStatus;
  roundId: string | null;
}

export interface ApplicationCard {
  id: string;
  companyName: string;
  role: string;
  applicationType: ApplicationType;
  status: ApplicationStatus;
  previousStatus: string | null;
  priority: Priority;
  autoPriority: AutoPriority;
  jobDescriptionUrl: string | null;
  location: string | null;
  salary: string | null;
  workMode: string;
  dateApplied: string | null;
  deadline: string | null;
  deadlineType: "known" | "none" | "unknown";
  sourceType: "On-campus" | "Off-campus";
  sourceDetail: string | null;
  referral: string | null;
  contactPerson: string | null;
  contactEmail: string | null;
  resumeId: string | null;
  resumeSnapshot: ResumeSnapshot | null;
  offerEffectiveStatus: OfferStatus | null;
  nextEvent: NextEventSummary | null;
  overdueEventCount: number;
  completedRounds: number;
  totalRounds: number;
  roundCount: number;
  eventCount: number;
  inactiveDays: number;
  needsAttention: boolean;
  attentionReason: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  archivedAt: string | null;
  deletedAt: string | null;
}

export interface ActivityItem {
  id: string;
  applicationId: string | null;
  roundId: string | null;
  eventId: string | null;
  type: string;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  companyName?: string | null;
  role?: string | null;
}

export interface JdRoundSuggestion {
  name: string;
  type: RoundType | string;
  reason: string;
}

export interface JdSummary {
  requiredSkills: string[];
  preferredSkills: string[];
  experience: string;
  education: string;
  responsibilities: string[];
  location: string;
  salary: string;
  workMode: string;
  hiringProcess: string[];
  likelyRounds: JdRoundSuggestion[];
  keywords: string[];
  notes: string;
  engine: "ai" | "local";
  generatedAt: string;
}

export interface JdMeta {
  exists: boolean;
  sourceType: "text" | "file" | "url" | null;
  originalUrl: string | null;
  originalFileName: string | null;
  documentId: string | null;
  hasOriginalText: boolean;
  originalTextLength: number;
  extractionStatus: "none" | "succeeded" | "failed";
  extractionEngine: "ai" | "local" | null;
  extractionError: string | null;
  extractedAt: string | null;
  summaryUpdatedAt: string | null;
  summary: JdSummary | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ApplicationDetail extends ApplicationCard {
  notes: string;
  offer: OfferItem | null;
  jd: JdMeta;
  rounds: RoundItem[];
  events: EventItem[];
  documents: DocumentItem[];
  links: ExternalLinkItem[];
  activities: ActivityItem[];
  followUpSuggestion: string | null;
}

export interface ApplicationListResponse {
  applications: ApplicationCard[];
  total: number;
  counts: {
    all: number;
    byStatus: Record<string, number>;
    byType: Record<string, number>;
    byPriority: Record<string, number>;
  };
  generatedAt: string;
}

export interface DuplicateMatch {
  id: string;
  companyName: string;
  role: string;
  status: string;
  createdAt: string;
}

export interface DuplicateCheckResponse {
  duplicates: DuplicateMatch[];
  message: string | null;
}

export interface AttentionItem {
  id: string;
  kind: "event" | "deadline" | "offer" | "inactivity" | "outcome";
  severity: "high" | "medium";
  title: string;
  reason: string;
  applicationId: string;
  companyName: string;
  role: string;
  eventId: string | null;
  dueAt: string | null;
}

export interface DashboardStats {
  activeApplications: number;
  interviewing: number;
  offers: number;
  upcomingWeek: number;
  needsAttention: number;
  roundsCompletedThisWeek: number;
}

export interface DashboardData {
  generatedAt: string;
  timezone: string;
  todayKey: string;
  today: EventItem[];
  upcoming: EventItem[];
  needsAttention: AttentionItem[];
  recentChanges: ActivityItem[];
  stats: DashboardStats;
  activeApplications: ApplicationCard[];
}

export interface CalendarData {
  generatedAt: string;
  timezone: string;
  events: EventItem[];
  upcoming: EventItem[];
}

export interface NotificationItem {
  id: string;
  applicationId: string | null;
  eventId: string | null;
  roundId: string | null;
  type: NotificationType | string;
  title: string;
  body: string;
  actionUrl: string | null;
  deliverInApp: boolean;
  deliverBrowser: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreferenceItem {
  type: NotificationType;
  label: string;
  description: string;
  inApp: boolean;
  browser: boolean;
}

export interface NotificationListResponse {
  notifications: NotificationItem[];
  unreadCount: number;
  generatedAt: string;
}

export interface SearchResponse {
  query: string;
  results: ApplicationCard[];
  total: number;
}

export interface ApiErrorBody {
  error: string;
  code?: string;
  details?: unknown;
  duplicates?: DuplicateMatch[];
}
