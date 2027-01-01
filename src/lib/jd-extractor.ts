import { ROUND_TYPES } from "./constants";
import type { JdRoundSuggestion, JdSummary } from "./types";

export class JdExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JdExtractionError";
  }
}

export interface ExtractionResult {
  summary: JdSummary;
  engine: "ai" | "local";
  notice: string;
}

const SKILLS = [
  "JavaScript", "TypeScript", "Python", "Java", "C++", "C#", "Go", "Golang", "Rust", "Kotlin", "Swift", "PHP", "Ruby", "Scala",
  "HTML", "CSS", "Sass", "Tailwind CSS", "React", "React Native", "Next.js", "Angular", "Vue", "Svelte", "Redux", "Node.js", "Express",
  "NestJS", "Django", "Flask", "FastAPI", "Spring Boot", "REST API", "REST APIs", "GraphQL", "gRPC", "Microservices", "WebSockets",
  "SQL", "MySQL", "PostgreSQL", "MongoDB", "Redis", "DynamoDB", "Elasticsearch", "Kafka", "RabbitMQ", "Firebase", "Supabase",
  "AWS", "Azure", "GCP", "Google Cloud", "Docker", "Kubernetes", "Terraform", "Linux", "Git", "GitHub Actions", "CI/CD", "Jenkins",
  "Machine Learning", "Deep Learning", "NLP", "Computer Vision", "TensorFlow", "PyTorch", "scikit-learn", "Pandas", "NumPy", "LLM",
  "Generative AI", "Data Structures", "Algorithms", "System Design", "Distributed Systems", "Operating Systems", "Computer Networks",
  "DBMS", "OOP", "Object-Oriented Programming", "Unit Testing", "Jest", "Cypress", "Playwright", "Selenium", "Figma", "Agile", "Scrum",
  "Problem Solving", "Communication", "Leadership", "Analytical Skills", "Excel", "Power BI", "Tableau", "Spark", "Hadoop", "Airflow",
];

const PREFERRED_CUE = /\b(preferred|nice[\s-]to[\s-]have|good[\s-]to[\s-]have|bonus|plus|desirable|desired|advantage|added advantage)\b/i;
const REQUIRED_CUE = /\b(required|must[\s-]have|requirements?|qualifications?|proficien(?:t|cy)|strong|solid|hands[\s-]on|expertise|experience (?:in|with))\b/i;
const ACTION_VERBS = /^(build|develop|design|implement|collaborate|maintain|own|create|analy[sz]e|contribute|write|review|optimize|optimise|deploy|monitor|test|integrate|support|lead|partner|work|drive|deliver|architect|debug|improve|research|automate|translate|ship|manage)\b/i;

type SectionKind = "required" | "preferred" | "responsibilities" | "hiring" | "education" | "experience" | "other" | null;

interface LineInfo {
  raw: string;
  clean: string;
  section: SectionKind;
  inline: string | null;
}

