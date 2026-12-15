// Shared by the endpoint and the page. Kept apart so the page does not bundle the endpoint.

/**
 * The last line of an answer the model stopped in the middle of. Hosts such
 * as Vercel end an errored response stream as if it were complete, so the
 * failure is said in the stream itself, as an OpenUI Lang comment that any
 * parser skips.
 */
export const BROKEN_OFF = '# openui-console: the model stopped before finishing'
