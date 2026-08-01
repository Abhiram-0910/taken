# TAKEN — System Architecture & Data Flow

## 1. High-Level Architecture

TAKEN uses a client-driven parallel fetching architecture. The browser client initiates 7 concurrent HTTP requests to separate Next.js API endpoints. Each endpoint handles its own caching, timeout, isolation, and external service communication.

```mermaid
flowchart TD
    subgraph Client [Browser / Next.js Client Page]
        UI[Report Dashboard & Score Card]
    end

    subgraph API [Next.js App Router API Routes]
        EP1[/api/check/domains]
        EP2[/api/check/social]
        EP3[/api/check/appstore]
        EP4[/api/check/playstore]
        EP5[/api/check/github]
        EP6[/api/check/trademark]
        EP7[/api/check/linguistic]
    end

    subgraph Middleware [Cache & Security Layer]
        Redis[(Upstash Redis Cache)]
        RateLimit[Upstash Rate Limiter]
    end

    subgraph External [External Services & Data Sources]
        RDAP[RDAP / WHOIS TCP]
        Social[X, Instagram, GitHub HTTP Probes]
        iTunes[Apple iTunes Search API]
        PlayScrape[Google Play Scraper - Best Effort]
        GitHubAPI[GitHub REST API - PAT Auth]
        USPTO[USPTO tmsearch.uspto.gov]
        Gemini[Google Gemini API]
    end

    UI -->|Parallel Fetch 1| EP1
    UI -->|Parallel Fetch 2| EP2
    UI -->|Parallel Fetch 3| EP3
    UI -->|Parallel Fetch 4| EP4
    UI -->|Parallel Fetch 5| EP5
    UI -->|Parallel Fetch 6| EP6
    UI -->|Parallel Fetch 7| EP7

    EP1 & EP2 & EP3 & EP4 & EP5 & EP6 & EP7 <-->|Check 1hr TTL Cache| Redis
    EP7 <-->|IP & Global Daily Cap| RateLimit

    EP1 --> RDAP
    EP2 --> Social
    EP3 --> iTunes
    EP4 --> PlayScrape
    EP5 --> GitHubAPI
    EP6 --> USPTO
    EP7 --> Gemini
```

---

## 2. API Endpoints Specification

| Endpoint | Target & Strategy | Timeout | Fail-Safe Status & Behavior |
| :--- | :--- | :--- | :--- |
| `/api/check/domains` | `.com`, `.io`, `.ai`, `.co` via RDAP primary, WHOIS TCP fallback | 4s | `available` \| `taken` \| `unverified` (Returns `unverified` on timeout/registry failure) |
| `/api/check/social` | Probes for X/Twitter, Instagram, GitHub via HTTP HEAD/GET + confidence scoring | 3s | `available` \| `taken` \| `unverified` (Returns `unverified` on blocked/timed out probe) |
| `/api/check/appstore` | Apple iTunes Search API for app name collisions | 4s | `available` \| `taken` \| `unverified` (Returns `unverified` on API timeout) |
| `/api/check/playstore` | Isolated HTML scraper for Google Play Store (labeled "best-effort") | 5s | `available` \| `taken` \| `unverified` (Isolated try-catch; returns `unverified` on scraper block/fail) |
| `/api/check/github` | GitHub REST API for org/user & repo availability using PAT | 4s | `available` \| `taken` \| `unverified` (Returns `unverified` on PAT rate-limit/timeout) |
| `/api/check/trademark` | Pre-filled deep link to `tmsearch.uspto.gov` | N/A | `manual_check_required` \| `unverified` (No automated scraping) |
| `/api/check/linguistic` | Gemini 2.5 Flash-Lite prompt checking Spanish, French, German, Mandarin, Hindi, Arabic | 5s | `clear` \| `flagged` \| `unverified` (Protected by Upstash daily cap; returns `unverified` on cap exceed/API fail) |

---

## 3. Caching & Rate Limiting Strategy (Upstash Redis)
- **Normalization**: Input queries are lowercased and stripped of special characters (e.g., `My-App!` -> `myapp`).
- **Response Caching**: Each endpoint queries Upstash Redis with key `cache:{endpoint}:{normalized_name}`. TTL is 3600s (1 hour).
- **LLM Cost Protection**:
  - `/api/check/linguistic` is protected by IP-based rate limiting (e.g., max 10 checks/hour per IP).
  - Global daily quota enforced via Upstash counter `quota:linguistic:daily:{YYYY-MM-DD}` to prevent runaway Gemini API costs.

---

## 4. Failure Handling & State Contract

