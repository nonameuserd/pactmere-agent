/**
 * Build `Authorization: Pactmere <agentId> <signature>`.
 */
export function formatPactmereAuthorization(agentId: string, signature: string): string {
  return `Pactmere ${agentId} ${signature}`;
}

/**
 * Auth headers after attest/hello. Empty object when credential is missing.
 */
export function pactmereAuthHeaders(
  agentId: string | undefined,
  signature: string | undefined,
): Record<string, string> {
  if (!agentId || !signature) return {};
  return {
    Authorization: formatPactmereAuthorization(agentId, signature),
    "X-Pactmere-Agent-Id": agentId,
    "X-Pactmere-Signature": signature,
  };
}

/**
 * Build `Authorization: Pactmere-Session <sessionToken>` for Node proxies / OpenAPI connector actions.
 * Do not put this value into LLM-visible prompts or page JS.
 */
export function formatPactmereSessionAuthorization(sessionToken: string): string {
  return `Pactmere-Session ${sessionToken}`;
}

/**
 * Gateway session auth headers. Empty when token missing.
 */
export function pactmereSessionAuthHeaders(
  sessionToken: string | undefined,
): Record<string, string> {
  if (!sessionToken) return {};
  return {
    Authorization: formatPactmereSessionAuthorization(sessionToken),
    "X-Pactmere-Session": sessionToken,
  };
}
