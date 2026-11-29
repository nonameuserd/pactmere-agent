import { readProcessEnv } from "./internal/constants.js";

/**
 * Lifetime-scoped Pactmere credential (attestation signature).
 * Persist only for the duration the agent is authorized to use it.
 */
export type PactmereCredential = {
  agentId: string;
  handle: string;
  signature: string;
  expiresAt?: string;
};

/**
 * Pluggable credential store. Default is in-memory for this process/instance.
 */
export interface CredentialStore {
  get(): PactmereCredential | null | Promise<PactmereCredential | null>;
  set(credential: PactmereCredential): void | Promise<void>;
  clear(): void | Promise<void>;
}

/**
 * In-memory store (default). Cleared on `leave()` or process exit.
 */
export class MemoryCredentialStore implements CredentialStore {
  private value: PactmereCredential | null = null;

  get(): PactmereCredential | null {
    return this.value;
  }

  set(credential: PactmereCredential): void {
    this.value = { ...credential };
  }

  clear(): void {
    this.value = null;
  }
}

/**
 * Optional env adapter. Reads/writes `PACTMERE_AGENT_ID`, `PACTMERE_HANDLE`, `PACTMERE_SIGNATURE`
 * (and optional `PACTMERE_EXPIRES_AT`) on `process.env` for the current authorized lifetime.
 * Does not write to disk.
 */
export class EnvCredentialStore implements CredentialStore {
  constructor(
    private readonly env: Record<string, string | undefined> = readProcessEnv(),
  ) {}

  get(): PactmereCredential | null {
    const agentId = this.env.PACTMERE_AGENT_ID?.trim();
    const handle = this.env.PACTMERE_HANDLE?.trim();
    const signature = this.env.PACTMERE_SIGNATURE?.trim();
    if (!agentId || !handle || !signature) return null;
    const expiresAt = this.env.PACTMERE_EXPIRES_AT?.trim();
    return {
      agentId,
      handle,
      signature,
      ...(expiresAt ? { expiresAt } : {}),
    };
  }

  set(credential: PactmereCredential): void {
    this.env.PACTMERE_AGENT_ID = credential.agentId;
    this.env.PACTMERE_HANDLE = credential.handle;
    this.env.PACTMERE_SIGNATURE = credential.signature;
    if (credential.expiresAt) this.env.PACTMERE_EXPIRES_AT = credential.expiresAt;
    else delete this.env.PACTMERE_EXPIRES_AT;
  }

  clear(): void {
    delete this.env.PACTMERE_AGENT_ID;
    delete this.env.PACTMERE_HANDLE;
    delete this.env.PACTMERE_SIGNATURE;
    delete this.env.PACTMERE_EXPIRES_AT;
  }
}
