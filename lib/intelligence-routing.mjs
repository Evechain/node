const FRESH_OR_EXTERNAL_INTENT = /\b(latest|newest|current|today|yesterday|tomorrow|recent|this week|this month|this year|news|headlines|breaking|released|release date|new version|current version|up to date|up-to-date|pricing|price today|best|top|compare|comparison|versus|vs|pros and cons|recommend|recommendations|what happened|who is|who was|when did|where is)\b/i;
const QUESTION_INTENT = /[?]|\b(who|what|when|where|why|how|is|are|am|was|were|do|does|did|can|could|would|should|will|explain|define|describe|tell me about)\b/i;
const DEFINITION_INTENT = /^(?:what is|what are|define|explain|meaning of|tell me about|what does|can you explain)\b/i;
const WORKSPACE_ACTION = /\b(connect|configure|configuration|create|deploy|deployment|provision|launch|manage|open|sign in|log in|login|register|verify|verification|inspect|check|reset|recover|change|update|add|remove|setup|set up|install|workspace|node console|node agent|my account|my node|my deployment|my network|provider token|api key|vps providers?|supported providers|network status|where do i|how do i)\b/i;

function normalize(value) {
  return String(value || "").toLocaleLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9?]+/g, " ")
    .trim();
}

/**
 * Routes submitted questions to public research only when external evidence is
 * likely to add value. Local workspace actions and high-confidence local
 * matches stay inside Evechain. This is deterministic and requires no model.
 *
 * @param {string} query
 * @param {Array<{score?: number, item?: {title?: string, category?: string}}>} localMatches
 * @returns {boolean}
 */
export function shouldResearchPublicWeb(query, localMatches = []) {
  const clean = String(query || "").trim();
  if (clean.length < 3) return false;

  const normalized = normalize(clean);
  const personalWorkspaceIntent =
    /\b(my|our|this) (evechain )?(workspace|account|node|deployment|network|server|provider connection|session)\b/.test(normalized);

  if (personalWorkspaceIntent) return false;
  // Unknown definitions need public evidence; known definitions are served by
  // the local glossary before this routing function is called.
  if (DEFINITION_INTENT.test(normalized)) return true;
  if (FRESH_OR_EXTERNAL_INTENT.test(normalized)) return true;

  const topScore = localMatches[0]?.score || 0;
  if (WORKSPACE_ACTION.test(normalized)) return false;
  if (localMatches.length > 0 && topScore >= 28) return false;

  // Treat unmatched search terms as public-topic discovery, even without a
  // question mark. Strong local hits remain local to avoid unnecessary fetches.
  if (!QUESTION_INTENT.test(normalized)) return localMatches.length === 0 || topScore < 28;
  return true;
}


const DIRECT_NAVIGATION_INTENT = /^(?:open|go to|navigate to|take me to|view|browse)\\b/i;
export function shouldAskEve(query, localMatches = []) {
  const clean = String(query || "").trim();
  if (clean.length < 3) return false;
  const normalized = normalize(clean);
  const topScore = Number(localMatches[0]?.score || 0);
  if (DIRECT_NAVIGATION_INTENT.test(normalized)) return false;
  if (QUESTION_INTENT.test(normalized) || FRESH_OR_EXTERNAL_INTENT.test(normalized)) return true;
  if (/\\b(help me|i need help|i am stuck|i'm stuck|debug|troubleshoot|reason through)\\b/i.test(normalized)) return true;
  if (WORKSPACE_ACTION.test(normalized) && topScore >= 26) return false;
  return localMatches.length === 0 || topScore < 26;
}
