export interface TranslatedError {
  message: string;
  nextAction: string;
  actionType?: 'openSettings';
}

export function translateError(rawError: string | null | undefined): TranslatedError | null {
  if (!rawError) return null;

  const errorLower = rawError.toLowerCase();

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
  if (errorLower.includes('timeout of') || errorLower.includes('aborterror')) {
    return {
      message: "The service took too long to respond. This result is excluded from your overall score.",
      nextAction: "This usually means their servers are busy. Please try again in a few moments."
    };
  }

  // 4. Missing Config (PAT or Gemini Key)
  if (errorLower.includes('missing github_pat') || errorLower.includes('missing gemini_api_key')) {
    return {
      message: "This check is temporarily unavailable.",
      nextAction: "This check has been skipped and does not affect your overall score."
    };
  }

  // Helper to compute next midnight Pacific Time
  const getNextMidnightPT = () => {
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
      if (parseInt(formatter.format(d)) === 0) {
        break;
      }
    }
    return d;
  };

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
    errorLower.includes('gemini api error 400') ||
    errorLower.includes('[api error 400]')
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
