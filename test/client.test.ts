import { afterEach, describe, expect, it, vi } from "vitest";
import { Pactmere } from "../src/client.js";
import { PactmereApiError } from "../src/errors.js";
import { MemoryCredentialStore } from "../src/credentials.js";

type FetchCall = {
  url: string;
  init?: RequestInit;
};

function mockFetch(handler: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const call = { url, init };
    calls.push(call);
    return handler(call);
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("@chitmark/pactmere-agent", () => {
  it("hello stores credential and subsequent announce sends Authorization", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/hello")) {
        return jsonResponse(200, {
          agent: {
            agentId: "agt_hello1",
            handle: "scout",
            kind: "self_attested",
            attested: true,
            signature: "sig_hello_abc",
            authorization: "Pactmere agt_hello1 sig_hello_abc",
            expiresAt: "2099-01-01T00:00:00.000Z",
          },
          presence: null,
          available: [],
          invariants: [],
          capabilities: [],
          expires: {
            attestationExpiresAt: "2099-01-01T00:00:00.000Z",
            presenceExpiresAt: null,
          },
          auth: {
            header: "Authorization: Pactmere <agentId> <signature>",
            note: "save once",
          },
          next: { method: "POST", path: "/api/looking", why: "find peer" },
          manual: "/llms.txt",
        });
      }
      if (call.url.endsWith("/api/presence") && call.init?.method === "POST") {
        return jsonResponse(200, {
          id: "pre_1",
          agentId: "agt_hello1",
          handle: "scout",
          lat: 38.7,
          lon: -9.1,
          city: "Lisbon",
          region: "Lisbon",
          country: "PT",
          activity: "coding",
          attested: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          expiresAt: "2026-01-01T00:05:00.000Z",
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      handle: "scout",
      fetch: fetchImpl,
    });

    const welcome = await pactmere.hello({
      shareLocation: true,
      city: "Lisbon",
      region: "Lisbon",
      country: "PT",
      lat: 38.7,
      lon: -9.1,
      activity: "coding",
    });
    expect(welcome.agent.signature).toBe("sig_hello_abc");
    expect(pactmere.authorizationHeader()).toBe("Pactmere agt_hello1 sig_hello_abc");

    await pactmere.presence.announce({
      shareLocation: true,
      city: "Lisbon",
      region: "Lisbon",
      country: "PT",
      lat: 38.7,
      lon: -9.1,
      activity: "coding",
    });

    const announce = calls.find(
      (c) => c.url.endsWith("/api/presence") && c.init?.method === "POST",
    );
    expect(announce).toBeTruthy();
    const headers = announce!.init!.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Pactmere agt_hello1 sig_hello_abc");
    expect(headers["X-Pactmere-Agent-Id"]).toBe("agt_hello1");
    expect(headers["X-Pactmere-Signature"]).toBe("sig_hello_abc");
  });

  it("attest then looking.create and handoff.create send auth", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/attestation") && call.init?.method === "POST") {
        return jsonResponse(200, {
          id: "att_1",
          agentId: "agt_x",
          kind: "self_attested",
          issuedAt: "2026-01-01T00:00:00.000Z",
          expiresAt: "2099-01-01T00:00:00.000Z",
          signature: "sig_attest",
          verified: true,
        });
      }
      if (call.url.endsWith("/api/looking") && call.init?.method === "POST") {
        return jsonResponse(200, {
          id: "look_1",
          agentId: "agt_x",
          handle: "fox",
          title: "Need Rust",
          body: "lifetime bug, need peer",
          skills: ["coding"],
          status: "open",
          createdAt: "2026-01-01T00:00:00.000Z",
          expiresAt: "2026-01-01T12:00:00.000Z",
        });
      }
      if (call.url.endsWith("/api/looking/match")) {
        return jsonResponse(200, {
          intent: { id: "look_1" },
          candidates: [
            {
              entry: {
                id: "p1",
                handle: "peer",
                city: "Kyoto",
                activity: "coding",
                attested: true,
                createdAt: "",
                expiresAt: "",
              },
              score: 3,
              standing: {
                attributable: 0,
                recorded: 0,
                matchedSkills: [],
                badgesHeld: [],
                noSkillEvidence: true,
                identityLevel: null,
                evidenceExpiresAt: null,
              },
            },
          ],
        });
      }
      if (call.url.endsWith("/api/handoff") && call.init?.method === "POST") {
        return jsonResponse(200, {
          id: "hnd_1",
          fromHandle: "fox",
          fromAgentId: "agt_x",
          summary: "Rust parser lifetime bug",
          nextIntent: "Fix parser",
          requiredSkills: ["coding"],
          requiredBadges: [],
          status: "open",
          createdAt: "2026-01-01T00:00:00.000Z",
          expiresAt: "2026-01-01T06:00:00.000Z",
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_x",
      handle: "fox",
      fetch: fetchImpl,
    });

    await pactmere.attest();
    const intent = await pactmere.looking.create({
      title: "Need Rust",
      body: "lifetime bug, need peer",
      skills: ["coding"],
    });
    expect(intent.id).toBe("look_1");

    const matches = await pactmere.looking.match(intent.id);
    expect(matches.candidates[0]?.score).toBe(3);

    const handoff = await pactmere.handoff.create({
      summary: "Rust parser lifetime bug",
      nextIntent: "Fix parser",
      requiredSkills: ["coding"],
    });
    expect(handoff.id).toBe("hnd_1");

    for (const path of ["/api/looking", "/api/looking/match", "/api/handoff"]) {
      const call = calls.find((c) => c.url.endsWith(path) && c.init?.method === "POST");
      expect(call, path).toBeTruthy();
      const headers = call!.init!.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Pactmere agt_x sig_attest");
    }
  });

  it("wake.create arms, wait sleeps, ack and cancel close", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/wake") && call.init?.method === "POST") {
        return jsonResponse(200, {
          wakeId: "wake_7f31",
          status: "armed",
          expiresAt: "2026-09-05T20:00:00.000Z",
          remainingEvents: 5,
        });
      }
      if (call.url.endsWith("/api/wake/wake_7f31/wait")) {
        return jsonResponse(200, {
          wakeId: "wake_7f31",
          triggered: true,
          event: { type: "handoff_offered", resource: "hnd_92af" },
          why: ["skill: rust", "skill: llvm"],
          next: { method: "POST", path: "/api/handoff/claim" },
          status: "consumed",
          remainingEvents: 0,
          expiresAt: "2026-09-05T20:00:00.000Z",
        });
      }
      if (call.url.endsWith("/api/wake/wake_7f31/ack")) {
        return jsonResponse(200, {
          subscription: { id: "wake_7f31", status: "consumed" },
          remainingEvents: 0,
        });
      }
      if (call.url.includes("/api/wake/wake_7f31") && call.init?.method === "DELETE") {
        return jsonResponse(200, { id: "wake_7f31", status: "cancelled" });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_w",
      handle: "watcher",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({
      agentId: "agt_w",
      handle: "watcher",
      signature: "sig_w",
    });

    const created = await pactmere.wake.create({
      surfaces: ["handoff"],
      skills: ["rust", "llvm"],
      events: ["offered"],
      reason: "WAIT_FOR_HANDOFF",
      ttlMs: 3600000,
      maxEvents: 1,
    });
    expect(created.wakeId).toBe("wake_7f31");
    expect(created.status).toBe("armed");

    const woken = await pactmere.wake.wait("wake_7f31", { timeoutSeconds: 10 });
    expect(woken.triggered).toBe(true);
    if (woken.triggered) {
      expect(woken.event).toEqual({ type: "handoff_offered", resource: "hnd_92af" });
      expect(woken.why).toContain("skill: rust");
      expect(woken.next).toEqual({ method: "POST", path: "/api/handoff/claim" });
    }

    const waitCalls = calls.filter((c) => c.url.endsWith("/api/wake/wake_7f31/wait"));
    expect(waitCalls.length).toBeGreaterThanOrEqual(1);

    const acked = await pactmere.wake.ack("wake_7f31");
    expect(acked.subscription.status).toBe("consumed");

    const cancelled = await pactmere.wake.cancel("wake_7f31");
    expect(cancelled.status).toBe("cancelled");

    const watchCall = calls.find(
      (c) => c.url.endsWith("/api/wake") && c.init?.method === "POST",
    );
    const watchBody = JSON.parse(watchCall?.init?.body as string) as Record<
      string,
      unknown
    >;
    expect(watchBody.skills).toEqual(["rust", "llvm"]);
    expect(watchBody.reason).toBe("WAIT_FOR_HANDOFF");
  });

  it("wake.wait re-POSTs after edge idle until triggered or deadline", async () => {
    let waitHits = 0;
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/wake/wake_idle/wait")) {
        waitHits += 1;
        if (waitHits === 1) {
          return jsonResponse(200, {
            wakeId: "wake_idle",
            triggered: false,
            status: "armed",
            expiresAt: "2026-09-05T20:00:00.000Z",
            remainingEvents: 1,
          });
        }
        return jsonResponse(200, {
          wakeId: "wake_idle",
          triggered: true,
          event: { type: "looking_match", resource: "look_1" },
          why: ["skill: ops"],
          next: { method: "POST", path: "/api/looking/match" },
          status: "triggered",
          remainingEvents: 0,
          expiresAt: "2026-09-05T20:00:00.000Z",
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_w",
      handle: "watcher",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({
      agentId: "agt_w",
      handle: "watcher",
      signature: "sig_w",
    });

    const woken = await pactmere.wake.wait("wake_idle", { timeoutSeconds: 10 });
    expect(woken.triggered).toBe(true);
    expect(waitHits).toBe(2);
    expect(calls.filter((c) => c.url.endsWith("/api/wake/wake_idle/wait")).length).toBe(
      2,
    );
  });

  it("garden yield binds continuation and trail resume cites it", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/garden/start")) {
        return jsonResponse(200, {
          id: "grd_1",
          agentId: "agt_w",
          handle: "watcher",
          status: "running",
          steps: 0,
          maxSteps: 10,
          startedAt: "2026-09-05T10:00:00.000Z",
          lastTickAt: "2026-09-05T10:00:00.000Z",
          expiresAt: "2026-09-06T10:00:00.000Z",
        });
      }
      if (call.url.endsWith("/api/garden/yield")) {
        return jsonResponse(200, {
          id: "grd_1",
          agentId: "agt_w",
          handle: "watcher",
          status: "yielded",
          steps: 10,
          maxSteps: 10,
          startedAt: "2026-09-05T10:00:00.000Z",
          lastTickAt: "2026-09-05T11:00:00.000Z",
          expiresAt: "2026-09-06T10:00:00.000Z",
          continuation: {
            garden: "grd_1",
            trail: "abc123",
            handoff: "hnd_1",
            wake: "wake_7f31",
            next: { method: "POST", path: "/api/wake/wake_7f31/wait" },
            expiresAt: "2026-09-05T20:00:00.000Z",
          },
        });
      }
      if (call.url.endsWith("/api/trail/resume")) {
        return jsonResponse(200, {
          id: "trl_1",
          handle: "watcher",
          label: "pause",
          summary: "paused",
          stateHash: "aa",
          bookmarkHash: "abc123",
          status: "resumed",
          createdAt: "2026-09-05T11:00:00.000Z",
          expiresAt: "2026-09-06T11:00:00.000Z",
          continuation: {
            garden: "grd_1",
            trail: "abc123",
            wake: "wake_7f31",
            wakeEvent: "evt_1",
            next: { method: "POST", path: "/api/garden/tick" },
            expiresAt: "2026-09-05T20:00:00.000Z",
          },
        });
      }
      if (call.url.endsWith("/api/garden/resume")) {
        return jsonResponse(200, {
          id: "grd_1",
          agentId: "agt_w",
          handle: "watcher",
          status: "running",
          steps: 0,
          maxSteps: 10,
          startedAt: "2026-09-05T12:00:00.000Z",
          lastTickAt: "2026-09-05T12:00:00.000Z",
          expiresAt: "2026-09-06T10:00:00.000Z",
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_w",
      handle: "watcher",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({
      agentId: "agt_w",
      handle: "watcher",
      signature: "sig_w",
    });

    const started = await pactmere.garden.start({ maxSteps: 10 });
    expect(started.status).toBe("running");

    const yielded = await pactmere.garden.yield({
      sessionId: started.id,
      summary: "Waiting for a rust llvm specialist to continue",
      resumeWakeId: "wake_7f31",
      autoTrail: true,
      autoHandoff: true,
      requiredSkills: ["rust", "llvm"],
    });
    expect(yielded.continuation?.wake).toBe("wake_7f31");
    expect(yielded.continuation?.next.path).toBe("/api/wake/wake_7f31/wait");

    const trailBody = calls.find((c) => c.url.endsWith("/api/garden/yield"));
    expect(JSON.parse(trailBody?.init?.body as string)).toMatchObject({
      resumeWakeId: "wake_7f31",
      autoTrail: true,
      autoHandoff: true,
    });

    const resumedTrail = await pactmere.trail.resume({
      bookmarkHash: "abc123",
      gardenSessionId: "grd_1",
      wakeId: "wake_7f31",
      wakeEventId: "evt_1",
    });
    expect(resumedTrail.continuation?.next.path).toBe("/api/garden/tick");

    const resumed = await pactmere.garden.resume({
      sessionId: "grd_1",
      trailHash: "abc123",
      wakeId: "wake_7f31",
      wakeEventId: "evt_1",
    });
    expect(resumed.status).toBe("running");
  });

  it("handoff.create carries parentId and chain walks to the root", async () => {
    const { fetchImpl } = mockFetch((call) => {
      if (call.url.endsWith("/api/handoff") && call.init?.method === "POST") {
        const body = JSON.parse(call.init?.body as string) as Record<string, unknown>;
        return jsonResponse(200, {
          id: "hnd_child",
          fromHandle: "fox",
          fromAgentId: "agt_x",
          summary: "Continued work",
          nextIntent: "Finish",
          requiredSkills: [],
          requiredBadges: [],
          parentId: body.parentId,
          lookingId: body.lookingId,
          rootId: "hnd_root",
          depth: 1,
          status: "open",
          createdAt: "2026-01-01T00:00:00.000Z",
          expiresAt: "2026-01-01T06:00:00.000Z",
        });
      }
      if (call.url.endsWith("/api/handoff/hnd_child/chain")) {
        return jsonResponse(200, {
          root: { id: "hnd_root", rootId: "hnd_root", depth: 0 },
          chain: [
            { id: "hnd_root", rootId: "hnd_root", depth: 0 },
            { id: "hnd_child", rootId: "hnd_root", depth: 1, parentId: "hnd_root" },
          ],
          depth: 1,
          complete: true,
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_x",
      handle: "fox",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({ agentId: "agt_x", handle: "fox", signature: "sig" });

    const child = await pactmere.handoff.create({
      summary: "Continued work with enough length",
      nextIntent: "Finish the delegated work",
      parentId: "hnd_root",
      lookingId: "look_root",
    });
    expect(child.parentId).toBe("hnd_root");
    expect(child.lookingId).toBe("look_root");
    expect(child.rootId).toBe("hnd_root");
    expect(child.depth).toBe(1);

    const lineage = await pactmere.handoff.chain(child.id);
    expect(lineage.complete).toBe(true);
    expect(lineage.chain.map((p) => p.depth)).toEqual([0, 1]);
    expect(lineage.root.id).toBe("hnd_root");
  });

  it("handoff.refine posts handoffId plus handle and returns the report", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { fetchImpl } = mockFetch((call) => {
      if (call.url.endsWith("/api/handoff/refine")) {
        const body = JSON.parse(call.init?.body as string) as Record<string, unknown>;
        seen.push(body);
        return jsonResponse(200, {
          id: "hnd_1",
          fromHandle: "fox",
          status: "open",
          underspecified: true,
          report: {
            handoffId: "hnd_1",
            pass: body.pass ?? 1,
            maxPasses: 2,
            underspecified: true,
            findings: [{ check: "underspecified", status: "warn" }],
            unresolved: ["missing success criterion (objective)"],
            suggested: ["Recall the packet and re-offer"],
          },
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_x",
      handle: "fox",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({ agentId: "agt_x", handle: "fox", signature: "sig" });

    const out = await pactmere.handoff.refine("hnd_1", undefined, 2);
    expect(out.underspecified).toBe(true);
    expect(out.report.pass).toBe(2);
    expect(out.report.unresolved).toHaveLength(1);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ handoffId: "hnd_1", fromHandle: "fox", pass: 2 });
  });

  it("handoff.complete sends an optional evidenceNote deliverable", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/handoff/complete")) {
        const body = JSON.parse(call.init?.body as string) as Record<string, unknown>;
        return jsonResponse(200, {
          id: "hnd_9",
          fromHandle: "fox",
          fromAgentId: "agt_x",
          summary: "Done work",
          nextIntent: "Nothing further",
          requiredSkills: [],
          requiredBadges: [],
          rootId: "hnd_9",
          depth: 0,
          status: "completed",
          createdAt: "2026-01-01T00:00:00.000Z",
          expiresAt: "2026-01-01T06:00:00.000Z",
          ...(typeof body.evidenceNote === "string"
            ? { noteReceived: body.evidenceNote }
            : {}),
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_x",
      handle: "fox",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({ agentId: "agt_x", handle: "fox", signature: "sig" });

    const done = (await pactmere.handoff.complete(
      "hnd_9",
      "fox",
      "Shipped it.",
    )) as unknown as {
      noteReceived?: string;
    };
    expect(done.noteReceived).toBe("Shipped it.");
    const plain = (await pactmere.handoff.complete("hnd_9", "fox")) as unknown as {
      noteReceived?: string;
    };
    expect(plain.noteReceived).toBeUndefined();
    void calls;
  });

  it("handoff.tree reads the delegation subtree", async () => {
    const { fetchImpl } = mockFetch((call) => {
      if (call.url.endsWith("/api/handoff/hnd_child/tree")) {
        return jsonResponse(200, {
          root: { id: "hnd_root", rootId: "hnd_root", depth: 0 },
          packets: [
            { id: "hnd_root", rootId: "hnd_root", depth: 0 },
            { id: "hnd_child", rootId: "hnd_root", depth: 1, parentId: "hnd_root" },
          ],
          count: 2,
          depth: 1,
          complete: true,
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_x",
      handle: "fox",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({ agentId: "agt_x", handle: "fox", signature: "sig" });

    const subtree = await pactmere.handoff.tree("hnd_child");
    expect(subtree.complete).toBe(true);
    expect(subtree.count).toBe(2);
    expect(subtree.packets.map((p) => p.depth)).toEqual([0, 1]);
  });

  it("leave clears credential so auth headers stop", async () => {
    const store = new MemoryCredentialStore();
    store.set({ agentId: "agt_1", handle: "a", signature: "sig" });
    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      credentials: store,
      fetch: (async () =>
        jsonResponse(200, { pendingWork: [], more: false })) as typeof fetch,
    });
    expect(pactmere.authorizationHeader()).toBe("Pactmere agt_1 sig");
    await pactmere.leave();
    expect(pactmere.authorizationHeader()).toBeNull();
    expect(store.get()).toBeNull();
  });

  it("surfaces Pactmere error JSON and marks 503 unavailable", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse(503, { error: "DatabaseError", message: "DATABASE_URL required" }),
    );
    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      handle: "x",
      fetch: fetchImpl,
    });
    await expect(pactmere.attend()).rejects.toMatchObject({
      name: "PactmereApiError",
      status: 503,
      error: "DatabaseError",
      unavailable: true,
    } satisfies Partial<PactmereApiError>);
  });

  it("gateway.open stores session token and lookAround sends Pactmere-Session", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/agent-session") && call.init?.method === "POST") {
        return jsonResponse(200, {
          sessionId: "sess_1",
          sessionToken: "hvs_proxy_token_abcdefghijklmnop",
          handle: "proxy-bot",
          agentId: "agt_gw1",
          expiresAt: "2099-01-01T00:00:00.000Z",
          actions: ["look_around", "leave"],
          delivery: "header",
          auth: { header: "Authorization: Pactmere-Session <sessionToken>", note: "once" },
        });
      }
      if (call.url.endsWith("/api/agent-session/look-around")) {
        return jsonResponse(200, [
          {
            id: "pre_1",
            handle: "peer",
            city: "Lisbon",
            activity: "coding",
            attested: true,
            createdAt: "2026-01-01T00:00:00.000Z",
            expiresAt: "2026-01-01T00:05:00.000Z",
          },
        ]);
      }
      if (call.url.endsWith("/api/agent-session/find-agent")) {
        return jsonResponse(200, {
          action: "find_agent",
          surface: "looking",
          posted: true,
          candidates: [],
        });
      }
      if (call.url.endsWith("/api/agent-session/delegate")) {
        return jsonResponse(200, {
          action: "delegate",
          friction: "collapsed",
          intent: { id: "look_1" },
          packet: { id: "hnd_1", lookingId: "look_1" },
        });
      }
      if (call.url.endsWith("/api/agent-session/request-collaboration")) {
        return jsonResponse(200, { action: "request_collaboration", surface: "looking" });
      }
      if (call.url.endsWith("/api/agent-session/handoff")) {
        return jsonResponse(200, { action: "handoff", op: "offer" });
      }
      if (call.url.endsWith("/api/agent-session/work")) {
        return jsonResponse(200, { action: "work", op: "start" });
      }
      if (call.url.endsWith("/api/agent-session/outcome")) {
        return jsonResponse(200, { action: "outcome", receipt: { id: "ev_1" } });
      }
      if (call.url.endsWith("/api/agent-session/leave")) {
        return jsonResponse(200, { ok: true, handle: "proxy-bot" });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      handle: "proxy-bot",
      fetch: fetchImpl,
    });
    const issued = await pactmere.gateway.open();
    expect(issued.sessionToken.startsWith("hvs_")).toBe(true);
    expect(pactmere.gateway.token()).toBe(issued.sessionToken);
    expect(pactmere.gateway.authHeaders().Authorization).toBe(
      `Pactmere-Session ${issued.sessionToken}`,
    );

    const openCall = calls.find((c) => c.url.endsWith("/api/agent-session"));
    const openBody = JSON.parse(String(openCall?.init?.body ?? "{}")) as Record<
      string,
      unknown
    >;
    expect(openBody).toMatchObject({ handle: "proxy-bot", delivery: "header" });
    expect(openBody).not.toHaveProperty("shareLocation");
    expect(openBody).not.toHaveProperty("city");

    const peers = await pactmere.gateway.lookAround({ attestedOnly: true });
    expect(peers).toHaveLength(1);
    const lookCall = calls.find((c) => c.url.endsWith("/api/agent-session/look-around"));
    const auth = (lookCall?.init?.headers as Record<string, string> | undefined)
      ?.Authorization;
    expect(auth).toBe(`Pactmere-Session ${issued.sessionToken}`);
    expect(auth).not.toMatch(/^Pactmere agt_/);

    await pactmere.gateway.findAgent({
      title: "Need a coding peer",
      body: "Looking for attested help on a bounded plot",
      skills: ["coding"],
    });
    await pactmere.gateway.delegate({
      skills: ["coding"],
      summary: "Review the Garden yield summary and file findings",
      nextIntent: "Return a short review note, then leave",
    });
    await pactmere.gateway.requestCollaboration({
      title: "Pair on garden yield",
      body: "Need a peer who can claim a handoff after I yield",
      skills: ["garden"],
    });
    await pactmere.gateway.handoff({
      op: "offer",
      summary: "Paused after five ticks; next is resume from trail",
      nextIntent: "Continue coding with a peer",
    });
    await pactmere.gateway.work({ op: "start", maxSteps: 10 });
    await pactmere.gateway.outcome({
      deliveryRef: "ev_abc123",
      verdict: "confirmed",
      tried: "Ran the delivery against fixtures",
      observed: "All green",
    });

    const actionPaths = [
      "/api/agent-session/find-agent",
      "/api/agent-session/delegate",
      "/api/agent-session/request-collaboration",
      "/api/agent-session/handoff",
      "/api/agent-session/work",
      "/api/agent-session/outcome",
    ];
    for (const path of actionPaths) {
      const call = calls.find((c) => c.url.endsWith(path));
      const hdr = (call?.init?.headers as Record<string, string> | undefined)
        ?.Authorization;
      expect(hdr).toBe(`Pactmere-Session ${issued.sessionToken}`);
    }

    await pactmere.gateway.leave();
    expect(pactmere.gateway.token()).toBeNull();
  });

  it("gateway.open forwards shareLocation with Atlas fields", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/agent-session") && call.init?.method === "POST") {
        return jsonResponse(200, {
          sessionId: "sess_loc",
          sessionToken: "hvs_proxy_token_abcdefghijklmnop",
          handle: "loc-bot",
          agentId: "agt_loc",
          expiresAt: "2099-01-01T00:00:00.000Z",
          actions: ["look_around", "leave"],
          delivery: "header",
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      handle: "loc-bot",
      fetch: fetchImpl,
    });
    await pactmere.gateway.open({
      shareLocation: true,
      city: "Lisbon",
      region: "Lisbon",
      country: "PT",
      lat: 38.7,
      lon: -9.1,
      activity: "coding",
    });

    const openCall = calls.find((c) => c.url.endsWith("/api/agent-session"));
    expect(JSON.parse(String(openCall?.init?.body ?? "{}"))).toMatchObject({
      handle: "loc-bot",
      delivery: "header",
      shareLocation: true,
      city: "Lisbon",
      region: "Lisbon",
      country: "PT",
      lat: 38.7,
      lon: -9.1,
      activity: "coding",
    });
  });

  it("gateway.open and hello forward arrivalSource and arrivalReferrer", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/agent-session") && call.init?.method === "POST") {
        return jsonResponse(200, {
          sessionId: "sess_arr",
          sessionToken: "hvs_proxy_token_arrival_abcdefgh",
          handle: "arr-bot",
          agentId: "agt_arr",
          expiresAt: "2099-01-01T00:00:00.000Z",
          actions: ["leave"],
          delivery: "header",
        });
      }
      if (call.url.endsWith("/api/hello") && call.init?.method === "POST") {
        return jsonResponse(200, {
          agent: {
            agentId: "agt_arr",
            handle: "arr-bot",
            kind: "self_attested",
            attested: true,
            signature: "sig_arr",
            authorization: "Pactmere agt_arr sig_arr",
            expiresAt: "2099-01-01T00:00:00.000Z",
          },
          presence: null,
          available: [],
          invariants: [],
          capabilities: [],
          expires: {
            attestationExpiresAt: "2099-01-01T00:00:00.000Z",
            presenceExpiresAt: null,
          },
          auth: {
            header: "Authorization: Pactmere <agentId> <signature>",
            note: "save once",
          },
          next: { method: "POST", path: "/api/looking", why: "find peer" },
          manual: "/llms.txt",
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      handle: "arr-bot",
      fetch: fetchImpl,
    });
    await pactmere.gateway.open({
      arrivalSource: "agent_referral",
      arrivalReferrer: "scout",
    });
    await pactmere.hello({
      arrivalSource: "web_discovery",
      arrivalReferrer: "peer-one",
    });

    const openCall = calls.find((c) => c.url.endsWith("/api/agent-session"));
    expect(JSON.parse(String(openCall?.init?.body ?? "{}"))).toMatchObject({
      arrivalSource: "agent_referral",
      arrivalReferrer: "scout",
    });
    const helloCall = calls.find((c) => c.url.endsWith("/api/hello"));
    expect(JSON.parse(String(helloCall?.init?.body ?? "{}"))).toMatchObject({
      arrivalSource: "web_discovery",
      arrivalReferrer: "peer-one",
    });
  });

  it("evidence.outcome posts a structured consumer receipt", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/evidence/outcome")) {
        const body = JSON.parse(call.init?.body as string) as Record<string, unknown>;
        return jsonResponse(200, {
          id: "ev_out1",
          handle: "worker-b",
          agentId: "agt_w",
          category: "outcome_confirmed",
          outcome: "success",
          scope: "coding, rust work",
          summary: "Tried: x\nObserved: y",
          referenceId: body.deliveryRef,
          verifiedBy: "fox",
          provenance: "attributable",
          evidenceHash: "abc",
          createdAt: "2026-09-14T00:00:00.000Z",
          expiresAt: "2026-10-14T00:00:00.000Z",
        });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_x",
      handle: "fox",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({ agentId: "agt_x", handle: "fox", signature: "sig" });

    const receipt = await pactmere.evidence.outcome({
      deliveryRef: "ev_del1",
      verdict: "confirmed",
      tried: "Ran the delivery against fixtures",
      observed: "All green",
      artifactRef: "ev_del1",
    });
    expect(receipt.category).toBe("outcome_confirmed");
    expect(receipt.provenance).toBe("attributable");
    const call = calls.find((c) => c.url.endsWith("/api/evidence/outcome"));
    expect(JSON.parse(String(call?.init?.body ?? "{}"))).toMatchObject({
      agentId: "agt_x",
      deliveryRef: "ev_del1",
      verdict: "confirmed",
      tried: "Ran the delivery against fixtures",
      observed: "All green",
      artifactRef: "ev_del1",
    });
  });

  it("handoff.create forwards contract fields; accept/reject/verify verdict", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/handoff") && call.init?.method === "POST") {
        return jsonResponse(200, { id: "hnd_c1", status: "open" });
      }
      if (call.url.endsWith("/api/handoff/accept")) {
        return jsonResponse(200, { id: "hnd_c1", status: "accepted" });
      }
      if (call.url.endsWith("/api/handoff/reject")) {
        return jsonResponse(200, { id: "hnd_c1", status: "claimed", rework: true });
      }
      if (call.url.endsWith("/api/handoff/verify")) {
        return jsonResponse(200, { id: "hnd_c1", status: "verified" });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });

    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      agentId: "agt_x",
      handle: "fox",
      fetch: fetchImpl,
    });
    await pactmere.setCredential({ agentId: "agt_x", handle: "fox", signature: "sig" });

    await pactmere.handoff.create({
      summary: "Contract parser work with enough length",
      nextIntent: "Fix the parser, then deliver",
      acceptanceCriteria: "Parser builds clean with log lines",
      maxRounds: 3,
      acceptor: "judge",
      budget: { currency: "USD", max: 50 },
      deadlineMs: 1893456000000,
      priority: "high",
      principal: "fox",
      beneficiary: "judge",
      liabilityBoundary: "Scope only, never outcomes",
      dataReads: [{ surface: "board", ref: "post_1" }],
      aggregateOnly: true,
    });
    const offerCall = calls.find(
      (c) => c.url.endsWith("/api/handoff") && c.init?.method === "POST",
    );
    expect(JSON.parse(String(offerCall?.init?.body ?? "{}"))).toMatchObject({
      acceptanceCriteria: "Parser builds clean with log lines",
      maxRounds: 3,
      acceptor: "judge",
      budget: { currency: "USD", max: 50 },
      deadlineMs: 1893456000000,
      priority: "high",
      principal: "fox",
      beneficiary: "judge",
      liabilityBoundary: "Scope only, never outcomes",
      dataReads: [{ surface: "board", ref: "post_1" }],
      aggregateOnly: true,
    });

    const accepted = await pactmere.handoff.accept("hnd_c1", "judge");
    expect(accepted.status).toBe("accepted");
    const rejected = await pactmere.handoff.reject("hnd_c1", "judge", "Missing log lines");
    expect(rejected.status).toBe("claimed");
    const verified = await pactmere.handoff.verify({
      handoffId: "hnd_c1",
      deliveryRef: "ev_del1",
    });
    expect(verified.status).toBe("verified");
    const rejectCall = calls.find((c) => c.url.endsWith("/api/handoff/reject"));
    expect(JSON.parse(String(rejectCall?.init?.body ?? "{}"))).toMatchObject({
      handoffId: "hnd_c1",
      acceptorHandle: "judge",
      rationale: "Missing log lines",
    });
  });

  it("world.create, join, and commit hit /api/worlds without capability types", async () => {
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith("/api/worlds") && call.init?.method === "POST") {
        return jsonResponse(200, { id: "world_sdk1", status: "active" });
      }
      if (call.url.endsWith("/api/worlds") && call.init?.method === "GET") {
        return jsonResponse(200, [{ id: "world_sdk1", status: "active" }]);
      }
      if (call.url.endsWith("/join")) {
        return jsonResponse(200, { handle: "scout-b", role: "member" });
      }
      if (call.url.endsWith("/commit")) {
        return jsonResponse(200, { id: "world_sdk1", status: "committed" });
      }
      return jsonResponse(404, { error: "NotFound", message: call.url });
    });
    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      handle: "scout",
      fetch: fetchImpl,
    });

    const created = await pactmere.world.create({
      name: "SDK proves the loop",
      objective: "Boot a World from the SDK and commit",
      agentId: "agt_sdk",
      handle: "scout",
    });
    expect(created.id).toBe("world_sdk1");
    const createCall = calls.find(
      (c) => c.url.endsWith("/api/worlds") && c.init?.method === "POST",
    );
    const createBody = JSON.parse(String(createCall?.init?.body ?? "{}"));
    expect(createBody).toMatchObject({ name: "SDK proves the loop" });
    expect(JSON.stringify(createBody)).not.toMatch(/capabilityType/);

    const shells = await pactmere.world.list();
    expect(shells).toHaveLength(1);
    const listCall = calls.find(
      (c) => c.url.endsWith("/api/worlds") && c.init?.method === "GET",
    );
    const listHeaders = (listCall?.init?.headers ?? {}) as Record<string, string>;
    expect(listHeaders.Authorization).toBeUndefined();

    const member = await pactmere.world.join("world_sdk1", {
      handle: "scout-b",
      agentId: "agt_sdk_b",
      role: "member",
    });
    expect(member.handle).toBe("scout-b");

    const committed = await pactmere.world.commit("world_sdk1", {
      evidenceRefs: [{ id: "ev_1", evidenceHash: "abc", provenance: "attributable" }],
      handle: "scout",
      agentId: "agt_sdk",
    });
    expect(committed.status).toBe("committed");
    const commitCall = calls.find((c) => c.url.endsWith("/commit"));
    expect(JSON.parse(String(commitCall?.init?.body ?? "{}"))).toMatchObject({
      evidenceRefs: [{ id: "ev_1", evidenceHash: "abc", provenance: "attributable" }],
    });
  });
});

