import { PROVIDER_META, type ProviderName } from '@/lib/providers';

export interface TranslatedError {
  message: string;
  nextAction: string;
  actionType?: 'openSettings';
}

function resolveProviderInfo(providerLabel?: string): {
  label: string;
  consoleName: string;
  isGemini: boolean;
} {
  const raw = providerLabel?.trim();
  if (!raw) {
    return {
      label: 'Gemini',
      consoleName: PROVIDER_META.gemini.consoleName,
      isGemini: true,
    };
  }
  const entry = (Object.entries(PROVIDER_META) as [ProviderName, (typeof PROVIDER_META)[ProviderName]][]).find(
    ([id, meta]) =>
      meta.label.toLowerCase() === raw.toLowerCase() || id.toLowerCase() === raw.toLowerCase()
  );
  if (entry) {
    return {
      label: entry[1].label,
      consoleName: entry[1].consoleName,
      isGemini: entry[0] === 'gemini',
    };
  }
  return {
    label: raw,
    consoleName: `${raw}'s dashboard`,
    isGemini: raw.toLowerCase().includes('gemini'),
  };
}

function translateByokCode(code: string, providerLabel?: string): TranslatedError | null {
  const { label, consoleName, isGemini } = resolveProviderInfo(providerLabel);

  switch (code) {
    case 'AUTH_FAILED':
      return {
        message: `Your ${label} key was rejected; check it in ${consoleName}`,
        nextAction: "Please verify your API key in the settings panel.",
        actionType: 'openSettings'
      };
    case 'QUOTA_EXHAUSTED':
      return {
        message: `Your own ${label} key's quota is used up; check ${consoleName}`,
        nextAction: `Check your quota or billing status in ${consoleName}.`
      };
    case 'MODEL_UNAVAILABLE':
      if (isGemini) {
        return {
          message: `The requested ${label} model is currently unavailable.`,
          nextAction: "The provider may be updating models. Please try again later."
        };
      }
      return {
        message: `No suitable ${label} model was available for your key.`,
        nextAction: "Please verify or replace your API key in the settings panel.",
        actionType: 'openSettings'
      };
    case 'UPSTREAM_ERROR':
      return {
        message: `Unable to reach the ${label} API with your key.`,
        nextAction: "The provider is experiencing downtime or errors. Please try again later."
      };
    case 'AI_MALFORMED_OUTPUT':
      return {
        message: "The AI returned an invalid or malformed response.",
        nextAction: "Please try searching again."
      };
    case 'TIMEOUT':
      return {
        message: `The request to ${label} timed out.`,
        nextAction: "The provider took too long to respond. Please try again in a few moments."
      };
    default:
      return null;
  }
}

// Helper to compute next midnight Pacific Time
export function getNextMidnightPT(): Date {
  const d = new Date();
  d.setUTCMilliseconds(0);
  d.setUTCSeconds(0);
  d.setUTCMinutes(0);
  
  while (true) {
    d.setUTCHours(d.getUTCHours() + 1);
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: 'numeric',
      hourCycle: 'h23'
    });
    if (parseInt(formatter.format(d), 10) === 0) {
      break;
    }
  }
  return d;
}

