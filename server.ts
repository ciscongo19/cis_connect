/**
 * Point d'entrée : serveur HTTP unique qui sert Next.js (pages + API) et Socket.IO.
 *   npm run dev    → développement (Turbopack, HMR)
 *   npm run start  → production, après `npm run build`
 */
import "dotenv/config";
import { createServer, type IncomingMessage } from "node:http";

const production = process.argv.includes("--production");
if (production) (process.env as Record<string, string>).NODE_ENV = "production";

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";
/** Derrière le proxy de deploy/nginx.conf uniquement : sans proxy, ces en-têtes viendraient du client. */
const trustProxy = process.env.TRUST_PROXY === "1";
const MAX_REQUEST_BYTES = 64 * 1024 * 1024;

/**
 * Adresse IP fiable pour les limites anti-abus et le journal d'audit : un client ne peut pas en changer
 * en envoyant X-Forwarded-For. Nginx écrase X-Real-IP avec la vraie adresse, X-Forwarded-For reste falsifiable.
 */
function normalizeClientAddress(req: IncomingMessage) {
  const fromProxy = trustProxy ? req.headers["x-real-ip"] : undefined;
  const ip = (typeof fromProxy === "string" && fromProxy) || (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  req.headers["x-forwarded-for"] = ip;
  req.headers["x-real-ip"] = ip;
  if (!trustProxy) delete req.headers["x-forwarded-host"];
}

/** En production, on refuse de démarrer avec des secrets absents ou laissés à leur valeur d'exemple. */
function assertProductionConfig() {
  const secret = process.env.AUDIT_SECRET ?? "";
  if (secret.length < 32 || secret.startsWith("<")) {
    throw new Error("AUDIT_SECRET doit être une chaîne aléatoire d'au moins 32 caractères (ex. : openssl rand -hex 32).");
  }
  if (!process.env.APP_URL?.startsWith("https://")) throw new Error("APP_URL doit commencer par https:// en production.");
}

async function main() {
  if (production) assertProductionConfig();
  // Imports dynamiques : NODE_ENV doit être fixé avant le chargement de Next.js.
  const { default: next } = await import("next");
  const { attachSocketServer } = await import("./src/realtime/socket-server");

  const httpServer = createServer();
  const app = next({ dev: !production, hostname, port, httpServer });
  const handle = app.getRequestHandler();
  await app.prepare();

  attachSocketServer(httpServer);
  // En premier, avant Socket.IO : les poignées de main temps réel utilisent aussi cette adresse.
  httpServer.prependListener("request", normalizeClientAddress);
  httpServer.prependListener("upgrade", normalizeClientAddress);
  httpServer.on("request", (req, res) => {
    if (req.url?.startsWith("/socket.io/")) return; // pris en charge par Socket.IO
    if (Number(req.headers["content-length"] ?? 0) > MAX_REQUEST_BYTES) {
      res.writeHead(413, { Connection: "close" }).end();
      return;
    }
    void handle(req, res);
  });

  // Politique de conservation : appliquée au démarrage puis toutes les 24 h.
  const { container } = await import("./src/container");
  const retention = () => container().messaging.applyRetention().catch((error) => console.error("[conservation]", error));
  void retention();
  setInterval(retention, 24 * 3_600_000).unref();

  // Statuts expirés (24 h) et rappels de réunion : vérifiés chaque minute.
  setInterval(() => {
    void container().statuses.purgeExpired().catch((error) => console.error("[statuts]", error));
    void container().meetings.sendReminders().catch((error) => console.error("[réunions]", error));
  }, 60_000).unref();

  httpServer.listen(port, hostname, () => {
    console.log(`▶ CIS Connect prêt sur http://localhost:${port} (${production ? "production" : "développement"})`);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
