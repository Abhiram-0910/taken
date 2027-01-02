/**
 * src/lib/evidence.ts — Pure functions for evidence bodies and report generation.
 *
 * Built from REAL API shapes captured in A0 (2026-11-10):
 *
 * domains:  { details: { domains: [{ tld, domain, status, method, error }] } }
 * social:   { details: { social: [{ platform, url, status, confidence, error }] } }
 * appstore: { details: { matches: [{ name, bundleId, url }] } }
 * playstore:{ details: { matches: [{ bundleId, url }] } }  ← no name/developer yet
 * github:   { details: { userTaken, repoMatches: [{ name, url, stars }] } }
 * linguistic:{ details: { findings: [{ language, severity, concern }] } }
 * trademark: { details: { searchUrl, note } }
 */

import {
  icannLookupUrl,
  githubProfileUrl,
  xProfileUrl,
  instagramProfileUrl,
  appStoreSearchUrl,
  playStoreSearchUrl,
  usptoSearchUrl,
  euipoSearchUrl,
  wipoSearchUrl,
  ipIndiaSearchUrl,
} from "./links";

// ── Types ────────────────────────────────────────────────────────────────────

export interface DomainItem {
  tld: string;
  domain: string;
  status: "available" | "taken" | "unverified";
  method: string;
  error?: string | null;
}

export interface SocialItem {
  platform: string;
  url: string;
  status: "available" | "taken" | "unverified" | "manual_check_required";
  confidence: number;
  error?: string | null;
}

export interface AppMatch {
  name?: string;
  developer?: string;
  bundleId?: string;
  url?: string;
}

export interface RepoMatch {
  name: string;
  url: string;
  stars: number;
}

export interface LinguisticFinding {
  language: string;
  severity: string;
  concern: string;
}

export interface CategoryResultData {
  query?: string;
  status?: string;
  confidence?: number;
  cached?: boolean;
  details?: {
    domains?: DomainItem[];
    social?: SocialItem[];
    matches?: AppMatch[];
    userTaken?: boolean;
    repoMatches?: RepoMatch[];
    findings?: LinguisticFinding[];
    searchUrl?: string;
    note?: string;
  } | null;
  error?: string | null;
}

// ── reason() ─────────────────────────────────────────────────────────────────

/**
 * Returns a one-line human reason for a category result.
 * Pure function — no side effects.
 */
export function reason(category: string, data?: CategoryResultData | null): string {
  if (!data) return "No result data";
  if (data.status === "unverified") {
    return "Could not verify this automatically. Check manually.";
  }

  switch (category) {
    case "domains": {
      const domains: DomainItem[] = data.details?.domains ?? [];
      if (!domains.length) return "No TLDs checked";
      const taken = domains.filter((d) => d.status === "taken").map((d) => `.${d.tld}`);
      const available = domains.filter((d) => d.status === "available").map((d) => `.${d.tld}`);
      if (taken.length > 0 && available.length === 0) {
        return `${taken.join(", ")} registered`;
      }
      if (taken.length > 0) {
        return `${taken.join(", ")} registered; ${available.join(", ")} available`;
      }
      if (available.length === domains.length) {
        return `All checked TLDs available (${available.join(", ")})`;
      }
      if (available.length > 0) {
        return `${available.join(", ")} available`;
      }
      return "Some TLDs could not be verified";
    }

    case "social": {
      const social: SocialItem[] = data.details?.social ?? [];
      if (!social.length) return "No platforms checked";
      const gh = social.find((p) => p.platform === "github");
      if (gh?.status === "taken") {
        return "Handle taken on GitHub. X and Instagram: open the links to check";
      }
      if (gh?.status === "available") {
        return "Handle available on GitHub. X and Instagram: open the links to check";
      }
      return "Could not verify this automatically. Check manually.";
    }

    case "appstore": {
      const matches: AppMatch[] = data.details?.matches ?? [];
      if (!matches.length) return "No matching app found";
      const name = matches[0].name;
      const query: string = data.query ?? "";
      const isExact = name && name.toLowerCase() === query.toLowerCase();
      return isExact
        ? `Exact app name match: "${name}"`
        : `Similar app found: "${name ?? matches[0].bundleId}"`;
    }

    case "playstore": {
      const matches: AppMatch[] = data.details?.matches ?? [];
      if (!matches.length) return "No matching app found";
      const name = matches[0].name;
      const query: string = data.query ?? "";
      const isExact = name && name.toLowerCase() === query.toLowerCase();
      return isExact
        ? `Exact app name match: "${name}"`
        : matches[0].bundleId
        ? `App found: ${matches[0].bundleId}`
        : "Similar app found";
    }

    case "github": {
      const userTaken: boolean = data.details?.userTaken ?? false;
      const repos: RepoMatch[] = data.details?.repoMatches ?? [];
      const query: string = data.query ?? "";
      if (userTaken) return `github.com/${query} exists`;
      const exactRepo = repos.find((r) => {
        const shortName = r.name.split("/")[1] ?? r.name;
        return shortName.toLowerCase() === query.toLowerCase();
      });
      if (exactRepo) return `Exact repo match: ${exactRepo.name}`;
      if (repos.length) return `${repos.length} related repo(s) found`;
      return `github.com/${query} is free`;
    }

    case "linguistic": {
      const findings: LinguisticFinding[] = data.details?.findings ?? [];
      if (!findings.length) return "No significant linguistic risks detected";
      const high = findings.filter((f) => f.severity?.toLowerCase() === "high");
      if (high.length) return `High-severity risk in: ${high.map((f) => f.language).join(", ")}`;
      return `Flags in: ${findings.map((f) => f.language).join(", ")}`;
    }

    case "trademark": {
      return "Manual search required — automated trademark screening unavailable";
    }

    default:
      return "No details available";
  }
}