export function translateError(
  rawError: string | null | undefined,
  errorCode?: string | null,
  resetAt?: string | number | null,
  countdown?: string | null,
  source?: string,
  providerLabel?: string
): TranslatedError | null {
  if (!rawError && !errorCode) return null;

  // 1. Check errorCode FIRST
  if (errorCode) {
    if (errorCode === 'SERVICE_UNAVAILABLE') {
      return {
        message: "This check is temporarily unavailable on our side. It is excluded from your score.",
        nextAction: "This check has been skipped and does not affect your overall score."
      };
    }

    if (errorCode === 'SERVER_CREDENTIAL_INVALID') {
      return {
        message: "This check is temporarily unavailable on our side. It is excluded from your score.",
        nextAction: "This check has been skipped and does not affect your overall score."
      };
    }

    if (errorCode === 'QUOTA_EXHAUSTED_SHARED') {
      const resetDate = resetAt ? new Date(resetAt) : getNextMidnightPT();
      const localTimeStr = new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short'
      }).format(resetDate);

      return {
        message: `Today's free AI checks are used up. Resets at ${localTimeStr}. Add your own key to continue now.`,
        nextAction: "Unlock immediate access by providing your own API key in the settings panel.",
        actionType: 'openSettings'
      };
    }

    if (
      errorCode === 'QUOTA_EXHAUSTED_IP' ||
      errorCode === 'RATE_LIMITED_IP' ||
      errorCode === 'RATE_LIMIT_BUSY'
    ) {
      const timerDisplay = countdown || 'a few moments';
      return {
        message: `Too many checks. Try again in ${timerDisplay}.`,
        nextAction: "To protect our services, requests are temporarily rate limited."
      };
    }

    if (errorCode === 'RATE_LIMIT_STORE_UNAVAILABLE') {
      return {
        message: "Our rate-limit service is temporarily down, so this check is paused. It is not your quota.",
        nextAction: "This check has been skipped and does not affect your overall score."
      };
    }

    if (errorCode === 'NAME_TOO_LONG') {
      return {
        message: "Names can be at most 63 characters.",
        nextAction: "Please enter a shorter name to search."
      };
    }

    // BYOK codes: run ONLY when source === 'byok'
    if (source === 'byok') {
      const byokTranslated = translateByokCode(errorCode, providerLabel);
      if (byokTranslated) return byokTranslated;
    }
  }

  const trimmed = rawError ? rawError.trim() : '';

  // Exact BYOK error codes thrown by ProviderAdapter.checkLinguistic (only when source === 'byok')
  if (source === 'byok' && trimmed) {
    const byokTranslated = translateByokCode(trimmed, providerLabel);
    if (byokTranslated) return byokTranslated;
  }

  const errorLower = (rawError || '').toLowerCase();

  // 1. Missing required query parameter
  if (errorLower.includes('missing required query parameter')) {
    return {
      message: "Something went wrong sending your request.",
      nextAction: "Refresh the page and try searching again."
    };
  }

  // 2. Invalid query name
  if (errorLower.includes('invalid query name') || errorLower.includes('invalid domain query name')) {
    return {
      message: "We couldn't process that name.",
      nextAction: "Please enter a valid brand name containing letters or numbers."
    };
  }

  // 3. Timeout
  if (errorLower === 'timeout' || errorLower.includes('timeout of') || errorLower.includes('aborterror')) {
    return {
      message: "The service took too long to respond. This result is excluded from your overall score.",
      nextAction: "This usually means their servers are busy. Please try again in a few moments."
    };
  }

  // 4. Missing Config (PAT or Gemini Key)
  if (errorLower.includes('missing github_pat') || errorLower.includes('missing gemini_api_key')) {
    return {
      message: "This check is temporarily unavailable on our side. It is excluded from your score.",
      nextAction: "This check has been skipped and does not affect your overall score."
    };
  }

  // 5. Rate Limits (System)
  if (errorLower.includes('rate limit check failed') || errorLower.includes('quota exceeded')) {
    const nextReset = getNextMidnightPT();
    const localTimeStr = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short'
    }).format(nextReset);

    return {
      message: `We've reached our global daily limit. This limit resets at ${localTimeStr}. This result is excluded from your score.`,
      nextAction: "Unlock immediate access by providing your own API key in the settings panel.",
      actionType: 'openSettings'
    };
  }

  // 6. Target Platform Blocks / Changes / Structure
  if (errorLower.includes('unrecognized title pattern') || errorLower.includes('unparseable whois')) {
    return {
      message: "This platform recently changed their layout. This result is excluded from your overall score.",
      nextAction: "Our automated check couldn't read the page. Please click the link to verify manually."
    };
  }

  if (
    /http \d{3}/.test(errorLower) || 
    errorLower === 'network error' ||
    errorLower === 'upstream error' ||
    errorLower.includes('fetch failed') || 
    errorLower.includes('endpoint execution error') || 
    errorLower.includes('probe') || 
    errorLower.includes('github user api error') || 
    errorLower.includes('repo search api error') || 
    errorLower.includes('tld checks could not be verified')
  ) {
    return {
      message: "We couldn't connect to this platform right now. This result is excluded from your overall score.",
      nextAction: "They might be blocking automated checks or experiencing downtime. Please verify manually via the link."
    };
  }

  // 7. BYOK / Proxy
  if (errorLower.includes('missing x-openai-key') || errorLower.includes('missing x-api-key') || errorLower.includes('missing x-goog-api-key')) {
    return {
      message: "Your API key is missing.",
      nextAction: "Please add your API key in the settings panel to continue.",
      actionType: 'openSettings'
    };
  }

  if (errorLower.includes('proxy rate limit exceeded')) {
    return {
      message: "You're sending too many requests too quickly.",
      nextAction: "To protect our edge servers, you've been temporarily paused. Please try again in an hour."
    };
  }

  // 8. BYOK Provider Errors
  if (
    errorLower.includes('[api error 401]') || 
    errorLower.includes('[api error 403]') ||
    errorLower.includes('api key not valid') ||
    errorLower.includes('api_key_invalid')
  ) {
    return {
      message: "Your API key was rejected. This result is excluded from your overall score.",
      nextAction: "Please verify your key is correct, active, and has available billing credits."
    };
  }

  if (errorLower.includes('[api error 429]')) {
    return {
      message: "Your API key has hit a rate limit. This result is excluded from your overall score.",
      nextAction: "You are sending requests too fast or have run out of credits. Check your provider's dashboard."
    };
  }

  if (errorLower.includes('[api error 5')) {
    return {
      message: "The AI provider's servers are struggling. This result is excluded from your overall score.",
      nextAction: "The provider is experiencing downtime or errors. Please check their status page or try again later."
    };
  }

  // Catch-all default fallback
  return {
    message: "An unexpected error occurred while processing this check.",
    nextAction: "This result has been safely excluded from your overall score. Please try again later."
  };
}