const HEADINGS: Array<{ kind: Exclude<SectionKind, null>; pattern: RegExp }> = [
  { kind: "required", pattern: /^(required|minimum|basic|mandatory)?\s*(skills?|qualifications?|requirements?|technical skills?|what we(?:'| a)?re looking for|what you(?:'| b)?ll need|must[\s-]have[s]?|key skills?|competencies)\b/i },
  { kind: "preferred", pattern: /^(preferred|additional|good[\s-]to[\s-]have|nice[\s-]to[\s-]have|bonus)\s*(skills?|qualifications?|requirements?)?\b/i },
  { kind: "responsibilities", pattern: /^(key\s+)?(responsibilities|duties|what you(?:'| w)?ll do|what you will do|role (?:overview|description|and responsibilities)|about the role|the opportunity|your role|job (?:summary|description)|position overview)\b/i },
  { kind: "hiring", pattern: /^(hiring|selection|interview|recruitment|application)\s*(process|procedure|steps?)?\b/i },
  { kind: "education", pattern: /^(education|academic (?:qualifications?|requirements?)|educational qualifications?)\b/i },
  { kind: "experience", pattern: /^(experience|work experience|relevant experience|experience (?:required|requirements?))\b/i },
  { kind: "other", pattern: /^(about (?:us|the company|the team)|who we are|company (?:overview|profile)|benefits?|perks?|why join us|equal opportunity|our culture|life at)\b/i },
];

function splitHeading(line: string): { kind: SectionKind; inline: string | null } {
  if (line.length > 160) return { kind: null, inline: null };
  for (const { kind, pattern } of HEADINGS) {
    const match = pattern.exec(line);
    if (!match) continue;
    const rest = line.slice(match[0].length).replace(/^\s*[:\-–—]\s*/, "").trim();
    const afterTitle = line.slice(match[0].length).trim();
    // Treat as a heading when it ends at the matched title or has a short colon/bullet lead-in.
    if (!afterTitle || /^[:\-–—]/.test(afterTitle) || (rest.length > 0 && line.length < 70 && !/[.!?]$/.test(line))) {
      return { kind, inline: rest || null };
    }
  }
  return { kind: null, inline: null };
}

function analyzeLines(text: string): LineInfo[] {
  const result: LineInfo[] = [];
  let section: SectionKind = null;
  const rawLines = text.replace(/\r\n/g, "\n").split("\n");
  for (const rawLine of rawLines) {
    const clean = rawLine.replace(/^[\s•●▪◦*\-–—]+/, "").replace(/\s+/g, " ").trim();
    if (!clean) {
      result.push({ raw: rawLine, clean: "", section, inline: null });
      continue;
    }
    // Inline "Responsibilities: Build ..." style labels.
    const inlineHeading = /^(responsibilities|requirements|required skills|preferred skills|qualifications|hiring process|selection process|interview process)\s*[:\-–—]\s+(.+)$/i.exec(clean);
    if (inlineHeading) {
      const kind = splitHeading(`${inlineHeading[1]}:`).kind;
      if (kind) {
        section = kind;
        result.push({ raw: rawLine, clean, section, inline: inlineHeading[2].trim() });
        continue;
      }
    }
    const heading = splitHeading(clean);
    if (heading.kind) {
      section = heading.kind;
      result.push({ raw: rawLine, clean, section, inline: heading.inline });
      continue;
    }
    // Lines that look like a title (short, no ending punctuation) end the previous section only when clearly title-case.
    result.push({ raw: rawLine, clean, section, inline: null });
  }
  return result;
}

function stripBullet(text: string): string {
  return text.replace(/^[\s•●▪◦*\-–—]+/, "").replace(/^\d+[.)]\s*/, "").replace(/\s+/g, " ").trim();
}

function trimSnippet(text: string, max = 220): string {
  const clean = stripBullet(text).replace(/^[:\-–—]\s*/, "").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => stripBullet(s))
    .filter(Boolean);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasSkill(text: string, skill: string): boolean {
  const escaped = escapeRegex(skill);
  const re = new RegExp(`(?<![A-Za-z0-9+#])${escaped}(?![A-Za-z0-9+#])`, "i");
  return re.test(text);
}

function extractSkills(lines: LineInfo[], text: string): { required: string[]; preferred: string[] } {
  const required = new Set<string>();
  const preferred = new Set<string>();
  const sentences = splitSentences(text);
  const preferredSectionSentences = lines.filter((l) => l.section === "preferred").map((l) => l.inline ?? l.clean).filter(Boolean);

  // Skills mentioned inside a preferred block.
  for (const skill of SKILLS) {
    const inPreferredBlock = preferredSectionSentences.some((s) => hasSkill(s, skill));
    const inRequiredBlock = lines.some((l) => l.section === "required" && hasSkill(l.inline ?? l.clean, skill));
    if (inPreferredBlock && !inRequiredBlock) preferred.add(skill);
  }

  // Context classification across every sentence that names the skill explicitly.
  for (const skill of SKILLS) {
    if (preferred.has(skill)) continue;
    const mentions = sentences.filter((s) => hasSkill(s, skill));
    if (!mentions.length) continue;
    const requiredMention = mentions.some((s) => !PREFERRED_CUE.test(s) || REQUIRED_CUE.test(s));
    if (requiredMention) required.add(skill);
    else preferred.add(skill);
  }

  // Prefer canonical names when an alias was also found.
  if (required.has("Golang") && required.has("Go")) required.delete("Golang");
  if (required.has("REST APIs") && required.has("REST API")) required.delete("REST APIs");
  return { required: [...required].slice(0, 24), preferred: [...preferred].slice(0, 20) };
}

function findLabelValue(text: string, labels: string[]): string {
  const pattern = new RegExp(`^\\s*(?:${labels.join("|")})\\s*[:\\-–—]\\s*(.+)$`, "im");
  const match = pattern.exec(text);
  return match ? trimSnippet(match[1], 140) : "";
}

const KNOWN_CITIES = [
  "Bengaluru", "Bangalore", "Hyderabad", "Pune", "Mumbai", "Navi Mumbai", "Delhi", "New Delhi", "Gurugram", "Gurgaon", "Noida",
  "Chennai", "Kolkata", "Ahmedabad", "Jaipur", "Indore", "Coimbatore", "Kochi", "Trivandrum", "Thiruvananthapuram", "Chandigarh",
  "Mohali", "Visakhapatnam", "Mysuru", "Mysore", "Nagpur", "Remote",
];

function extractLocation(lines: LineInfo[], text: string, role: string, company: string): string {
  const labelled = findLabelValue(text, ["location", "job location", "work location", "office location", "based in", "base location"]);
  if (labelled) return labelled.replace(/\s*[|·].*$/, "").trim().slice(0, 120);
  const lowerNoHeader = `${company} ${role}`.toLowerCase();
  const haystack = text.replace(/\r/g, "");
  const found: string[] = [];
  for (const city of KNOWN_CITIES) {
    if (lowerNoHeader.includes(city.toLowerCase())) continue;
    const re = new RegExp(`(?<![A-Za-z])${escapeRegex(city)}(?![A-Za-z])`, "i");
    const match = re.exec(haystack);
    if (match && !found.some((f) => f.toLowerCase() === city.toLowerCase())) {
      // Skip city names that only occur inside a longer city ("New Delhi" vs "Delhi").
      if (city === "Delhi" && /New Delhi/i.test(haystack)) continue;
      if (city === "Bangalore" && found.includes("Bengaluru")) continue;
      found.push(city);
    }
  }
  return found.slice(0, 3).join(", ");
}

function extractSalary(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const cue = /(salary|stipend|compensation|ctc|package|pay\s*(?:range|scale)?|remuneration|per annum|per month|\blpa\b)/i;
  const money = /(₹|rs\.?\s?\d|inr\s?\d|\$\s?\d|usd\s?\d|€\s?\d|£\s?\d|\d+(?:\.\d+)?\s*(?:lpa|lakhs?|lacs?|k\b|per month|\/month|\/mo|pm\b|per annum|\/year|ctc))/i;
  for (const line of lines) {
    if (cue.test(line) && money.test(line)) return trimSnippet(line, 180);
  }
  for (const line of lines) {
    if (cue.test(line) && /\b(competitive|negotiable|as per (?:company )?standards|industry standard)\b/i.test(line)) return trimSnippet(line, 180);
  }
  return "";
}

function extractWorkMode(text: string): string {
  const labelled = findLabelValue(text, ["work mode", "mode of work", "workplace", "work arrangement", "work type", "location type", "remote policy"]);
  if (labelled) {
    if (/hybrid/i.test(labelled)) return "Hybrid";
    if (/(on[\s-]?site|in[\s-]?office|work from office|wfo)/i.test(labelled)) return "On-site";
    if (/(remote|work from home|wfh)/i.test(labelled)) return "Remote";
  }
  const clean = text.replace(/\b(no|not|without)\s+(?:remote|work from home|wfh)\b/gi, " ");
  const matches: Array<{ mode: string; index: number }> = [];
  const candidates: Array<[string, RegExp]> = [
    ["Hybrid", /\bhybrid\b/i],
    ["Remote", /\b(remote|work from home|wfh)\b/i],
    ["On-site", /\b(on[\s-]?site|in[\s-]?office|work from office|wfo)\b/i],
  ];
  for (const [mode, re] of candidates) {
    const m = re.exec(clean);
    if (m) matches.push({ mode, index: m.index });
  }
  matches.sort((a, b) => a.index - b.index);
  return matches[0]?.mode ?? "";
}

function extractExperience(sentences: string[]): string {
  const years = /(\b\d{1,2}\+?\s*(?:[-–—]|to)\s*\d{1,2}\+?\s*years?\b|\b\d{1,2}\+?\s*years?\b)/i;
  const fresher = /\b(fresher|fresh graduate|entry[\s-]level|0\s*[-–]\s*[12]\s*years?|no prior experience)\b/i;
  for (const s of sentences) {
    if (years.test(s) && /(experience|exp\b|year)/i.test(s)) return trimSnippet(s, 240);
  }
  for (const s of sentences) {
    if (fresher.test(s)) return trimSnippet(s, 240);
  }
  return "";
}

function extractEducation(sentences: string[], lines: LineInfo[]): string {
  const edu = /\b(b\.?\s?tech|b\.?\s?e\.?\b|m\.?\s?tech|m\.?\s?e\.?\b|mca|bca|b\.?\s?sc|m\.?\s?sc|bachelor(?:'s)?|master(?:'s)?|undergraduate|post[\s-]?graduate|degree|graduat(?:e|ing|ion))\b/i;
  for (const line of lines) {
    if (line.section === "education" && (line.inline || line.clean)) {
      if (!/^education/i.test(line.clean)) return trimSnippet(line.inline ?? line.clean, 240);
    }
  }
  for (const s of sentences) {
    if (edu.test(s) && !/master'?s degree (?:in|of) (?:business|public)/i.test(s)) return trimSnippet(s, 240);
  }
  return "";
}

function sectionItems(lines: LineInfo[], section: SectionKind, max = 10): string[] {
  const items: string[] = [];
  let current: LineInfo | null = null;
  const flush = () => {
    if (!current) return;
    const body = (current.inline ?? current.clean).trim();
    if (!body) return;
    // A long paragraph is split into sentences; bullets stay as individual items.
    if (body.length > 180) {
      for (const s of splitSentences(body)) items.push(trimSnippet(s, 240));
    } else {
      items.push(trimSnippet(body, 240));
    }
  };
  for (const line of lines) {
    if (line.section === section) {
      if (current && current.section === section) {
        // consecutive lines in the same section append as separate items
      }
      flush();
      current = line;
    } else if (line.clean === "") {
      // keep collecting across blank lines inside a section
    } else {
      flush();
      current = null;
    }
  }
  flush();
  const unique = [...new Set(items.filter((item) => item.length > 2))];
  return unique.slice(0, max);
}

function extractHiringProcess(lines: LineInfo[], sentences: string[]): string[] {
  const fromSection = sectionItems(lines, "hiring", 10).map(stripBullet).filter(Boolean);
  let result: string[] = [];
  if (fromSection.length === 1 && /(→|->|;|\d[.)]\s)/.test(fromSection[0])) {
    const parts = fromSection[0].split(/\s*(?:→|->|;)\s*|\s+\d[.)]\s+/).map(stripBullet).filter(Boolean);
    result = parts.slice(0, 8);
  } else if (fromSection.length) {
    result = fromSection.slice(0, 8);
  } else {
    for (const s of sentences) {
      if (/(hiring|selection|interview|recruitment) process|rounds? of interviews?|selection procedure/i.test(s) && s.length < 300) {
        result.push(trimSnippet(s, 220));
        if (result.length >= 3) break;
      }
    }
  }
  return [...new Set(result)].slice(0, 8);
}

export function deriveLikelyRounds(hiringLines: string[], text: string): JdRoundSuggestion[] {
  const source = hiringLines.length ? hiringLines : splitSentences(text).filter((s) => /\b(round|interview|assessment|test|assignment|hackathon|group discussion)\b/i.test(s));
  const found: JdRoundSuggestion[] = [];
  const seen = new Set<string>();
  const add = (name: string, type: string) => {
    const key = `${type}:${name.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ name, type, reason: "Mentioned in the job description" });
  };
  for (const raw of source) {
    const line = stripBullet(raw);
    if (!line) continue;
    let matched = false;
    if (/(online assessment|online test|coding test|aptitude test|aptitude round|written test|screening test|hackerrank|codility|testgorilla|\boa\b)/i.test(line)) {
      add("Online Assessment", "OA");
      matched = true;
    }
    if (/(take[\s-]?home|assignment|coding challenge|case study|project submission|homework)/i.test(line)) {
      add("Assignment", "Assignment");
      matched = true;
    }
    if (/(group discussion|\bgd\b)/i.test(line)) {
      add("Group Discussion", "GD");
      matched = true;
    }
    if (/hackathon/i.test(line)) {
      add("Hackathon", "Hackathon");
      matched = true;
    }
    if (/(managerial|hiring manager|management round|leadership interview)/i.test(line)) {
      add("Managerial Round", "Managerial");
      matched = true;
    }
    if (/(technical interview|coding interview|technical round|technical discussion|dsa round|data structures|system design round|machine coding)/i.test(line)) {
      add("Technical Interview", "Technical");
      matched = true;
    }
    if (/(\bhr\b|human resources|behavioral|behavioural|culture fit|people round|hr interview|hr round)/i.test(line)) {
      add("HR Round", "HR");
      matched = true;
    }
    if (!matched && /\b(round|interview)\b/i.test(line) && line.length <= 110 && !/process|eligib|apply|shortlist/i.test(line)) {
      const name = line.replace(/^(first|second|third|final|round\s*\d+|\d+[.)])\s*[:\-–—]?\s*/i, "").trim() || line;
      if (name && name.length <= 80) add(name.charAt(0).toUpperCase() + name.slice(1), "Other");
    }
    if (found.length > 0 && found.every((f) => f.type !== "Technical" && f.type !== "HR") && found.length >= 4) break;
  }
  // Guard against noisy "interview" lines when no explicit hiring process exists.
  if (!hiringLines.length) {
    return found.filter((f) => f.type !== "Other" || /\b(first|second|third|final|technical|managerial)\b/i.test(f.name)).slice(0, 6);
  }
  return found.slice(0, 6);
}

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "your", "you", "will", "are", "our", "have", "has", "was", "were", "not",
  "but", "can", "all", "any", "who", "how", "what", "when", "where", "which", "their", "they", "them", "into", "onto", "than", "then",
  "there", "here", "about", "across", "also", "been", "being", "both", "each", "more", "most", "other", "some", "such", "through",
  "under", "over", "while", "within", "without", "would", "should", "could", "may", "might", "must", "able", "work", "working", "role",
  "team", "teams", "company", "job", "candidate", "candidates", "skills", "experience", "requirements", "responsibilities", "including",
  "etc", "using", "use", "used", "well", "years", "year", "new", "one", "two", "three", "get", "make", "like", "need", "needs", "join",
  "looking", "help", "build", "building", "develop", "developing", "strong", "good", "excellent", "ability", "knowledge", "understanding",
]);

function extractKeywords(text: string, company: string, role: string): string[] {
  const counts = new Map<string, number>();
  const ignore = new Set<string>([...company.toLowerCase().split(/\W+/), ...role.toLowerCase().split(/\W+/)].filter((w) => w.length > 2));
  const words = text.toLowerCase().match(/[a-z][a-z+#.\-]{2,}/g) ?? [];
  for (const raw of words) {
    const word = raw.replace(/^[.\-]+|[.\-]+$/g, "");
    if (word.length < 3 || STOPWORDS.has(word) || ignore.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([word]) => word);
}

function extractResponsibilities(lines: LineInfo[], text: string): string[] {
  const fromSection = sectionItems(lines, "responsibilities", 10);
  if (fromSection.length) return fromSection.slice(0, 8);
  const found: string[] = [];
  for (const line of lines) {
    const candidate = line.inline ?? line.clean;
    if (candidate && ACTION_VERBS.test(candidate) && candidate.length <= 260) {
      found.push(trimSnippet(candidate, 240));
      if (found.length >= 6) break;
    }
  }
  if (found.length) return found;
  return [];
}

export function extractJdLocally(text: string, companyName: string, role: string): JdSummary {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\t/g, " ").trim();
  const lines = analyzeLines(normalized);
  const sentences = splitSentences(normalized);
  const skills = extractSkills(lines, normalized);
  const responsibilities = extractResponsibilities(lines, normalized);
  const hiringProcess = extractHiringProcess(lines, sentences);
  const likelyRounds = deriveLikelyRounds(hiringProcess, normalized);
  return {
    requiredSkills: skills.required,
    preferredSkills: skills.preferred,
    experience: extractExperience(sentences),
    education: extractEducation(sentences, lines),
    responsibilities,
    location: extractLocation(lines, normalized, role, companyName),
    salary: extractSalary(normalized),
    workMode: extractWorkMode(normalized),
    hiringProcess,
    likelyRounds,
    keywords: extractKeywords(normalized, companyName, role),
    notes: "",
    engine: "local",
    generatedAt: new Date().toISOString(),
  };
}

function stringArray(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.replace(/\s+/g, " ").trim().slice(0, maxLen);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeSummary(raw: unknown, engine: "ai" | "local"): JdSummary {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const text = (key: string, max: number) => (typeof obj[key] === "string" ? obj[key].replace(/\s+/g, " ").trim().slice(0, max) : "");
  const roundsRaw = Array.isArray(obj.likelyRounds) ? obj.likelyRounds : [];
  const likelyRounds: JdRoundSuggestion[] = [];
  for (const item of roundsRaw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim().slice(0, 80) : "";
    if (!name) continue;
    const type = typeof r.type === "string" && (ROUND_TYPES as readonly string[]).includes(r.type) ? r.type : "Other";
    likelyRounds.push({
      name,
      type,
      reason: typeof r.reason === "string" ? r.reason.trim().slice(0, 180) : "Mentioned in the job description",
    });
    if (likelyRounds.length >= 8) break;
  }
  return {
    requiredSkills: stringArray(obj.requiredSkills, 30, 80),
    preferredSkills: stringArray(obj.preferredSkills, 30, 80),
    experience: text("experience", 300),
    education: text("education", 300),
    responsibilities: stringArray(obj.responsibilities, 12, 320),
    location: text("location", 160),
    salary: text("salary", 200),
    workMode: text("workMode", 60),
    hiringProcess: stringArray(obj.hiringProcess, 12, 300),
    likelyRounds,
    keywords: stringArray(obj.keywords, 20, 60),
    notes: text("notes", 1000),
    engine,
    generatedAt: new Date().toISOString(),
  };
}

const SYSTEM_PROMPT = `You extract structured facts from a job description for a personal application tracker.
Rules:
- Use ONLY information explicitly present in the job description. Never guess or invent skills, dates, salary, location, rounds or process steps.
- If a field is not stated, return an empty string or empty array.
- "likelyRounds" must list only rounds mentioned in the JD. Use type one of: OA, Technical, HR, Assignment, Managerial, GD, Hackathon, Other.
- Return one JSON object with exactly these keys: requiredSkills (string[]), preferredSkills (string[]), experience (string), education (string), responsibilities (string[]), location (string), salary (string), workMode (string: Remote|Hybrid|On-site|""), hiringProcess (string[]), likelyRounds ([{name, type, reason}]), keywords (string[]), notes (string).
- Keep each array concise (max 12 items). No markdown, no commentary.`;

async function extractWithAi(text: string, companyName: string, role: string): Promise<JdSummary> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new JdExtractionError("AI_NOT_CONFIGURED");
  const base = (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
  // Keep the request bounded for very long JDs; the complete original text is preserved untouched in the database.
  const maxChars = 48_000;
  const inputText = text.length > maxChars ? `${text.slice(0, maxChars)}\n\n[Job description truncated for extraction input]` : text;
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Company: ${companyName}\nRole: ${role}\n\nJOB DESCRIPTION:\n${inputText}` },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`AI provider returned ${response.status}: ${detail.slice(0, 200)}`);
  }
  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI provider returned an empty response.");
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  return sanitizeSummary(JSON.parse(cleaned), "ai");
}

export async function extractJd(input: { originalText: string; companyName: string; role: string }): Promise<ExtractionResult> {
  const text = input.originalText.replace(/\r\n/g, "\n").trim();
  if (text.length < 40) {
    throw new JdExtractionError("There isn't enough job-description text to extract from. The original content is preserved — add more text or edit the summary manually.");
  }
  const local = extractJdLocally(text, input.companyName, input.role);
  if (process.env.OPENAI_API_KEY?.trim()) {
    try {
      const ai = await extractWithAi(text, input.companyName, input.role);
      return {
        summary: ai,
        engine: "ai",
        notice: "Extracted with the configured AI provider. Review every field before saving — nothing is saved until you confirm.",
      };
    } catch (error) {
      console.error("[karo] AI JD extraction failed; falling back to local extractor:", error);
      return {
        summary: local,
        engine: "local",
        notice: "The AI provider was unavailable, so KARO used its built-in local extractor. Review every field before saving — nothing is saved until you confirm.",
      };
    }
  }
  return {
    summary: local,
    engine: "local",
    notice: "Extracted with KARO's built-in local extractor (no AI provider configured). It only reads text explicitly present in the JD. Review every field before saving.",
  };
}
