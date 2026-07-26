# TAKEN — Project Rules & Guidelines

## Overview
**TAKEN** is an instant Name Availability & Brand Risk Checker. When a user inputs a brand/project name, TAKEN performs parallel, client-driven probes across domain registries, social media handles, app stores, GitHub, USPTO trademarks, and multi-language linguistic safety.

---

## Tech Stack (Locked)
- **Framework**: Next.js 14 (App Router, TypeScript, Tailwind CSS)
- **Deployment**: Vercel Hobby (Free Tier)
- **Cache & Rate Limiting**: Upstash Redis (`@upstash/redis`, `@upstash/ratelimit`)
  - **Caching**: 1-hour TTL per normalized name across check endpoints.
  - **Rate Limiting**: Per-IP rate limiting + global daily quota on `/api/check/linguistic` (Claude Haiku endpoint).
- **Design Aesthetics**: Dark theme, glassmorphism, modern gradients, responsive design.

---

## Key Architectural Rules
1. **Independent Client-Side Parallel Fetches**:
   - The frontend issues individual requests to `/api/check/domains`, `/api/check/social`, `/api/check/appstore`, `/api/check/playstore`, `/api/check/github`, `/api/check/trademark`, and `/api/check/linguistic`.
   - **DO NOT** create a single server-side fan-out aggregator endpoint.

2. **Strict Failure Handling (Non-Negotiable)**:
   - If any check fails, errors out, or times out, it **MUST** return an explicit `STATUS: UNVERIFIED` or `UNABLE_TO_CHECK` with explanation.
   - **NEVER** silently default a failed check to "available" or "safe".
   - Each endpoint has an enforced timeout:
     - Government/fragile endpoints (USPTO trademark, Play Store): 5 seconds timeout.
     - Social & API probes: 2-3 seconds timeout.
   - Fragile scrapers/endpoints must be fully isolated using try-catch boundaries to prevent breaking other checks or page renders.

3. **Trademark & Legal Disclaimer**:
   - Trademark results must state "Similar marks found" or "No exact matches found".
   - **NEVER** state legal conclusions (e.g. "Safe to use", "No infringement").
   - Always display clear "Not Legal Advice" disclaimers on trademark panels and reports.

---

## Development & Session Rules
- **File Scoping**: Touch only files needed for the current task. No speculative edits.
- **Verification**: Run build, tests, and linter before declaring any task complete.
- **Review**: Run `/ponytail-review` after finishing each feature before calling it done.
- **Documentation**: Keep `AGENTS.md` (log of work done) and `TODO.md` (roadmap) up to date at session end.
