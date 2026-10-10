"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider } from "next-auth/react";
import NextTopLoader from "nextjs-toploader";
import { useEffect, useState } from "react";
import { Toaster } from "sonner";

function AnalyticsBoot() {
  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
    if (!key) return;
    const timer = window.setTimeout(() => {
      void import("posthog-js").then(({ default: posthog }) => {
        posthog.init(key, {
          api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
          capture_pageview: true,
        });
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient());
  return (
    <SessionProvider>
      <QueryClientProvider client={client}>
        <NextTopLoader color="#c4a35a" showSpinner={false} />
        {children}
        <Toaster theme="dark" />
        <AnalyticsBoot />
      </QueryClientProvider>
    </SessionProvider>
  );
}