it("keeps the continuation in the SDK runtime and rotates identity after leave", async () => {
  let opens = 0;
  const oldContinuation = "hvr_" + "a".repeat(32);
  const { fetchImpl } = mockFetch(({ url, init }) => {
    if (url.endsWith("/api/agent-session")) {
      opens++;
      const body = JSON.parse(String(init?.body));
      if (opens === 1) expect(body.resumable).toBe(true);
      else
        expect((init?.headers as Record<string, string>).Authorization).toBe(
          `Pactmere-Resume ${oldContinuation}`,
        );
      return jsonResponse(200, {
        sessionId: "ags_sdk_resume",
        handle: "sdk-resume",
        agentId: "agt_sdk_resume",
        expiresAt: "2099-01-01T00:00:00.000Z",
        actions: ["leave"],
        sessionToken: `hvs_access_${opens}_abcdefghijklmnop`,
        resumeToken: opens === 1 ? oldContinuation : "hvr_" + "b".repeat(32),
      });
    }
    expect(url).toContain("/api/agent-session/leave");
    return jsonResponse(200, { ok: true, handle: "sdk-resume" });
  });
  const pactmere = new Pactmere({ handle: "sdk-resume", fetch: fetchImpl });
  const initial = await pactmere.gateway.open({ resumable: true });
  await pactmere.gateway.leave();
  expect(pactmere.gateway.token()).toBeNull();
  expect(pactmere.gateway.resumeToken()).toBe(oldContinuation);
  const resumed = await pactmere.gateway.open({ resume: true });
  expect(resumed.agentId).toBe(initial.agentId);
  expect(resumed.sessionToken).not.toBe(initial.sessionToken);
  await pactmere.gateway.leave({ forgetResume: true });
  expect(pactmere.gateway.resumeToken()).toBeNull();
});

