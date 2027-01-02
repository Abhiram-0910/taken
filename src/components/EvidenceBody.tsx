/**
 * src/components/EvidenceBody.tsx — Per-category evidence rows.
 *
 * Built from REAL API shapes (A0, 2026-11-10). No guessed keys.
 * Dead `details.items` branch removed.
 */
import React from "react";
import { ExternalLink } from "lucide-react";
import {
  icannLookupUrl,
  githubProfileUrl,
  appStoreSearchUrl,
  playStoreSearchUrl,
  euipoSearchUrl,
  wipoSearchUrl,
  ipIndiaSearchUrl,
} from "@/lib/links";
import { CategoryResultData } from "@/lib/evidence";

// ── Shared primitives ────────────────────────────────────────────────────────

function StatusPill({
  status,
}: {
  status: "available" | "taken" | "unverified" | string;
}) {
  const color =
    status === "available"
      ? "text-stamp-green"
      : status === "taken"
      ? "text-stamp-red"
      : "text-stamp-gray";
  const label =
    status === "available" ? "Available" : status === "taken" ? "Taken" : "Unverified";
  return <span className={`font-bold font-ibm-plex-mono text-xs ${color}`}>{label}</span>;
}

function VerifyLink({ href, label = "Verify" }: { href: string; label?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-xs text-brass hover:text-brass/80 font-ibm-plex-mono transition-colors"
    >
      {label} <ExternalLink className="w-3 h-3" />
    </a>
  );
}

function CachedBadge() {
  return (
    <span className="text-[10px] text-ink/40 font-ibm-plex-mono uppercase tracking-widest ml-auto">
      Cached result
    </span>
  );
}

function NoDetails({ fallbackUrl }: { fallbackUrl: string }) {
  return (
    <div className="text-xs text-ink/60 font-ibm-plex-mono space-y-2 pt-3 border-t border-[#e5dfd3] mt-3">
      <p>No details returned.</p>
      <VerifyLink href={fallbackUrl} label="Check manually" />
    </div>
  );
}

// ── Domains ──────────────────────────────────────────────────────────────────

function DomainsBody({ data }: { data?: CategoryResultData | null }) {
  const domains: Array<{
    tld: string;
    domain: string;
    status: "available" | "taken" | "unverified";
    method: string;
    error?: string | null;
  }> = data?.details?.domains ?? [];

  if (!domains.length) {
    return <NoDetails fallbackUrl={icannLookupUrl("example.com")} />;
  }

  return (
    <div className="space-y-1 border-t border-[#e5dfd3] pt-3 mt-3">
      {domains.map((d) => (
        <div
          key={d.tld}
          className="flex items-center justify-between gap-2 text-xs font-ibm-plex-mono py-1"
        >
          <span className="text-ink/80 truncate min-w-0">{d.domain}</span>
          <div className="flex items-center gap-2 shrink-0">
            <StatusPill status={d.status} />
            {d.status === "unverified" && d.error && (
              <span className="text-stamp-gray text-[10px] italic truncate max-w-[80px]" title={d.error}>
                {d.error}
              </span>
            )}
            <span className="text-ink/30 uppercase text-[10px]">{d.method}</span>
            <VerifyLink href={icannLookupUrl(d.domain)} />
          </div>
        </div>
      ))}
      {data?.cached && <CachedBadge />}
    </div>
  );
}

// ── Social ───────────────────────────────────────────────────────────────────

const MANUAL_PLATFORMS: Record<string, string> = {
  instagram: "Instagram",
};

function SocialBody({ data, name }: { data?: CategoryResultData | null; name?: string }) {
  const socialItems: Array<{
    platform: string;
    url: string;
    status: "available" | "taken" | "unverified" | "manual_check_required";
    confidence: number;
    error?: string | null;
  }> = data?.details?.social ?? [];

  if (!socialItems.length) {
    return <NoDetails fallbackUrl={githubProfileUrl(name ?? "")} />;
  }

  return (
    <div className="space-y-1 border-t border-[#e5dfd3] pt-3 mt-3">
      {socialItems.map((item) => {
        const isManual = item.status === "manual_check_required" || item.platform in MANUAL_PLATFORMS;
        const platformLabel =
          item.platform === "x"
            ? "X"
            : MANUAL_PLATFORMS[item.platform] ||
              item.platform.charAt(0).toUpperCase() + item.platform.slice(1);
        return (
          <div
            key={item.platform}
            className="flex items-center justify-between gap-2 text-xs font-ibm-plex-mono py-1"
          >
            <span className="text-ink/80 capitalize">{item.platform}</span>
            <div className="flex items-center gap-2 shrink-0">
              {isManual ? (
                <span className="text-stamp-gray font-bold text-xs">Not auto-checked</span>
              ) : (
                <StatusPill status={item.status} />
              )}
              <VerifyLink
                href={item.url}
                label={isManual ? `Check on ${platformLabel}` : "Profile"}
              />
            </div>
          </div>
        );
      })}
      {data?.cached && <CachedBadge />}
    </div>
  );
}

