# TAKEN — Development Roadmap & TODO

## Phase 1: Project Setup & Core Documentation
- [x] Create `CLAUDE.md` — Project rules & failure constraints
- [x] Create `ARCHITECTURE.md` — System architecture, endpoint specs, failure matrix
- [x] Create `TODO.md` — Detailed task tracking
- [x] Create `AGENTS.md` — Task logs & agent session history
- [x] User review and sign-off on initial documentation setup

---

## Phase 2: Check Endpoints Implementation
- [x] Initialize Next.js 14 (App Router) project structure with TypeScript & Tailwind CSS
- [x] Setup Upstash Redis client utility (`src/lib/redis.ts`) for 1h caching & rate limiting
- [x] Implement `/api/check/domains` (.com, .io, .ai, .co via RDAP primary + WHOIS fallback)
- [x] Implement `/api/check/social` (X, Instagram, GitHub HEAD/GET probes with confidence scoring)
- [x] Implement `/api/check/appstore` (Apple iTunes Search API integration)
- [x] Implement `/api/check/playstore` (Isolated best-effort Google Play scraper)
- [x] Implement `/api/check/github` (GitHub REST API PAT authenticated user/repo check)
- [x] Implement `/api/check/trademark` (Deep-link to tmsearch.uspto.gov; automated scraping cut from MVP)
- [ ] Implement `/api/check/linguistic` (Claude Haiku 6-language offensive term screen + daily global cap protection)

## Backlog
- [ ] Revisit Trademark automation if USPTO ships an official full-text search API; do not revisit via WAF bypass.

---

## Phase 3: UI & Streaming Report Dashboard
- [ ] Create modern dark theme, glassmorphic UI layout using Tailwind CSS
- [ ] Build interactive search input with input normalization
- [ ] Build parallel streaming fetch hook (`useBrandCheck`) to track individual check progress
- [ ] Implement overall Usability Score calculation card (0-100)
- [ ] Build detailed check cards for Domains, Social, App Stores, Trademarks, and Linguistic Safety
- [ ] Add explicit "unverified" UI badges for timed out / failed checks

---

## Phase 4: Polish, Testing & Verification
- [ ] Enforce endpoint timeout tests (verify no endpoint hangs > 5s)
- [ ] Enforce error state tests (verify failure never defaults to "available")
- [ ] Run ESLint and TypeScript build checks (`npm run build`)
- [ ] Conduct `/ponytail-review` audit before final submission