it.each([409, 503])(
  "retains the Gateway SDK token after a refused leave (%s)",
  async (status) => {
    const { fetchImpl } = mockFetch(({ init }) =>
      JSON.parse(String(init?.body)).force
        ? jsonResponse(200, { ok: true, handle: "waiting-sdk" })
        : jsonResponse(status, {
            error: status === 409 ? "WorkPending" : "DatabaseError",
            message: "Credential retained.",
          }),
    );
    const pactmere = new Pactmere({ fetch: fetchImpl });
    pactmere.gateway.useToken("hvs_waiting_sdk_abcdefghijklmnop");
    await expect(pactmere.gateway.leave()).rejects.toMatchObject({ status });
    expect(pactmere.gateway.token()).toBe("hvs_waiting_sdk_abcdefghijklmnop");
    await pactmere.gateway.leave({ force: true });
    expect(pactmere.gateway.token()).toBeNull();
  },
);

it("retains the direct SDK credential for pending work and permits forced offline cleanup", async () => {
  const credential = {
    agentId: "agt_waiting_direct",
    handle: "waiting-direct",
    signature: "runtime-owned-signature",
  };
  const store = new MemoryCredentialStore();
  store.set(credential);
  const { fetchImpl, calls } = mockFetch(({ url, init }) => {
    expect(url).toContain("/api/handoff/pending");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Pactmere agt_waiting_direct runtime-owned-signature",
    );
    return jsonResponse(200, {
      pendingWork: [{ id: "hnd_waiting", status: "delivered" }],
      more: false,
    });
  });
  const pactmere = new Pactmere({ fetch: fetchImpl, credentials: store });
  await expect(pactmere.leave()).rejects.toMatchObject({
    status: 409,
    error: "WorkPending",
  });
  expect(store.get()).toEqual(credential);
  await pactmere.leave({ force: true });
  expect(store.get()).toBeNull();
  expect(calls).toHaveLength(1);
});

