import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// Adresses de ce poste sur le réseau local : sans elles, Next refuse le WebSocket de développement
// aux téléphones et la page reste inerte (boutons sans effet).
const lanAddresses = Object.values(networkInterfaces())
  .flatMap((addresses) => addresses ?? [])
  .filter((address) => address.family === "IPv4" && !address.internal)
  .map((address) => address.address);

const production = process.env.NODE_ENV === "production";

/** WebSocket du domaine public : tous les navigateurs ne l'incluent pas dans 'self'. */
function publicWebSocket(): string {
  try {
    return ` wss://${new URL(process.env.APP_URL ?? "").host}`;
  } catch {
    return "";
  }
}

/**
 * Aucune ressource externe : ni script, ni image, ni envoi de données vers un autre site, même après une injection.
 * 'unsafe-inline' reste nécessaire aux scripts d'amorçage de Next : un nonce imposerait un rendu entièrement
 * dynamique, incompatible avec cacheComponents (voir le guide content-security-policy de Next).
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${production ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  `connect-src 'self'${production ? publicWebSocket() : " ws: wss:"}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Micro et caméra : messages vocaux et appels, sur l'origine de l'application uniquement.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()" },
  ...(production
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  // Pas de pastille Next.js à l'écran en développement ; les erreurs restent signalées.
  devIndicators: false,
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Permet de lancer une seconde instance de développement sans conflit de verrou.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Modules natifs / Node uniquement : chargés tels quels, sans bundling.
  serverExternalPackages: ["@node-rs/argon2", "mariadb", "@prisma/adapter-mariadb", "web-push"],
  // Tests sur téléphone en réseau local pendant le développement ; DEV_ORIGINS pour un autre hôte (tunnel…).
  allowedDevOrigins: ["127.0.0.1", ...lanAddresses, ...(process.env.DEV_ORIGINS ?? "").split(",").filter(Boolean)],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
