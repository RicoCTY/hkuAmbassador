import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  transpilePackages: ["pixi-live2d-display"],
  serverExternalPackages: ["sharp"],
  outputFileTracingIncludes: {
    "/api/**": ["./content/knowledge/**/*"],
  },
};

export default withNextIntl(nextConfig);
