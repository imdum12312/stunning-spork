import wisp from "wisp-server-node";
import { createBareServer } from "@tomphttp/bare-server-node";
import { uvPath } from "@titaniumnetwork-dev/ultraviolet";
import { epoxyPath } from "@mercuryworkshop/epoxy-transport";
import { bareModulePath } from "@mercuryworkshop/bare-as-module3";
import { baremuxPath } from "@mercuryworkshop/bare-mux/node";
import express from "express";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const bare = createBareServer("/api/v1/bare/");
const __dirname = join(fileURLToPath(import.meta.url), "..");
const app = express();
const port = parseInt(process.env.PORT || "") || 8080;

app.use(express.static("./public"));
app.use("/api/v1/uv/", express.static(uvPath));
app.use("/api/v1/epoxy/", express.static(epoxyPath));
app.use("/api/v1/baremux/", express.static(baremuxPath));
app.use("/api/v1/baremod/", express.static(bareModulePath));
app.use("/api/v1/scram/", express.static("./public/scram"));

app.use((req, res) => {
    res.status(404).sendFile(join(__dirname, "public", "404.html"));
});

const server = createServer();

server.on("request", (req, res) => {
    if (bare.shouldRoute(req)) {
        bare.routeRequest(req, res);
    } else {
        app(req, res);
    }
});

server.on("upgrade", (req, socket, head) => {
    if (req.url.endsWith("/api/v1/wisp/")) {
        wisp.routeRequest(req, socket, head);
    } else if (bare.shouldRoute(req)) {
        bare.routeUpgrade(req, socket, head);
    } else {
        socket.end();
    }
});

server.on("listening", () => {
    const addr = server.address();
    console.log(`Kronos Unified running → http://localhost:${addr.port}`);
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function shutdown() {
    console.log("Shutting down...");
    server.close();
    bare.close();
    process.exit(0);
}

server.listen({ port });