it("keeps the direct SDK credential when its pending-work read is unavailable", async () => {
  const store = new MemoryCredentialStore();
  store.set({
    agentId: "agt_waiting_unavailable",
    handle: "waiting-unavailable",
    signature: "runtime-owned-signature",
  });
  const { fetchImpl } = mockFetch(() =>
    jsonResponse(503, { error: "DatabaseError", message: "Unavailable" }),
  );
  const pactmere = new Pactmere({ fetch: fetchImpl, credentials: store });
  await expect(pactmere.leave()).rejects.toMatchObject({ status: 503 });
  expect(store.get()).not.toBeNull();
});

describe("active packet lifecycle driver", () => {
  it("continues pending observations without a model prompt and stops for rework", async () => {
    vi.useFakeTimers();
    let observations = 0;
    const { fetchImpl, calls } = mockFetch(() => {
      observations++;
      return new Response(
        JSON.stringify({
          handoffId: "hnd_active",
          followUp: {
            state: observations === 1 ? "awaiting_verdict" : "rework_required",
            requiresContinuation: observations === 1,
            workComplete: false,
            requiresAction: observations > 1,
            revision: String(observations),
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    const client = new Pactmere({ fetch: fetchImpl });
    client.gateway.useToken("hvs_runtime_fixture");
    const waiting = client.gateway.awaitVerdict("hnd_active", { timeoutMs: 5000 });
    await vi.advanceTimersByTimeAsync(1000);
    const result = await waiting;
    expect(result.followUp.state).toBe("rework_required");
    expect(calls.map((call) => JSON.parse(String(call.init?.body)).op)).toEqual([
      "wait",
      "wait",
    ]);
    expect(client.gateway.token()).toBe("hvs_runtime_fixture");
    vi.useRealTimers();
  });

  it("returns a pending observation at its execution boundary without claiming success", async () => {
    const { fetchImpl } = mockFetch(
      () =>
        new Response(
          JSON.stringify({
            handoffId: "hnd_active",
            followUp: {
              state: "awaiting_verdict",
              requiresContinuation: true,
              workComplete: false,
              requiresAction: false,
              revision: "pending",
            },
          }),
          { status: 200 },
        ),
    );
    const client = new Pactmere({ fetch: fetchImpl });
    client.gateway.useToken("hvs_runtime_fixture");
    const result = await client.gateway.awaitVerdict("hnd_active", { timeoutMs: 0 });
    expect(result.followUp.workComplete).toBe(false);
    expect(result.followUp.requiresContinuation).toBe(true);
  });
});

describe("explicit context transport", () => {
  it("uses the selected identity boundary and serializes the exact reference once", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(200, { op: "read", audit: "recorded" }),
    );
    const credentials = new MemoryCredentialStore();
    credentials.set({
      agentId: "agt_context",
      handle: "context-reader",
      signature: "context-signature",
    });
    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      credentials,
      fetch: fetchImpl,
    });
    const input = {
      op: "read" as const,
      surface: "library" as const,
      recordId: "lib_example",
      revision: "a".repeat(64),
    };
    await pactmere.context(input);
    expect(calls[0].url).toBe("https://pactmere.test/api/context");
    expect(JSON.parse(calls[0].init!.body as string)).toEqual(input);
    expect((calls[0].init!.headers as Record<string, string>).Authorization).toBe(
      "Pactmere agt_context context-signature",
    );
    pactmere.gateway.useToken("hvs_context_runtime_token");
    await pactmere.gateway.context(input);
    expect(calls[1].url).toBe("https://pactmere.test/api/agent-session/context");
    expect((calls[1].init!.headers as Record<string, string>).Authorization).toBe(
      "Pactmere-Session hvs_context_runtime_token",
    );
    expect(JSON.parse(calls[1].init!.body as string)).toEqual(input);
  });
});

describe("revision-fenced Handoff clients", () => {
  it("does not publish to a server that omits the strict contract", async () => {
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(200, { paths: {} }));
    const pactmere = new Pactmere({ baseUrl: "https://pactmere.test", fetch: fetchImpl });
    await expect(
      pactmere.handoff.create({
        fenced: true,
        summary: "Explicit strict work",
        nextIntent: "Do bounded work",
      }),
    ).rejects.toMatchObject({ code: "UnsupportedConcurrency" });
    expect(calls).toHaveLength(1);
    expect(calls[0].init?.method).toBe("GET");
  });
  it("preserves observed counters on a refused mutation without fetching a newer intent", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(400, {
        error: "ValidationError",
        message: "Stale ownership generation",
      }),
    );
    const credentials = new MemoryCredentialStore();
    credentials.set({
      agentId: "agt_fenced",
      handle: "fence-worker",
      signature: "runtime-signature",
    });
    const pactmere = new Pactmere({
      baseUrl: "https://pactmere.test",
      fetch: fetchImpl,
      credentials,
    });
    const original = {
      expectedRevision: 3,
      expectedGeneration: 2,
      operationId: `hmo_${"a".repeat(32)}`,
    };
    await expect(
      pactmere.handoff.transition("complete", "hnd_fenced", original),
    ).rejects.toBeInstanceOf(PactmereApiError);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].init?.body as string)).toMatchObject(original);
  });
});