Endpoints use distinct status enums depending on whether they check availability or brand risk:

### Availability Checks Contract (Domains, Social, App Store, Play Store, GitHub)
```json
{
  "category": "domains | social | appstore | playstore | github",
  "query": "normalized_name",
  "status": "available | taken | unverified",
  "confidence": 0.0 to 1.0,
  "details": {},
  "error": null | "Timeout of 4000ms exceeded"
}
```

### Brand Risk Checks Contract (Linguistic)
```json
{
  "category": "linguistic",
  "query": "normalized_name",
  "status": "clear | flagged | unverified",
  "confidence": 0.0 to 1.0,
  "details": {},
  "disclaimer": "Not legal advice. Shown for informational risk screening only.",
  "error": null | "Timeout of 5000ms exceeded"
}
```

### Manual Checks Contract (Trademark)
```json
{
  "category": "trademark",
  "query": "normalized_name",
  "status": "manual_check_required | unverified",
  "confidence": null,
  "details": {
    "searchUrl": "https://tmsearch.uspto.gov/search/search-results?keyword=normalized_name",
    "note": "USPTO's search cannot be reliably automated. Click through to check directly."
  },
  "disclaimer": "Not legal advice. Automated screening unavailable for this category.",
  "error": null
}
```

> **CRITICAL FAIL-SAFE RULE**: `status` must **NEVER** be set to `available` or `clear` when `error` is present or when an upstream request times out or fails. It **MUST** be set to `unverified`.

---

## 5. Environment Variables Required

All environment variables are strictly **server-side only**. They are accessed inside Next.js API routes (`src/app/api/...`) or server utilities and **MUST NEVER** be prefixed with `NEXT_PUBLIC_` or exposed to the client bundle.

| Environment Variable | Description & Usage | Location |
| :--- | :--- | :--- |
| `GITHUB_PAT` | Personal Access Token for GitHub API (unauthenticated rate limit is too low for a public tool) | Server-side only |
| `GEMINI_API_KEY` | Google Gemini API key for the `/api/check/linguistic` endpoint (using Gemini 2.5 Flash-Lite) | Server-side only |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST database URL for response caching & rate limits | Server-side only |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST database authorization token | Server-side only |

---

## 6. Score Calculation Engine

The frontend client calculates an overall **Brand Usability Score (0-100)** as results arrive:
- **Domains (.com, .io, etc.)**: 25% weight
- **Social Handles (X, IG)**: 25% weight
- **App Store (iOS)**: 15% weight
- **Play Store (Android)**: 15% weight
- **GitHub**: 10% weight
- **Linguistic Safety**: 10% weight

*Note: Trademark checks (previously 15%) are excluded from the 0-100 automated score because they require manual review. They are shown as a separate "Needs Manual Review" flag alongside the score to prevent a permanent 15% gap in automated scoring.*

**Unverified Exclusion Rule**: Any category that returns an `unverified` status is completely excluded from both the earned score sum *and* the total weight denominator. This ensures that timed-out or rate-limited endpoints do not artificially penalize the score; the score dynamically scales to reflect only the endpoints that definitively resolved.

---

## 7. BYOK (Bring Your Own Key) Architecture

To support users bringing their own API keys (for Gemini, OpenAI, Anthropic, Grok, and OpenRouter), a trust-first architecture is implemented. The routing path is strictly determined by each provider's CORS support on their edge layer.

**Design Pattern:**
1. **Direct Client-Side Calls (No Proxy)**: For providers that support CORS from standard browser origins, the key is used directly from the client and never touches our server.
   - **Supported**: Gemini, Anthropic, OpenRouter, Grok (xAI)
2. **Server-Proxy Fallback**: For providers whose API gateway aggressively blocks CORS (e.g., dropping `Access-Control-Allow-Origin` for structurally realistic but unauthorized keys, causing opaque browser network errors), the key is passed to a Next.js serverless function. The server immediately proxies the request and drops the key from memory. It is never logged or persisted.
   - **Supported**: OpenAI

**Trust UI Requirements:**
- The interface will provide a timestamped request/response receipt to prove exactly what data was sent and received.
- For the proxied OpenAI path, the receipt explicitly states that the key passed through our server for that single request and was never stored.
- Keys are strictly stored in the browser's `sessionStorage` (or in-memory state), never in `localStorage`, ensuring they are wiped when the tab/browser is closed.
- Model lists are dynamically fetched from each provider's respective `/models` (or equivalent) endpoint using the user's provided key at request time. This ensures users always have access to the latest models without requiring application updates, and models are never hardcoded.