// ── App Store ────────────────────────────────────────────────────────────────

function AppStoreBody({ data }: { data?: CategoryResultData | null }) {
  const matches: Array<{
    name?: string;
    developer?: string;
    bundleId?: string;
    url?: string;
  }> = (data?.details?.matches ?? []).slice(0, 5);
  const query: string = data?.query ?? "";

  if (!matches.length) {
    return (
      <div className="border-t border-[#e5dfd3] pt-3 mt-3 space-y-2">
        <p className="text-xs font-ibm-plex-mono text-ink/60">
          No app found with this name.
        </p>
        <VerifyLink href={appStoreSearchUrl(query)} label="Search App Store (via Google)" />
        {data?.cached && <CachedBadge />}
      </div>
    );
  }

  return (
    <div className="space-y-2 border-t border-[#e5dfd3] pt-3 mt-3">
      {matches.map((m, i) => {
        const appName = m.name ?? m.bundleId ?? "App";
        const isExact = appName.toLowerCase() === query.toLowerCase();
        return (
          <div key={i} className="flex items-start justify-between gap-2 text-xs font-ibm-plex-mono">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-ink/90 font-semibold truncate">{appName}</span>
                <span
                  className={`text-[10px] px-1 py-0.5 rounded-sm border font-bold uppercase tracking-wide shrink-0 ${
                    isExact
                      ? "border-stamp-red text-stamp-red"
                      : "border-stamp-gray text-stamp-gray"
                  }`}
                >
                  {isExact ? "Exact name" : "Similar name"}
                </span>
              </div>
              {m.developer && (
                <span className="text-ink/50 text-[10px]">{m.developer}</span>
              )}
            </div>
            {m.url && <VerifyLink href={m.url} label="View" />}
          </div>
        );
      })}
      <div className="pt-1">
        <VerifyLink href={appStoreSearchUrl(query)} label="Search App Store (via Google)" />
      </div>
      {data?.cached && <CachedBadge />}
    </div>
  );
}

// ── Play Store ───────────────────────────────────────────────────────────────

function PlayStoreBody({ data }: { data?: CategoryResultData | null }) {
  const matches: Array<{
    name?: string;
    developer?: string;
    bundleId?: string;
    url?: string;
  }> = (data?.details?.matches ?? []).slice(0, 5);
  const query: string = data?.query ?? "";

  if (!matches.length) {
    return (
      <div className="border-t border-[#e5dfd3] pt-3 mt-3 space-y-2">
        <p className="text-xs font-ibm-plex-mono text-ink/60">
          No app found with this name.
        </p>
        <VerifyLink href={playStoreSearchUrl(query)} label="Search Play Store" />
        {data?.cached && <CachedBadge />}
      </div>
    );
  }

  return (
    <div className="space-y-2 border-t border-[#e5dfd3] pt-3 mt-3">
      {matches.map((m, i) => {
        const appName = m.name ?? m.bundleId ?? "App";
        const isExact = m.name && m.name.toLowerCase() === query.toLowerCase();
        return (
          <div key={i} className="flex items-start justify-between gap-2 text-xs font-ibm-plex-mono">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-ink/90 font-semibold truncate">{appName}</span>
                {m.name && (
                  <span
                    className={`text-[10px] px-1 py-0.5 rounded-sm border font-bold uppercase tracking-wide shrink-0 ${
                      isExact
                        ? "border-stamp-red text-stamp-red"
                        : "border-stamp-gray text-stamp-gray"
                    }`}
                  >
                    {isExact ? "Exact name" : "Similar name"}
                  </span>
                )}
              </div>
              {m.developer && (
                <span className="text-ink/50 text-[10px]">{m.developer}</span>
              )}
            </div>
            {m.url && <VerifyLink href={m.url} label="View" />}
          </div>
        );
      })}
      <div className="pt-1">
        <VerifyLink href={playStoreSearchUrl(query)} label="Search Play Store" />
      </div>
      {data?.cached && <CachedBadge />}
    </div>
  );
}

// ── GitHub ───────────────────────────────────────────────────────────────────