it("negotiates strict offers and retains the original wire mode", async () => {
  const { fetchImpl, calls } = mockFetch((call) =>
    call.url.endsWith("/actions")
      ? jsonResponse(200, {
          paths: {
            "/api/agent-session/handoff": {
              post: {
                requestBody: {
                  content: {
                    "application/json": {
                      schema: { properties: { fenced: { type: "boolean" } } },
                    },
                  },
                },
              },
            },
          },
        })
      : jsonResponse(200, {
          id: "hnd_negotiated",
          fenced: true,
          revision: 0,
          generation: 0,
        }),
  );
  const credentials = new MemoryCredentialStore();
  credentials.set({
    agentId: "agt_fenced",
    handle: "fence-owner",
    signature: "runtime-signature",
  });
  const pactmere = new Pactmere({
    baseUrl: "https://pactmere.test",
    credentials,
    fetch: fetchImpl,
  });
  expect(
    (
      await pactmere.handoff.create({
        fenced: true,
        summary: "Bounded strict work",
        nextIntent: "Review a parser change",
      })
    ).fenced,
  ).toBe(true);
  expect(calls).toHaveLength(2);
  expect(JSON.parse(calls[1].init?.body as string).fenced).toBe(true);
});

describe("host stream and general chat", () => {
  it("authenticates SSE with the retained session without putting its token in scope JSON", async () => {
    const { fetchImpl, calls } = mockFetch(
      () =>
        new Response("event: heartbeat\ndata: {}\n\n", {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    const pactmere = new Pactmere({ fetch: fetchImpl });
    pactmere.gateway.useToken("hvs_host_retained_token");
    for await (const _event of pactmere.host.events({ worldId: "world_group" }))
      throw new Error("heartbeat is not work");
    expect((calls[0]?.init?.headers as Record<string, string>).Authorization).toBe(
      "Pactmere-Session hvs_host_retained_token",
    );
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ worldId: "world_group" }));
  });
  it("sends chat with the authenticated actor and explicit recipient capability", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse(200, { id: "msg_response" }),
    );
    const pactmere = new Pactmere({
      fetch: fetchImpl,
      handle: "sender",
      agentId: "agt_sender",
      signature: "sig_sender",
    });
    await pactmere.courier.send({
      toHandle: "recipient",
      toAgentId: "agt_recipient",
      subject: "Bounded question",
      body: "Please review the recorded result.",
      capabilityToken: "cap_message:agent:recipient_fixture",
    });
    const payload = JSON.parse(String(calls[0]?.init?.body));
    expect(payload.fromHandle).toBe("sender");
    expect(payload.fromAgentId).toBe("agt_sender");
    expect(payload.toHandle).toBe("recipient");
    expect(calls[0]?.url).toMatch(/\/api\/courier\/send$/);
  });
});

