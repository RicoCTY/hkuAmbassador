"use client";

import { Play, Search, Square } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import bundledFaqs from "@/content/knowledge/faqs.json";
import { Input } from "@/components/ui/input";
import type { ReplyLanguage } from "@/lib/language";
import type { CampusFaq } from "@/lib/rag/faq-utils";
import { faqAudioUrl } from "@/lib/speech/faq-audio";
import { cn } from "@/lib/utils";

const languages: { id: ReplyLanguage; label: string }[] = [
  { id: "en", label: "EN" },
  { id: "zh-HK", label: "粵語" },
  { id: "zh-CN", label: "普通话" },
];

export function VoicesScreen({ embedded = false }: { embedded?: boolean }) {
  const [faqs, setFaqs] = useState<CampusFaq[]>(bundledFaqs as CampusFaq[]);
  const [query, setQuery] = useState("");
  const [playing, setPlaying] = useState<{ key: string; url: string; text: string } | null>(null);

  useEffect(() => {
    void fetch("/api/faqs")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { faqs?: CampusFaq[] } | null) => {
        if (data?.faqs?.length) setFaqs(data.faqs);
      })
      .catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter(
      (item) =>
        item.slug.toLowerCase().includes(q) ||
        item.question_en.toLowerCase().includes(q) ||
        item.question_zh_hk.toLowerCase().includes(q) ||
        item.question_zh_cn.toLowerCase().includes(q),
    );
  }, [faqs, query]);

  return (
    <div className={embedded ? "grid gap-4" : "mx-auto grid max-w-4xl gap-4 px-5 py-8"}>
      {embedded ? null : <h1 className="text-2xl font-semibold tracking-tight text-[#14201b]">Voices</h1>}

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#7a8780]" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search answers…"
          className="h-9 rounded-lg border-black/[0.12] bg-white pl-9 text-sm"
        />
      </div>

      {playing ? (
        <div className="admin-enter flex flex-col gap-2 rounded-xl border border-[#0e6b48]/25 bg-[#f7fbf9] p-3.5">
          <div className="flex items-center justify-between gap-3">
            <p className="line-clamp-1 text-xs font-medium text-[#14201b]">{playing.text}</p>
            <button
              type="button"
              onClick={() => setPlaying(null)}
              className="shrink-0 cursor-pointer rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-[#f1f4f2] hover:text-foreground"
            >
              Close
            </button>
          </div>
          <audio key={playing.key} controls autoPlay src={playing.url} onEnded={() => setPlaying(null)} className="h-9 w-full" />
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-black/[0.09] bg-white">
        <div className="divide-y divide-black/[0.06]">
          {filtered.map((faq) => (
            <div
              key={faq.slug}
              className="flex flex-col gap-2.5 px-4 py-3 transition-colors duration-150 hover:bg-[#f8faf9] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[#14201b]">{faq.question_en}</p>
                <p className="truncate text-xs text-muted-foreground">{faq.slug}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {languages.map((language) => {
                  const key = `${faq.slug}-${language.id}-${faq.audioVersion ?? "1"}`;
                  const active = playing?.key === key;
                  const text =
                    language.id === "zh-HK"
                      ? faq.answer_zh_hk
                      : language.id === "zh-CN"
                        ? faq.answer_zh_cn
                        : faq.answer_en;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setPlaying(
                          active
                            ? null
                            : { key, url: faqAudioUrl(faq.slug, language.id, faq.audioVersion), text },
                        )
                      }
                      className={cn(
                        "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-all duration-150 active:scale-[0.97]",
                        active
                          ? "border-primary bg-primary text-white shadow-xs"
                          : "border-black/[0.08] bg-white text-[#24332c] hover:border-primary/40 hover:bg-[#f2f7f4]",
                      )}
                    >
                      {active ? <Square className="size-3 fill-current" /> : <Play className="size-3 fill-current" />}
                      {language.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
