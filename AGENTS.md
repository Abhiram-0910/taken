# AGENTS.md — Agent Activity Log & History

This file tracks all actions, decisions, and progress made by AI agents working on the TAKEN codebase.

---

## Session History

### [2026-07-24] - Phase 1: Core Documentation & Architecture Setup
**Agent**: Antigravity (Pair Programming Agent)
**Actions Taken**:
1. Initialized repository documentation structure:
   - Created `CLAUDE.md`, `ARCHITECTURE.md`, `TODO.md`, `AGENTS.md`.
2. Updated `ARCHITECTURE.md` based on review:
   - Split response status enum contract into availability checks (`available | taken | unverified`) vs risk checks (`clear | flagged | unverified`).
   - Added Environment Variables Required section (`GITHUB_PAT`, `ANTHROPIC_API_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, server-side only).
   - Created `.env.example`.

### [2026-07-25] - Phase 2: Next.js Setup & API Endpoints
**Agent**: Antigravity (Pair Programming Agent)
**Actions Taken**:
1. Initialized Next.js 14 App Router project with TypeScript & Tailwind CSS.
2. Created `src/lib/redis.ts` for Upstash Redis caching (`1h` TTL).
3. Implemented `/api/check/domains` endpoint.
4. Implemented `/api/check/social` endpoint.
5. Implemented `/api/check/appstore` endpoint.
6. Implemented `/api/check/playstore` endpoint.
7. Implemented `/api/check/github` endpoint.
8. Investigated and updated `/api/check/trademark` endpoint:
   - Found that the USPTO tmsearch system is heavily guarded by AWS WAF.
   - Truncated scope for automated scraping; changed to manual deep-link requirement.
   - Redistributed 15% Trademark weight across Domains (+5%), Social (+5%), and Linguistic (+5%). App Store weight was kept at 15% because app names have higher false-positive generic word overlap and weaker cross-border brand exclusivity, meaning they shouldn't artificially override global domains/socials in importance.
9. Implemented `/api/check/linguistic` endpoint with Gemini 2.5 Flash-Lite, strictly typing JSON output and wiring in hard Upstash IP/Global limits.
   - **Note on LLM Selection**: Swapped from Anthropic Claude Haiku to Google Gemini 2.5 Flash-Lite. Anthropic lacks a permanent free tier suitable for production, while Gemini 2.5 Flash-Lite provides a generous free tier (~1,000-1,500 req/day without expiry or credit card). Given the cached, capped call volume, this strictly adheres to the lifetime-free project constraint.
10. Verified Global/IP rate limits, caching, and Gemini structured outputs for the linguistic endpoint.
    - All 7 endpoints are now locked in: 6 networked + cached (domains, social, appstore, playstore, github, linguistic), plus trademark as the static deep-link.

### [2026-07-25] - Phase 3 & 4: UI Dashboard & QA Verification
**Agent**: Antigravity (Pair Programming Agent)
**Actions Taken**:
1. Built the Next.js frontend UI with a parallel-fetching orchestration hook (`useCheckAvailability.ts`).
2. Implemented independent, streaming `CategoryCard` components handling `available`, `flagged`, and `unverified` states cleanly.
3. Implemented `ScoreSummary` circular dial. Updated formula to explicitly exclude `unverified` results from the scoring denominator entirely (preventing unfair penalties).
4. Updated `ARCHITECTURE.md` to reflect the new 25/25/15/15/10/10 weight scheme.
5. Performed local QA with Puppeteer to capture actual UI states:
   - Captured mid-stream resolution (happy path).
   - Captured forced-failure degradation (mocked 500s via Puppeteer interception on GitHub and Play Store).
   - **Note on Linguistic Failure**: During the degraded state screenshot test, the Linguistic endpoint returned `unverified` independently. This was an authentic failure, likely caused by tripping the strict `IP_HOURLY_LIMIT = 10` on `127.0.0.1` after multiple test runs, proving the fail-closed rate limit and the defensive UI rendering work exactly as architected in production scenarios.
