import http from "node:http";
/**
 * Minimal in-process mock of the CriptoVersus API (node:http, no deps).
 */
export class MockApiServer {
    server;
    routes = new Map();
    requests = [];
    route(path, route) {
        this.routes.set(path, route);
    }
    get requestCount() {
        return this.requests.length;
    }
    countRequests(path) {
        return this.requests.filter((record) => record.path === path).length;
    }
    async start() {
        this.server = http.createServer((req, res) => {
            const url = new URL(req.url ?? "/", "http://localhost");
            this.requests.push({ method: req.method ?? "", path: url.pathname });
            const entry = this.routes.get(url.pathname);
            const route = typeof entry === "function" ? entry(req) : entry;
            const respond = () => {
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
                }
                else {
                    res.end(JSON.stringify(route.json ?? {}));
                }
            };
            if (route?.delayMs) {
                setTimeout(respond, route.delayMs);
            }
            else {
                respond();
            }
        });
        await new Promise((resolve) => this.server?.listen(0, "127.0.0.1", resolve));
        const address = this.server?.address();
        return `http://127.0.0.1:${address.port}`;
    }
    async stop() {
        await new Promise((resolve) => {
            this.server?.close(() => resolve());
        });
    }
}