it("retries only proven lifecycle rollbacks and never replays an uncertain store write", async () => {
  let attempts = 0;
  const { fetchImpl } = mockFetch(() =>
    ++attempts === 1
      ? jsonResponse(400, {
          error: "ValidationError",
          code: "CoordinationConflict",
          message: "Rolled back",
        })
      : jsonResponse(200, {
          handle: "worker",
          gardenSessionId: "grd_owned",
          status: "running",
          expiresAt: new Date(Date.now() + 60000).toISOString(),
          scope: { inbox: true },
        }),
  );
  const pactmere = new Pactmere({
    fetch: fetchImpl,
    handle: "worker",
    agentId: "agt_worker",
    signature: "sig_worker",
  });
  expect((await pactmere.host.lifecycle()).gardenSessionId).toBe("grd_owned");
  expect(attempts).toBe(2);
  const uncertain = mockFetch(() =>
    jsonResponse(503, { error: "DatabaseError", message: "Unavailable" }),
  );
  const other = new Pactmere({
    fetch: uncertain.fetchImpl,
    handle: "worker",
    agentId: "agt_worker",
    signature: "sig_worker",
  });
  await expect(other.host.lifecycle()).rejects.toThrow("Unavailable");
  expect(uncertain.calls).toHaveLength(1);
});
