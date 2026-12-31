import http from "http";
import express from "express";

// The real VaultOperations is never instantiated — see mcpHandler.test.ts for why it is
// kept out of the ts-jest compile.
jest.mock("./vaultOperations", () => ({ VaultOperations: jest.fn() }));

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";

import { McpHandler } from "./mcpHandler";
import { DEFAULT_SETTINGS } from "./constants";

// End-to-end interoperability with a sessionful (pre-2026) MCP client, driven by the v1
// SDK — the same client the integration suite uses. The v1 SDK is a test-only
// devDependency: no non-test module may import it. The whole sessionful lifecycle such a
// client observes is exercised here: handshake, session id, tool calls, and
// the `tools/list_changed` notification an extension registering a tool has to produce.

jest.setTimeout(20000);

async function waitFor(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (condition()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

describe("sessionful MCP client interoperability", () => {
  let mcp: McpHandler;
  let server: http.Server;
  let client: Client;
  let transport: StreamableHTTPClientTransport;
  // The client opens its standalone notification stream lazily, with a GET. A
  // notification emitted before that stream exists has nowhere to go, so the test waits
  // for the GET to land rather than sleeping and hoping.
  let notificationStreamOpen = false;

  beforeEach(async () => {
    const ops = {
      app: { vault: { getAbstractFileByPath: jest.fn() }, workspace: { getActiveFile: jest.fn() } },
      getAllTags: jest.fn().mockReturnValue([{ name: "todo", count: 1 }]),
    };
    // @ts-ignore: partial VaultOperations stand-in
    mcp = new McpHandler(ops, DEFAULT_SETTINGS);

    const app = express();
    app.use(express.json());
    app.all("/mcp/", (req, res, next) => {
      if (req.method === "GET") notificationStreamOpen = true;
      mcp.handleRequest(req, res).catch(next);
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    const { port } = server.address() as { port: number };
    client = new Client({ name: "v1-sessionful-client", version: "1.0.0" });
    transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp/`));
  });

  afterEach(async () => {
    await client.close().catch(() => undefined);
    mcp.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    notificationStreamOpen = false;
  });

  test("connects, is given a session, and calls tools", async () => {
    await client.connect(transport);

    expect(transport.sessionId).toEqual(expect.any(String));
    expect(client.getServerCapabilities()?.tools?.listChanged).toBe(true);
    expect((await client.listTools()).tools).toHaveLength(19);

    const result = await client.callTool({ name: "tag_list", arguments: {} });
    expect(JSON.parse((result.content as { text: string }[])[0].text)).toEqual({
      tags: [{ name: "todo", count: 1 }],
    });
  });

  test("is notified when an extension registers a tool, and can call it", async () => {
    let listChanged = false;
    client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
      listChanged = true;
    });
    await client.connect(transport);
    await waitFor(() => notificationStreamOpen, "the client's notification stream");

    mcp.registerTool("extension_tool", "From an extension", {}, async () => "hi");

    await waitFor(() => listChanged, "notifications/tools/list_changed");
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("extension_tool");
    expect(await client.callTool({ name: "extension_tool", arguments: {} })).toMatchObject({
      content: [{ type: "text", text: "hi" }],
    });
  });

  test("is notified when an extension removes a tool", async () => {
    const cleanup = mcp.registerTool("extension_tool", "From an extension", {}, async () => "hi");
    let listChanged = false;
    client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
      listChanged = true;
    });
    await client.connect(transport);
    await waitFor(() => notificationStreamOpen, "the client's notification stream");

    cleanup();

    await waitFor(() => listChanged, "notifications/tools/list_changed");
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("extension_tool");
  });

  test("terminating the session frees it server-side", async () => {
    await client.connect(transport);
    const sessionId = transport.sessionId;
    await transport.terminateSession();

    const sessions = (mcp as unknown as { sessions: Map<string, unknown> }).sessions;
    expect(sessionId).toEqual(expect.any(String));
    expect(sessions.size).toBe(0);
  });

  test("replays missed standalone GET notifications on Last-Event-ID without leaking across sessions", async () => {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected numeric server port");
    }
    const { port } = address;

    const postMcp = (
      body: Record<string, unknown>,
      sessionId?: string,
    ): Promise<{ status: number; sessionId?: string }> =>
      new Promise((resolve, reject) => {
        const payload = JSON.stringify(body);
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port,
            path: "/mcp/",
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Content-Length": String(Buffer.byteLength(payload)),
              Accept: "application/json, text/event-stream",
              ...(sessionId ? { "mcp-session-id": sessionId } : {}),
            },
          },
          (res) => {
            res.resume();
            res.on("end", () => {
              const sidHeader = res.headers["mcp-session-id"];
              resolve({
                status: res.statusCode ?? 0,
                sessionId: typeof sidHeader === "string" ? sidHeader : undefined,
              });
            });
          },
        );
        req.on("error", reject);
        req.write(payload);
        req.end();
      });

    const initSession = async (): Promise<string> => {
      const initRes = await postMcp({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "raw-sessionful", version: "1.0.0" },
        },
      });
      expect(initRes.status).toBe(200);
      if (!initRes.sessionId) {
        throw new Error("Missing mcp-session-id header");
      }
      const notifRes = await postMcp(
        { jsonrpc: "2.0", method: "notifications/initialized" },
        initRes.sessionId,
      );
      expect(notifRes.status).toBe(202);
      return initRes.sessionId;
    };

    const readFirstNotification = (
      sessionId: string,
      lastEventId?: string,
      timeoutMs = 2000,
    ): Promise<string | null> =>
      new Promise((resolve, reject) => {
        let settled = false;
        let raw = "";
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port,
            path: "/mcp/",
            method: "GET",
            headers: {
              Accept: "text/event-stream",
              "mcp-session-id": sessionId,
              ...(lastEventId ? { "last-event-id": lastEventId } : {}),
            },
          },
          (res) => {
            if (res.statusCode !== 200) {
              settled = true;
              clearTimeout(timer);
              res.resume();
              resolve(null);
              return;
            }
            res.setEncoding("utf8");
            res.on("data", (chunk: string) => {
              raw += chunk;
              if (!settled && raw.includes("notifications/tools/list_changed")) {
                settled = true;
                clearTimeout(timer);
                req.destroy();
                resolve(raw);
              }
            });
            res.on("error", () => undefined);
          },
        );
        req.on("error", (err: NodeJS.ErrnoException) => {
          if (!settled && err.code !== "ECONNRESET") {
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        });
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            req.destroy();
            resolve(null);
          }
        }, timeoutMs);
        req.end();
      });

    const sidA = await initSession();
    const firstStreamPromise = readFirstNotification(sidA);
    await new Promise((r) => setTimeout(r, 50));
    mcp.registerTool("resume_tool_1", "First extension tool", {}, async () => "one");

    const raw1 = await firstStreamPromise;
    expect(raw1).not.toBeNull();
    const firstEventId = (raw1 ?? "")
      .split(/\r?\n/)
      .find((l) => l.startsWith("id:"))
      ?.slice(3)
      .trim();
    expect(firstEventId).toBeTruthy();

    // Wait for GET disconnect cleanup, then trigger a notification while sidA has no open GET stream
    await new Promise((r) => setTimeout(r, 80));
    mcp.registerTool("resume_tool_2", "Second extension tool", {}, async () => "two");

    // Reconnect sidA with Last-Event-ID: missed notification replays immediately
    const replayed = await readFirstNotification(sidA, firstEventId);
    expect(replayed).toContain("notifications/tools/list_changed");

    // Open a brand-new session sidB after resume_tool_2 and verify sidA's Last-Event-ID replays nothing into sidB
    const sidB = await initSession();
    const leaked = await readFirstNotification(sidB, firstEventId, 200);
    expect(leaked).toBeNull();
  });
});
