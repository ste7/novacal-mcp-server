import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { buildMcpServer } from "../src/mcp";
import type { Env } from "../src/types";
import { testEnv } from "./helpers";

it("advertises the booking UUID as the ID for rescheduling and cancellation", async () => {
  const server = buildMcpServer(testEnv as Env, "test-key", {
    userId: "1",
    novacalUserId: 1,
    email: null,
    name: "Test",
    timezone: "UTC",
    apiKey: "test-key",
  });
  const client = new Client({ name: "test", version: "1" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  try {
    await client.connect(clientTransport);
    const { tools } = await client.listTools();
    for (const name of ["novacal_reschedule_event", "novacal_cancel_event"]) {
      const tool = tools.find((entry) => entry.name === name);
      expect(tool?.inputSchema.properties?.id).toMatchObject({
        type: "string",
        format: "uuid",
      });
      expect(tool?.inputSchema.required).toContain("id");
    }
  } finally {
    await client.close();
    await server.close();
  }
});
