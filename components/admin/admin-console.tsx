"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/field";

type DocumentRow = { sourceUrl: string; title: string; chunks: number; bundled: boolean };

export function AdminConsole({ signedIn, locale }: { signedIn: boolean; locale: string }) {
  const t = useTranslations("admin");
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [title, setTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [markdown, setMarkdown] = useState("");

  const documents = useQuery({
    queryKey: ["documents"],
    enabled: signedIn,
    queryFn: async () => {
      const response = await fetch("/api/ingest");
      if (!response.ok) throw new Error("Unauthorized");
      return (await response.json()) as { documents: DocumentRow[] };
    },
  });

  const ingest = useMutation({
    mutationFn: async (body: unknown) => {
      const response = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(json.error || "Ingest failed.");
      return json;
    },
    onSuccess: () => {
      toast.success(t("save"));
      void client.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!signedIn) {
    return (
      <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 px-5">
        <h1 className="font-[family-name:var(--font-display)] text-4xl">{t("title")}</h1>
        <p className="text-sm text-white/70">{t("gate")}</p>
        <form
          className="solid-panel grid gap-3 rounded-3xl p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              const response = await fetch("/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password }),
              });
              const json = (await response.json().catch(() => null)) as { error?: string } | null;
              if (!response.ok) {
                toast.error(json?.error || "Sign-in failed.");
                return;
              }
              window.location.assign(`/${locale}/admin`);
            })();
          }}
        >
          <Label>
            {t("email")}
            <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required data-testid="admin-email" />
          </Label>
          <Label>
            {t("password")}
            <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required data-testid="admin-password" />
          </Label>
          <Button type="submit" variant="primary">
            {t("signIn")}
          </Button>
        </form>
      </main>
    );
  }

  return (
    <main className="mx-auto grid max-w-4xl gap-6 px-5 py-8">
      <header className="flex items-center justify-between">
        <h1 className="font-[family-name:var(--font-display)] text-4xl">{t("title")}</h1>
        <Button
          type="button"
          onClick={() => {
            void fetch("/api/auth/logout", { method: "POST" }).then(() => {
              window.location.assign(`/${locale}/admin`);
            });
          }}
        >
          {t("signOut")}
        </Button>
      </header>
      <form
        className="solid-panel grid gap-3 rounded-3xl p-5"
        onSubmit={(event) => {
          event.preventDefault();
          ingest.mutate({ title, sourceUrl, markdown });
        }}
      >
        <h2 className="text-xl font-semibold">{t("ingest")}</h2>
        <Label>
          {t("sourceTitle")}
          <Input value={title} onChange={(event) => setTitle(event.target.value)} required />
        </Label>
        <Label>
          {t("sourceUrl")}
          <Input value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} required />
        </Label>
        <Label>
          {t("markdown")}
          <Textarea value={markdown} onChange={(event) => setMarkdown(event.target.value)} required />
        </Label>
        <div className="flex gap-2">
          <Button type="submit" variant="primary">
            {t("save")}
          </Button>
          <Button type="button" onClick={() => ingest.mutate({ bundled: true })}>
            {t("bundled")}
          </Button>
        </div>
      </form>
      <form
        className="solid-panel grid gap-3 rounded-3xl p-5"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const response = await fetch("/api/assets", { method: "POST", body: data });
          const json = (await response.json()) as { error?: string; url?: string };
          if (!response.ok) toast.error(json.error || "Upload failed.");
          else toast.success(json.url || t("upload"));
        }}
      >
        <h2 className="text-xl font-semibold">{t("assets")}</h2>
        <Input name="file" type="file" required />
        <Button type="submit" variant="primary">
          {t("upload")}
        </Button>
      </form>
      <section className="grid gap-3">
        <h2 className="text-xl font-semibold">{t("documents")}</h2>
        {(documents.data?.documents.length ?? 0) === 0 ? <p className="text-sm text-white/60">{t("empty")}</p> : null}
        {documents.data?.documents.map((document) => (
          <article key={`${document.bundled}-${document.sourceUrl}`} className="solid-panel flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <div>
              <p className="font-medium">{document.title}</p>
              <p className="text-xs text-white/55">{document.sourceUrl}</p>
            </div>
            {document.bundled ? null : (
              <Button
                type="button"
                onClick={async () => {
                  await fetch(`/api/ingest?sourceUrl=${encodeURIComponent(document.sourceUrl)}`, { method: "DELETE" });
                  void client.invalidateQueries({ queryKey: ["documents"] });
                }}
              >
                {t("delete")}
              </Button>
            )}
          </article>
        ))}
      </section>
    </main>
  );
}
