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
import { WebSocketServer } from "ws";

const bare = createBareServer("/bare/");
const __dirname = join(fileURLToPath(import.meta.url), "..");
const app = express();
const port = parseInt(process.env.PORT || "") || 8080;

app.use(express.static("./public"));
app.use("/uv/", express.static(uvPath));
app.use("/epoxy/", express.static(epoxyPath));
app.use("/baremux/", express.static(baremuxPath));
app.use("/baremod/", express.static(bareModulePath));

app.use((req, res) => {
    res.status(404).sendFile(join(__dirname, "public", "404.html"));
});

const server = createServer();

// ── Chat WebSocket ─────────────────────────────────────────────
const wss = new WebSocketServer({ noServer: true });
const rooms   = new Map(); // roomId -> Set<ws>
const history = new Map(); // key -> msg[]
const clients = new Map(); // ws -> { username, userId, room }

const SLURS = [
    "nigger","nigga","faggot","fag","chink","spic","kike","wetback","tranny","retard","cunt","dyke","gook","cracker","beaner","towelhead","raghead","jap","nip","wop","dago","paki","coon","darkie",
    "kys","kill yourself","hang yourself","rope yourself",
    "suci","cp","child porn","childporn","loli","lolicon","pedo","pedophile","molest",
    "rape","raping","raped"
];

function isBlocked(text) {
    const t = text.toLowerCase().replace(/[^a-z0-9\s]/g, "");
    return SLURS.some(s => t.includes(s));
}

function roomSet(id) {
    if (!rooms.has(id)) rooms.set(id, new Set());
    return rooms.get(id);
}

function getHistory(key) {
    if (!history.has(key)) history.set(key, []);
    return history.get(key);
}

function pushHistory(key, msg) {
    const h = getHistory(key);
    h.push(msg);
    if (h.length > 60) h.splice(0, h.length - 60);
}

function broadcast(roomId, data) {
    const str = JSON.stringify(data);
    for (const c of roomSet(roomId)) {
        if (c.readyState === 1) c.send(str);
    }
}

function sendTo(ws, data) {
    if (ws.readyState === 1) ws.send(JSON.stringify(data));
}

function userList(roomId) {
    return [...roomSet(roomId)].map(c => clients.get(c)).filter(Boolean).map(c => ({ username: c.username }));
}

function dmKey(a, b) { return [a, b].sort().join("__"); }

wss.on("connection", ws => {
    clients.set(ws, { username: null, userId: null, room: "general" });

    ws.on("message", raw => {
        let msg; try { msg = JSON.parse(raw); } catch { return; }
        const me = clients.get(ws);

        if (msg.type === "join") {
            const username = String(msg.username || "").trim().slice(0, 24).replace(/[<>"'&]/g, "");
            const userId   = String(msg.userId || Math.random().toString(36).slice(2));
            if (!username) return sendTo(ws, { type: "error", text: "Username required" });
            for (const [, info] of clients) {
                if (info.username === username && info.userId !== userId)
                    return sendTo(ws, { type: "error", text: "Username taken" });
            }
            me.username = username; me.userId = userId;
            const room = String(msg.room || "general").slice(0, 32);
            me.room = room;
            roomSet(room).add(ws);
            sendTo(ws, { type: "joined", username, userId, room, history: getHistory(room) });
            broadcast(room, { type: "system", text: `${username} joined`, ts: Date.now() });
            broadcast(room, { type: "users", users: userList(room) });

        } else if (msg.type === "msg") {
            if (!me.username) return;
            const text = String(msg.text || "").trim().slice(0, 500);
            if (!text) return;
            if (isBlocked(text)) return sendTo(ws, { type: "automod" });
            const out = { type: "msg", username: me.username, userId: me.userId, text, ts: Date.now(), room: me.room };
            pushHistory(me.room, out);
            broadcast(me.room, out); // includes sender — no double send

        } else if (msg.type === "dm") {
            if (!me.username) return;
            const to   = String(msg.to || "").trim();
            const text = String(msg.text || "").trim().slice(0, 500);
            if (!text || !to) return;
            if (isBlocked(text)) return sendTo(ws, { type: "automod" });
            const key = dmKey(me.username, to);
            const out = { type: "dm", from: me.username, to, text, ts: Date.now() };
            pushHistory("dm:" + key, out);
            sendTo(ws, out); // sender sees their own DM
            for (const [rws, info] of clients) {
                if (info.username === to) { sendTo(rws, out); break; }
            }

        } else if (msg.type === "dm_history") {
            if (!me.username) return;
            const key = dmKey(me.username, String(msg.with || ""));
            sendTo(ws, { type: "dm_history", with: msg.with, history: getHistory("dm:" + key) });

        } else if (msg.type === "switch_room") {
            if (!me.username) return;
            const newRoom = String(msg.room || "general").trim().slice(0, 32);
            roomSet(me.room).delete(ws);
            broadcast(me.room, { type: "system", text: `${me.username} left`, ts: Date.now() });
            broadcast(me.room, { type: "users", users: userList(me.room) });
            me.room = newRoom;
            roomSet(newRoom).add(ws);
            sendTo(ws, { type: "joined", username: me.username, userId: me.userId, room: newRoom, history: getHistory(newRoom) });
            broadcast(newRoom, { type: "system", text: `${me.username} joined`, ts: Date.now() });
            broadcast(newRoom, { type: "users", users: userList(newRoom) });
        }
    });

    ws.on("close", () => {
        const me = clients.get(ws);
        if (me?.username) {
            roomSet(me.room).delete(ws);
            broadcast(me.room, { type: "system", text: `${me.username} left`, ts: Date.now() });
            broadcast(me.room, { type: "users", users: userList(me.room) });
        }
        clients.delete(ws);
    });
});

// ── HTTP / upgrade routing ─────────────────────────────────────
server.on("request", (req, res) => {
    if (bare.shouldRoute(req)) {
        bare.routeRequest(req, res);
    } else {
        app(req, res);
    }
});

server.on("upgrade", (req, socket, head) => {
    if (req.url === "/chat-ws") {
        wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
    } else if (req.url.endsWith("/wisp/")) {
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
