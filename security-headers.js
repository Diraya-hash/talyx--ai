// Security headers for every response (used by next.config.js; unit-tested).
// Google Fonts is the only third-party origin (stylesheet + font files);
// scripts and API calls stay same-origin.

/** @param {{ nodeEnv?: string, disableHsts?: string }} env */
function securityHeaders(env = { nodeEnv: process.env.NODE_ENV, disableHsts: process.env.TALYX_DISABLE_HSTS }) {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'" + (env.nodeEnv === "development" ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = [
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  ];
  // HSTS in production: browsers then refuse plain HTTP to this host for two
  // years. Browsers ignore the header on plain-HTTP responses, so a local
  // production build over http://localhost is unaffected. TALYX_DISABLE_HSTS=1
  // is an escape hatch for an HTTP-only staging host; never set it in production.
  if (env.nodeEnv === "production" && env.disableHsts !== "1") {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
  }
  return headers;
}

module.exports = { securityHeaders };
