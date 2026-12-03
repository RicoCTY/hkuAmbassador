import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  transpilePackages: ["pixi-live2d-display"],
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp"],
};

export default withNextIntl(nextConfig);