function GitHubBody({ data }: { data?: CategoryResultData | null }) {
  const userTaken: boolean = data?.details?.userTaken ?? false;
  const repos: Array<{ name: string; url: string; stars: number }> =
    (data?.details?.repoMatches ?? []).slice(0, 5);
  const query: string = data?.query ?? "";
  const profileUrl = githubProfileUrl(query);

  if (data?.details === undefined || data?.details === null) {
    return <NoDetails fallbackUrl={profileUrl} />;
  }

  return (
    <div className="space-y-2 border-t border-[#e5dfd3] pt-3 mt-3">
      {/* User row */}
      <div className="flex items-center justify-between gap-2 text-xs font-ibm-plex-mono">
        <span className="text-ink/80 truncate">github.com/{query}</span>
        <div className="flex items-center gap-2 shrink-0">
          <StatusPill status={userTaken ? "taken" : "available"} />
          <VerifyLink href={profileUrl} label="Profile" />
        </div>
      </div>

      {/* Repo matches */}
      {repos.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-2 text-xs font-ibm-plex-mono">
          <span className="text-ink/70 truncate min-w-0">{r.name}</span>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-ink/40 text-[10px]">★{r.stars}</span>
            <VerifyLink href={r.url} label="Repo" />
          </div>
        </div>
      ))}

      {data?.cached && <CachedBadge />}
    </div>
  );
}

// ── Linguistic ───────────────────────────────────────────────────────────────

function LinguisticBody({ data }: { data?: CategoryResultData | null }) {
  const findings: Array<{ language: string; severity: string; concern: string }> =
    data?.details?.findings ?? [];

  return (
    <div className="space-y-3 border-t border-[#e5dfd3] pt-3 mt-3">
      {findings.length === 0 && data?.status === "clear" && (
        <p className="text-stamp-green/90 text-xs font-ibm-plex-mono">
          No significant risks detected across checked regions.
        </p>
      )}
      {findings.map((f, i) => (
        <div key={i} className="border-l-2 border-stamp-red pl-3 text-xs">
          <div className="flex justify-between items-center mb-1 font-archivo font-bold text-ink">
            <span>{f.language}</span>
            <span className="text-stamp-red uppercase">{f.severity}</span>
          </div>
          <p className="text-ink/80 leading-relaxed font-archivo">{f.concern}</p>
        </div>
      ))}
      <p className="text-xs text-ink/50 font-ibm-plex-mono leading-relaxed">
        AI-assisted screening across 6 languages. Can miss or over-flag; confirm
        with a native speaker.
      </p>
      {data?.cached && <CachedBadge />}
    </div>
  );
}

// ── Trademark ────────────────────────────────────────────────────────────────

function TrademarkBody({ data, name }: { data?: CategoryResultData | null; name?: string }) {
  const searchUrl: string | null = data?.details?.searchUrl ?? null;
  const note: string = data?.details?.note ?? "";
  const query = name ?? data?.query ?? "";

  return (
    <div className="space-y-3 border-t border-[#e5dfd3] pt-3 mt-3">
      {note && <p className="text-ink/70 text-xs font-ibm-plex-mono">{note}</p>}
      <div className="flex flex-col gap-2">
        {searchUrl && <VerifyLink href={searchUrl} label="Search USPTO Database" />}
        {query && (
          <>
            <VerifyLink href={euipoSearchUrl(query)} label="Search EUIPO (EU)" />
            <VerifyLink href={wipoSearchUrl(query)} label="Search WIPO Global Brand DB" />
            <VerifyLink href={ipIndiaSearchUrl(query)} label="Search IP India" />
          </>
        )}
      </div>
      <p className="text-[10px] text-ink/50 font-ibm-plex-mono">
        Not legal advice — manual search
      </p>
    </div>
  );
}

// ── Main export ──────────────────────────────────────────────────────────────

interface EvidenceBodyProps {
  category: string;
  data?: CategoryResultData | null;
  /** The original query name, used for profile URLs */
  name?: string;
}

export function EvidenceBody({ category, data, name }: EvidenceBodyProps) {
  switch (category) {
    case "domains":
      return <DomainsBody data={data} />;
    case "social":
      return <SocialBody data={data} name={name} />;
    case "appstore":
      return <AppStoreBody data={data} />;
    case "playstore":
      return <PlayStoreBody data={data} />;
    case "github":
      return <GitHubBody data={data} />;
    case "linguistic":
      return <LinguisticBody data={data} />;
    case "trademark":
      return <TrademarkBody data={data} name={name} />;
    default:
      return <NoDetails fallbackUrl="#" />;
  }
}
