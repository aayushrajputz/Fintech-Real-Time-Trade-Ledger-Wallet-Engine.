import { WebSocketServer, WebSocket } from "ws";
import { Server } from "http";
import jwt from "jsonwebtoken";
import { env } from "../config/env.config.js";

const userSockets = new Map<string, Set<WebSocket>>();

export function initWebSocketServer(server: Server) {
    const wss = new WebSocketServer({ server, path: "/ws" });

    wss.on("connection", (ws, req) => {
        const url = new URL(req.url || "", `http://${req.headers.host}`);
        const token = url.searchParams.get("token");

        if (!token) {
            ws.close(1008, "Missing auth token");
            return;
        }

        try {
            const payload = jwt.verify(token, env.JWT_SECRET) as { userId: string };
            if (!userSockets.has(payload.userId)) {
                userSockets.set(payload.userId, new Set());
            }
            userSockets.get(payload.userId)!.add(ws);

            ws.on("close", () => {
                userSockets.get(payload.userId)?.delete(ws);
            });
        } catch {
            ws.close(1008, "Invalid token");
        }
    });

    return wss;
}

export function notifyUser(userId: string, event: string, data: Record<string, unknown>) {
    const sockets = userSockets.get(userId);
    if (!sockets) return;

    const message = JSON.stringify({ event, data, timestamp: new Date().toISOString() });
    for (const ws of sockets) {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(message);
        }
    }
}