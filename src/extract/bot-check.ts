/**
 * Tells a bot check or a waiting room from the page that was asked for.
 * Pure: page text in, yes or no out. A site that answers this way has refused
 * us, and the rule is to stop, never to work around it.
 */

/**
 * Marks that only a bot check or a waiting room carries. A normal page loads
 * the bot-detection script as well, so its address alone proves nothing, and
 * a Turnstile widget alone is a form (a newsletter sign-up), not a check.
 */
const CHECK_MARKERS: readonly RegExp[] = [/<title>\s*Just a moment\.\.\.\s*<\/title>/i, /<title>\s*Attention Required!/i, /_cf_chl_opt|__cf_chl_|cf-chl-/i, /cf-waiting-room|You are now in line/i]

/** True when the page is a bot check or a waiting room rather than the page that was asked for. */
export const looksLikeBotCheck = (html: string): boolean => CHECK_MARKERS.some((marker) => marker.test(html))
