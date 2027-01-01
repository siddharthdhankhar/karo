/**
 * Company name standardization is a suggestion only. KARO stores exactly what
 * the user confirms and never blocks a manual override.
 */

const CANONICAL: Record<string, string> = {
  "tcs": "TCS",
  "tata consultancy services": "TCS",
  "infosys": "Infosys",
  "infosys technologies": "Infosys",
  "wipro": "Wipro",
  "hcl": "HCLTech",
  "hcl tech": "HCLTech",
  "hcl technologies": "HCLTech",
  "tech mahindra": "Tech Mahindra",
  "accenture": "Accenture",
  "capgemini": "Capgemini",
  "cognizant": "Cognizant",
  "deloitte": "Deloitte",
  "ey": "EY",
  "ernst & young": "EY",
  "kpmg": "KPMG",
  "pwc": "PwC",
  "pricewaterhousecoopers": "PwC",
  "google": "Google",
  "alphabet": "Google",
  "microsoft": "Microsoft",
  "msft": "Microsoft",
  "amazon": "Amazon",
  "amazon web services": "Amazon Web Services",
  "aws": "Amazon Web Services",
  "apple": "Apple",
  "meta": "Meta",
  "facebook": "Meta",
  "netflix": "Netflix",
  "adobe": "Adobe",
  "salesforce": "Salesforce",
  "oracle": "Oracle",
  "ibm": "IBM",
  "intel": "Intel",
  "nvidia": "NVIDIA",
  "qualcomm": "Qualcomm",
  "samsung": "Samsung",
  "uber": "Uber",
  "airbnb": "Airbnb",
  "stripe": "Stripe",
  "atlassian": "Atlassian",
  "flipkart": "Flipkart",
  "swiggy": "Swiggy",
  "zomato": "Zomato",
  "phonepe": "PhonePe",
  "paytm": "Paytm",
  "razorpay": "Razorpay",
  "zerodha": "Zerodha",
  "cred": "CRED",
  "meesho": "Meesho",
  "ola": "Ola",
  "oyo": "OYO",
  "goldman sachs": "Goldman Sachs",
  "jpmorgan": "JPMorgan Chase",
  "jp morgan": "JPMorgan Chase",
  "jpmorgan chase": "JPMorgan Chase",
  "morgan stanley": "Morgan Stanley",
  "deutsche bank": "Deutsche Bank",
  "barclays": "Barclays",
  "hsbc": "HSBC",
  "american express": "American Express",
  "amex": "American Express",
  "visa": "Visa",
  "mastercard": "Mastercard",
  "paypal": "PayPal",
  "servicenow": "ServiceNow",
  "workday": "Workday",
  "snowflake": "Snowflake",
  "databricks": "Databricks",
  "openai": "OpenAI",
  "anthropic": "Anthropic",
  "tesla": "Tesla",
  "spacex": "SpaceX",
  "linkedin": "LinkedIn",
  "twitter": "X",
  "x": "X",
  "snap": "Snap",
  "snapchat": "Snap",
  "pinterest": "Pinterest",
  "reddit": "Reddit",
  "dropbox": "Dropbox",
  "zoom": "Zoom",
  "slack": "Slack",
  "shopify": "Shopify",
  "twilio": "Twilio",
  "datadog": "Datadog",
  "cloudflare": "Cloudflare",
  "mongodb": "MongoDB",
  "github": "GitHub",
  "gitlab": "GitLab",
  "postman": "Postman",
  "browserstack": "BrowserStack",
  "freshworks": "Freshworks",
  "zoho": "Zoho",
  "groww": "Groww",
  "zepto": "Zepto",
  "blinkit": "Blinkit",
  "jupiter": "Jupiter",
  "navi": "Navi",
  "turing": "Turing",
  "de shaw": "DE Shaw",
  "d. e. shaw": "DE Shaw",
  "arcesium": "Arcesium",
  "medianet": "Media.net",
  "media.net": "Media.net",
};

const SUFFIXES = [
  "incorporated",
  "corporation",
  "private limited",
  "pvt ltd",
  "pvt. ltd.",
  "pvt limited",
  "limited",
  "ltd",
  "inc",
  "llc",
  "corp",
  "co",
  "india",
  "global",
  "technologies",
  "technology",
  "solutions",
  "labs",
  "software",
  "systems",
  "services",
];

export function cleanWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function normalizeCompanyKey(name: string): string {
  let key = cleanWhitespace(name)
    .toLowerCase()
    .replace(/[.,'"()&]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Strip common legal/regional suffixes one at a time, keeping at least one token.
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of SUFFIXES) {
      const padded = ` ${suffix}`;
      if (key.endsWith(padded) && key.length > padded.length + 1) {
        key = key.slice(0, -padded.length).trim();
        changed = true;
      }
    }
  }
  return key.replace(/\s+/g, " ");
}

export function normalizeRoleKey(role: string): string {
  return cleanWhitespace(role).toLowerCase().replace(/[.\-–—/]/g, " ").replace(/\s+/g, " ");
}

export function standardizeCompany(raw: string): string {
  const cleaned = cleanWhitespace(raw);
  if (!cleaned) return "";
  const direct = CANONICAL[cleaned.toLowerCase()];
  if (direct) return direct;

  const key = normalizeCompanyKey(cleaned);
  if (CANONICAL[key]) return CANONICAL[key];

  // Try matching a canonical key without suffixes.
  for (const [alias, canonical] of Object.entries(CANONICAL)) {
    if (normalizeCompanyKey(alias) === key && key.length >= 2) return canonical;
  }
  return cleaned;
}

export function companySuggestion(raw: string): { suggestion: string; changed: boolean } {
  const cleaned = cleanWhitespace(raw);
  if (!cleaned) return { suggestion: "", changed: false };
  const suggestion = standardizeCompany(cleaned);
  return { suggestion, changed: suggestion !== cleaned };
}
