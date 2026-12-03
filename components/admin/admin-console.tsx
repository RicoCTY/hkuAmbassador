"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Database, FileText, LogOut, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VoicesScreen } from "@/components/voices/voices-screen";
import { Textarea } from "@/components/ui/textarea";
import type { CampusFaq } from "@/lib/rag/faq-utils";
import type { Live2DModelRecord, UsageStats } from "@/lib/rag/store";

type DocumentRow = { sourceUrl: string; title: string; chunks: number; bundled: boolean };

type ProviderStatusResponse = {
  deepseek: boolean;
  localEmbeddings: boolean;
  fishAudio: boolean;
  supabase: boolean;
  chatProvider: string;
  chatModel: string;
  chatReady: boolean;
  embeddingModel: string;
  embeddingReady: boolean;
  speechProvider: string;
  speechModel: string;
  speechReady: boolean;
};

export function AdminConsole({ signedIn, locale }: { signedIn: boolean; locale: string }) {
  const t = useTranslations("admin");
  const client = useQueryClient();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Knowledge ingest form state
  const [title, setTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [docLocale, setDocLocale] = useState<"en" | "zh-HK" | "zh-CN">("en");

  // FAQ dialog state
  const [faqOpen, setFaqOpen] = useState(false);
  const [faqSlug, setFaqSlug] = useState("");
  const [faqCategory, setFaqCategory] = useState<CampusFaq["category"]>("faq");
  const [faqAliases, setFaqAliases] = useState("");
  const [qEn, setQEn] = useState("");
  const [qHk, setQHk] = useState("");
  const [qCn, setQCn] = useState("");
  const [aEn, setAEn] = useState("");
  const [aHk, setAHk] = useState("");
  const [aCn, setACn] = useState("");
  const [faqEmotion, setFaqEmotion] = useState<CampusFaq["emotion"]>("happy");

  const providers = useQuery({
    queryKey: ["providers"],
    enabled: signedIn,
    queryFn: async () => (await fetch("/api/providers")).json() as Promise<ProviderStatusResponse>,
  });

  const stats = useQuery({
    queryKey: ["admin-stats"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/stats");
      if (!res.ok) throw new Error("Stats failed");
      return (await res.json()) as UsageStats;
    },
  });

  const documents = useQuery({
    queryKey: ["documents"],
    enabled: signedIn,
    queryFn: async () => {
      const response = await fetch("/api/ingest");
      if (!response.ok) throw new Error("Unauthorized");
      return (await response.json()) as { documents: DocumentRow[] };
    },
  });

  const faqs = useQuery({
    queryKey: ["admin-faqs"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/faqs");
      if (!res.ok) throw new Error("Failed to load FAQs");
      return (await res.json()) as { faqs: CampusFaq[] };
    },
  });

  const models = useQuery({
    queryKey: ["admin-models"],
    enabled: signedIn,
    queryFn: async () => {
      const res = await fetch("/api/admin/models");
      if (!res.ok) throw new Error("Failed to load models");
      return (await res.json()) as { models: Live2DModelRecord[] };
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
      setTitle("");
      setSourceUrl("");
      setMarkdown("");
      void client.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveFaq = useMutation({
    mutationFn: async (body: unknown) => {
      const res = await fetch("/api/admin/faqs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to save FAQ.");
      return json;
    },
    onSuccess: () => {
      toast.success(t("faqSaved"));
      setFaqOpen(false);
      setFaqSlug("");
      setFaqAliases("");
      setQEn("");
      setQHk("");
      setQCn("");
      setAEn("");
      setAHk("");
      setACn("");
      void client.invalidateQueries({ queryKey: ["admin-faqs"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!signedIn) {
    return (
      <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 px-5">
        <Card>
          <CardHeader>
            <CardTitle className="font-[family-name:var(--font-display)] text-3xl">{t("title")}</CardTitle>
            <CardDescription>{t("gate")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4"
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
              <div className="grid gap-2">
                <Label htmlFor="admin-email">{t("email")}</Label>
                <Input
                  id="admin-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  data-testid="admin-email"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="admin-password">{t("password")}</Label>
                <Input
                  id="admin-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  data-testid="admin-password"
                />
              </div>
              <Button type="submit">{t("signIn")}</Button>
            </form>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto grid max-w-5xl gap-6 px-5 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-4xl">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="gap-1.5"
          onClick={() => {
            void fetch("/api/auth/logout", { method: "POST" }).then(() => {
              window.location.assign(`/${locale}/admin`);
            });
          }}
        >
          <LogOut className="size-4" />
          {t("signOut")}
        </Button>
      </header>

      <Tabs defaultValue="overview" className="grid gap-4">
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="overview">{t("tabOverview")}</TabsTrigger>
          <TabsTrigger value="faqs">{t("tabFaqs")}</TabsTrigger>
          <TabsTrigger value="knowledge">{t("tabKnowledge")}</TabsTrigger>
          <TabsTrigger value="models">{t("tabModels")}</TabsTrigger>
          <TabsTrigger value="voices">{t("tabVoices")}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>{t("statQueries")}</CardDescription>
                <CardTitle className="text-3xl">{stats.data?.totalQueries ?? 0}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>{t("statFaqRate")}</CardDescription>
                <CardTitle className="text-3xl text-[var(--gold)]">{stats.data?.faqHitRate ?? 0}%</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>{t("statLatency")}</CardDescription>
                <CardTitle className="text-3xl">{stats.data?.avgLatencyMs ?? 0} ms</CardTitle>
              </CardHeader>
            </Card>
          </div>

          <Card data-testid="admin-chat-config">
            <CardHeader>
              <CardTitle>{t("chat")}</CardTitle>
              <CardDescription>{t("chatHint")}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <div className="flex items-center justify-between">
                <span>DeepSeek LLM ({providers.data?.chatModel ?? "…"})</span>
                <Badge variant={providers.data?.deepseek ? "default" : "secondary"}>
                  {providers.data?.deepseek ? t("ready") : t("missing")}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>Local BGE-M3 ({providers.data?.embeddingModel ?? "…"})</span>
                <Badge variant={providers.data?.localEmbeddings ? "default" : "secondary"}>
                  {providers.data?.localEmbeddings ? t("ready") : t("missing")}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>Fish Audio TTS ({providers.data?.speechModel ?? "…"})</span>
                <Badge variant={providers.data?.fishAudio ? "default" : "secondary"}>
                  {providers.data?.fishAudio ? t("ready") : t("missing")}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>Supabase (Auth + pgvector + Storage)</span>
                <Badge variant={providers.data?.supabase ? "default" : "secondary"}>
                  {providers.data?.supabase ? t("ready") : t("missing")}
                </Badge>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="faqs" className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-[var(--gold)]" />
              <h2 className="text-lg font-semibold">{t("tabFaqs")}</h2>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => saveFaq.mutate({ seedBundled: true })}
                disabled={saveFaq.isPending}
              >
                <Database className="mr-1.5 size-4" />
                {t("seedFaqs")}
              </Button>
              <Dialog open={faqOpen} onOpenChange={setFaqOpen}>
                <DialogTrigger asChild>
                  <Button type="button">
                    <Plus className="mr-1.5 size-4" />
                    {t("addFaq")}
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>{t("addFaq")}</DialogTitle>
                    <DialogDescription>{t("faqHint")}</DialogDescription>
                  </DialogHeader>
                  <form
                    className="grid gap-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      saveFaq.mutate({
                        slug: faqSlug.trim().toLowerCase(),
                        category: faqCategory,
                        aliases: faqAliases
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                        question_en: qEn,
                        question_zh_hk: qHk,
                        question_zh_cn: qCn,
                        answer_en: aEn,
                        answer_zh_hk: aHk,
                        answer_zh_cn: aCn,
                        links: [],
                        emotion: faqEmotion,
                      });
                    }}
                  >
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="grid gap-1.5">
                        <Label>Slug</Label>
                        <Input value={faqSlug} onChange={(e) => setFaqSlug(e.target.value)} placeholder="main-library" required />
                      </div>
                      <div className="grid gap-1.5">
                        <Label>Category</Label>
                        <Select value={faqCategory} onValueChange={(v) => setFaqCategory(v as CampusFaq["category"])}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="faq">FAQ</SelectItem>
                            <SelectItem value="poi">POI</SelectItem>
                            <SelectItem value="hours">Hours</SelectItem>
                            <SelectItem value="directions">Directions</SelectItem>
                            <SelectItem value="event">Event</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="grid gap-1.5">
                        <Label>Mood</Label>
                        <Select value={faqEmotion} onValueChange={(v) => setFaqEmotion(v as CampusFaq["emotion"])}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="happy">Happy</SelectItem>
                            <SelectItem value="pointing">Pointing</SelectItem>
                            <SelectItem value="welcome">Welcome</SelectItem>
                            <SelectItem value="thinking">Thinking</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Aliases (comma-separated keywords in EN / 繁體 / 简体 / 粵語)</Label>
                      <Input value={faqAliases} onChange={(e) => setFaqAliases(e.target.value)} placeholder="library, 圖書館, 图书馆, 幾點開" />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input value={qEn} onChange={(e) => setQEn(e.target.value)} placeholder="Question (EN)" required />
                      <Input value={qHk} onChange={(e) => setQHk(e.target.value)} placeholder="問題 (繁體/粵語)" required />
                      <Input value={qCn} onChange={(e) => setQCn(e.target.value)} placeholder="问题 (简体)" required />
                    </div>
                    <Textarea value={aEn} onChange={(e) => setAEn(e.target.value)} placeholder="Answer (English)" required />
                    <Textarea value={aHk} onChange={(e) => setAHk(e.target.value)} placeholder="回答 (繁體/粵語)" required />
                    <Textarea value={aCn} onChange={(e) => setACn(e.target.value)} placeholder="回答 (简体中文)" required />
                    <DialogFooter>
                      <Button type="submit" disabled={saveFaq.isPending}>{t("save")}</Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
          </div>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Slug</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Question</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(faqs.data?.faqs.length ?? 0) === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        {t("empty")}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {faqs.data?.faqs.map((item) => (
                    <TableRow key={item.slug}>
                      <TableCell className="font-mono text-xs">{item.slug}</TableCell>
                      <TableCell><Badge variant="outline">{item.category}</Badge></TableCell>
                      <TableCell className="max-w-xs truncate">{item.question_en}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t("delete")}
                          onClick={async () => {
                            await fetch(`/api/admin/faqs?slug=${encodeURIComponent(item.slug)}`, { method: "DELETE" });
                            void client.invalidateQueries({ queryKey: ["admin-faqs"] });
                          }}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="knowledge" className="grid gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("ingest")}</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  ingest.mutate({ title, sourceUrl, markdown, locale: docLocale });
                }}
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="grid gap-1.5 sm:col-span-2">
                    <Label>{t("sourceTitle")}</Label>
                    <Input value={title} onChange={(event) => setTitle(event.target.value)} required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label>Locale</Label>
                    <Select value={docLocale} onValueChange={(v) => setDocLocale(v as "en" | "zh-HK" | "zh-CN")}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="en">English</SelectItem>
                        <SelectItem value="zh-HK">繁體中文 / 粵語</SelectItem>
                        <SelectItem value="zh-CN">简体中文</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label>{t("sourceUrl")}</Label>
                  <Input value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} required />
                </div>
                <div className="grid gap-1.5">
                  <Label>{t("markdown")}</Label>
                  <Textarea value={markdown} onChange={(event) => setMarkdown(event.target.value)} required className="min-h-32" />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={ingest.isPending}>
                    <FileText className="mr-1.5 size-4" />
                    {t("save")}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => ingest.mutate({ bundled: true })} disabled={ingest.isPending}>
                    {t("bundled")}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("documents")}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Source URL</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {documents.data?.documents.map((document) => (
                    <TableRow key={`${document.bundled}-${document.sourceUrl}`}>
                      <TableCell className="font-medium">{document.title}</TableCell>
                      <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{document.sourceUrl}</TableCell>
                      <TableCell>
                        <Badge variant={document.bundled ? "secondary" : "default"}>
                          {document.bundled ? "Bundled" : `${document.chunks} chunks`}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {document.bundled ? null : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              await fetch(`/api/ingest?sourceUrl=${encodeURIComponent(document.sourceUrl)}`, {
                                method: "DELETE",
                              });
                              void client.invalidateQueries({ queryKey: ["documents"] });
                            }}
                          >
                            {t("delete")}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="models" className="grid gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("assets")}</CardTitle>
              <CardDescription>{t("modelsHint")}</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-3 sm:grid-cols-3"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const formEl = event.currentTarget;
                  const data = new FormData(formEl);
                  data.set("activate", "true");
                  const response = await fetch("/api/admin/models", { method: "POST", body: data });
                  const json = (await response.json()) as { error?: string };
                  if (!response.ok) toast.error(json.error || "Upload failed.");
                  else {
                    toast.success(t("upload"));
                    formEl.reset();
                    void client.invalidateQueries({ queryKey: ["admin-models"] });
                  }
                }}
              >
                <Input name="name" placeholder="Model name (e.g. HKU Hiyori)" />
                <Input name="file" type="file" accept=".zip,application/zip" required />
                <Button type="submit">
                  <Upload className="mr-1.5 size-4" />
                  {t("upload")}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Size</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(models.data?.models.length ?? 0) === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        {t("empty")}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {models.data?.models.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">{item.name}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {(item.size_bytes / (1024 * 1024)).toFixed(1)} MB
                      </TableCell>
                      <TableCell>
                        {item.is_active ? (
                          <Badge className="gap-1">
                            <CheckCircle2 className="size-3" />
                            {t("active")}
                          </Badge>
                        ) : (
                          <Badge variant="secondary">Inactive</Badge>
                        )}
                      </TableCell>
                      <TableCell className="space-x-2 text-right">
                        {!item.is_active ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              await fetch("/api/admin/models", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: item.id }),
                              });
                              void client.invalidateQueries({ queryKey: ["admin-models"] });
                            }}
                          >
                            {t("setActive")}
                          </Button>
                        ) : null}
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t("delete")}
                          onClick={async () => {
                            await fetch(`/api/admin/models?id=${encodeURIComponent(item.id)}`, { method: "DELETE" });
                            void client.invalidateQueries({ queryKey: ["admin-models"] });
                          }}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="voices" className="grid gap-4">
          <VoicesScreen embedded />
        </TabsContent>
      </Tabs>
    </main>
  );
}
