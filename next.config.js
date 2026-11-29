/** @type {import('next').NextConfig} */

const { securityHeaders } = require("./security-headers");

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders() }];
  },
};

module.exports = nextConfig;
