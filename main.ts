/**
 * Entry point.
 *
 *   node --import tsx main.ts            -> Streamable HTTP on http://localhost:3001/mcp
 *   node --import tsx main.ts --stdio    -> stdio transport (for Claude Desktop etc.)
 *
 * (Use the npm scripts `start` and `start:stdio`, which wrap these with tsx.)
 *
 * HTTP runs in STATELESS mode: a brand-new server + transport is created per
 * request. This is the simplest model to scale and aligns with the MCP transport
 * direction. Shared state (the approval store) lives at module scope in store.ts.
 */
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import cors from "cors";
import type { Request, Response } from "express";

import { createServer } from "./server.js";

/** Start the server over Streamable HTTP (stateless). */
async function startHttp(factory: () => McpServer): Promise<void> {
  const port = Number.parseInt(process.env.PORT ?? "3001", 10);

  const app = createMcpExpressApp({ host: "0.0.0.0" });
  app.use(cors());

  app.all("/mcp", async (req: Request, res: Response) => {
    // Fresh server + transport per request (stateless; avoids request-id collisions).
    const server = factory();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("MCP request error:", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  const httpServer = app.listen(port, (err?: Error) => {
    if (err) {
      console.error("Failed to start server:", err);
      process.exit(1);
    }
    // Log to stderr so stdout stays clean for any tooling that scrapes it.
    console.error(`Approval Gate MCP server listening on http://localhost:${port}/mcp`);
  });

  const shutdown = () => httpServer.close(() => process.exit(0));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

/** Start the server over stdio (one server instance for the process lifetime). */
async function startStdio(factory: () => McpServer): Promise<void> {
  await factory().connect(new StdioServerTransport());
}

async function main(): Promise<void> {
  if (process.argv.includes("--stdio")) {
    await startStdio(createServer);
  } else {
    await startHttp(createServer);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