// ── buildReport() ────────────────────────────────────────────────────────────

export interface ReportCategory {
  category: string;
  status: string;
  reason: string;
  links: string[];
}

/**
 * Builds a markdown report from all check results.
 * Pure function — no side effects.
 */
export function buildReport(
  results: Record<string, { data?: CategoryResultData | null } | undefined>,
  name: string,
  now: Date
): string {
  const localStr = now.toLocaleString(undefined, {
    timeZoneName: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const utcStr = now.toUTCString();

  const lines: string[] = [
    `# Brand Availability Report: "${name}"`,
    "",
    `**Generated:** ${localStr} / ${utcStr}`,
    `**Source:** https://taken-ochre.vercel.app`,
    "",
    "---",
    "",
    "## Results",
    "",
  ];

  const unverifiedCategories: string[] = [];

  const categoryOrder = [
    "domains",
    "social",
    "appstore",
    "playstore",
    "github",
    "linguistic",
    "trademark",
  ];

  for (const cat of categoryOrder) {
    const state = results[cat];
    if (!state) continue;

    const data = state.data;
    const status: string = data?.status ?? "unverified";
    const reasonText =
      status === "unverified"
        ? "Could not verify this automatically. Check manually."
        : reason(cat, data);
    const label = formatCategoryLabel(cat);

    if (status === "unverified") {
      unverifiedCategories.push(label);
    }

    lines.push(`### ${label}`);
    lines.push(`**Status:** ${status.toUpperCase().replace(/_/g, " ")}`);
    lines.push(`**Summary:** ${reasonText}`);

    // Category-specific links
    const catLinks = buildCategoryLinks(cat, name, data);
    if (catLinks.length) {
      lines.push("**Links:**");
      for (const link of catLinks) {
        lines.push(`- ${link}`);
      }
    }

    if (data?.cached) {
      lines.push("*Cached result*");
    }

    lines.push("");
  }

  // Unverified / not auto-checked list
  if (unverifiedCategories.length) {
    lines.push("---");
    lines.push("");
    lines.push("## Unverified / Not Auto-Checked");
    lines.push("");
    for (const cat of unverifiedCategories) {
      lines.push(`- ${cat}`);
    }
    lines.push("");
  }

  lines.push("---");
  lines.push("");
  lines.push(
    "> **Not legal advice.** This report is an automated screening tool only. " +
      "Consult a qualified trademark attorney before making brand decisions."
  );

  return lines.join("\n");
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatCategoryLabel(cat: string): string {
  switch (cat) {
    case "appstore": return "App Store";
    case "playstore": return "Play Store";
    case "github": return "GitHub";
    case "linguistic": return "Linguistic";
    case "trademark": return "Trademark";
    default: return cat.charAt(0).toUpperCase() + cat.slice(1);
  }
}

function buildCategoryLinks(cat: string, name: string, data?: CategoryResultData | null): string[] {
  if (!data) return [];
  const links: string[] = [];

  switch (cat) {
    case "domains": {
      const domains: DomainItem[] = data.details?.domains ?? [];
      for (const d of domains) {
        links.push(`[ICANN lookup: ${d.domain}](${icannLookupUrl(d.domain)})`);
      }
      break;
    }
    case "social": {
      links.push(`[GitHub profile](${githubProfileUrl(name)})`);
      links.push(`[X profile](${xProfileUrl(name)})`);
      links.push(`[Instagram profile](${instagramProfileUrl(name)})`);
      break;
    }
    case "appstore": {
      links.push(`[Search App Store (via Google)](${appStoreSearchUrl(name)})`);
      const matches: AppMatch[] = data.details?.matches ?? [];
      for (const m of matches.slice(0, 3)) {
        if (m.url) links.push(`[${m.name ?? m.bundleId ?? "App"}](${m.url})`);
      }
      break;
    }
    case "playstore": {
      links.push(`[Play Store search](${playStoreSearchUrl(name)})`);
      const matches: AppMatch[] = data.details?.matches ?? [];
      for (const m of matches.slice(0, 3)) {
        if (m.url) links.push(`[${m.name ?? m.bundleId ?? "App"}](${m.url})`);
      }
      break;
    }
    case "github": {
      links.push(`[GitHub profile](${githubProfileUrl(name)})`);
      const repos: RepoMatch[] = data.details?.repoMatches ?? [];
      for (const r of repos.slice(0, 3)) {
        links.push(`[${r.name}](${r.url}) (★${r.stars})`);
      }
      break;
    }
    case "trademark": {
      links.push(`[USPTO Search](${usptoSearchUrl(name)})`);
      links.push(`[EUIPO eSearch](${euipoSearchUrl(name)})`);
      links.push(`[WIPO Global Brand DB](${wipoSearchUrl(name)})`);
      links.push(`[IP India](${ipIndiaSearchUrl(name)})`);
      break;
    }
    default:
      break;
  }

  return links;
}
