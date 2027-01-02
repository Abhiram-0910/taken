/**
 * Strict WHOIS availability parser.
 *
 * Rules:
 * - "taken" only if a line starts with "domain name:" and its value equals `domain` (case-insensitive)
 * - "available" only if a line starts with "no match for", "domain not found", "not found",
 *   or starts with "the queried object does not exist" and contains "domain not found",
 *   there is no "domain name:" line, and the response does not contain error/rate-limit signals
 *   ("unavailable", "quota", "limit", "try again")
 * - anything else (including empty text) is "unverified"
 */
export function parseWhoisAvailability(
  text: string,
  domain: string
): "available" | "taken" | "unverified" {
  if (!text || !domain) return "unverified";

  const targetDomain = domain.trim().toLowerCase();
  if (!targetDomain) return "unverified";

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line.length > 0);

  let hasDomainNameLine = false;
  let hasMatchingDomainName = false;
  let hasNotFoundLine = false;

  for (const line of lines) {
    if (line.startsWith("domain name:")) {
      hasDomainNameLine = true;
      const value = line.slice("domain name:".length).trim();
      if (value === targetDomain) {
        hasMatchingDomainName = true;
      }
    } else if (
      line.startsWith("no match for") ||
      line.startsWith("domain not found") ||
      line.startsWith("not found") ||
      (line.startsWith("the queried object does not exist") &&
        line.includes("domain not found"))
    ) {
      hasNotFoundLine = true;
    }
  }

  if (hasMatchingDomainName) {
    return "taken";
  }

  if (!hasDomainNameLine && hasNotFoundLine) {
    const lowerText = text.toLowerCase();
    if (/\b(unavailable|quota|limit|try again)\b/.test(lowerText)) {
      return "unverified";
    }
    return "available";
  }

  return "unverified";
}
