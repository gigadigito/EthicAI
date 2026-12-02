import http from "node:http";
import { AddressInfo } from "node:net";

export type MockRouteHandler = (req: http.IncomingMessage) => MockRoute;

export type MockRoute = {
  status?: number;
  json?: unknown;
  text?: string;
  contentType?: string;
  delayMs?: number;
};

export type MockRequestRecord = {
  method: string;
  path: string;
};

/**
 * Minimal in-process mock of the CriptoVersus API (node:http, no deps).
 */
export class MockApiServer {
  private server: http.Server | undefined;
  private routes = new Map<string, MockRoute | MockRouteHandler>();
  readonly requests: MockRequestRecord[] = [];

  route(path: string, route: MockRoute | MockRouteHandler): void {
    this.routes.set(path, route);
  }

  get requestCount(): number {
    return this.requests.length;
  }

  countRequests(path: string): number {
    return this.requests.filter((record) => record.path === path).length;
  }

  async start(): Promise<string> {
    this.server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      this.requests.push({ method: req.method ?? "", path: url.pathname });

      const entry = this.routes.get(url.pathname);
      const route = typeof entry === "function" ? entry(req) : entry;

      const respond = (): void => {
        if (!route) {
          res.statusCode = 404;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ error: "Route not found." }));
          return;
        }

        res.statusCode = route.status ?? 200;
        res.setHeader("content-type", route.contentType ?? "application/json");
        if (route.text !== undefined) {
          res.end(route.text);
        } else {
          res.end(JSON.stringify(route.json ?? {}));
        }
      };

      if (route?.delayMs) {
        setTimeout(respond, route.delayMs);
      } else {
        respond();
      }
    });

    await new Promise<void>((resolve) => this.server?.listen(0, "127.0.0.1", resolve));
    const address = this.server?.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.server?.close(() => resolve());
    });
  }
}
