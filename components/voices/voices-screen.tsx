"use client";

import { useEffect, useState } from "react";
import bundledFaqs from "@/content/knowledge/faqs.json";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ReplyLanguage } from "@/lib/language";
import type { CampusFaq } from "@/lib/rag/faq-utils";
import { faqAudioUrl } from "@/lib/speech/faq-audio";

const languages: { id: ReplyLanguage; label: string }[] = [
  { id: "zh-HK", label: "粵語" },
  { id: "zh-CN", label: "普通話" },
  { id: "en", label: "English" },
];

export function VoicesScreen({ embedded = false }: { embedded?: boolean }) {
  const [faqs, setFaqs] = useState<CampusFaq[]>(bundledFaqs as CampusFaq[]);
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/faqs")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { faqs?: CampusFaq[] } | null) => {
        if (data?.faqs?.length) setFaqs(data.faqs);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className={embedded ? "grid gap-4" : "mx-auto grid max-w-3xl gap-4 px-5 py-8"}>
      <header className="grid gap-2">
        <h1 className={embedded ? "text-2xl font-semibold tracking-tight" : "font-[family-name:var(--font-display)] text-4xl"}>
          Preset voices
        </h1>
        <p className="text-sm text-muted-foreground">按播放就可以聽資料庫入面最新嘅預設語音。英文、粵語、普通話各自用自己嘅 voice。</p>
      </header>
      {faqs.map((faq) => (
        <Card key={faq.slug}>
          <CardHeader>
            <CardTitle className="text-lg">{faq.question_zh_hk}</CardTitle>
            <p className="text-xs text-muted-foreground">{faq.slug}</p>
          </CardHeader>
          <CardContent className="grid gap-4">
            {languages.map((language) => {
              const id = `${faq.slug}-${language.id}-${faq.audioVersion ?? "1"}`;
              const text = language.id === "zh-HK" ? faq.answer_zh_hk : language.id === "zh-CN" ? faq.answer_zh_cn : faq.answer_en;
              return (
                <div key={id} className="grid gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">{language.label}</span>
                    <Button type="button" size="sm" variant={current === id ? "default" : "secondary"} onClick={() => setCurrent(id)}>
                      播放
                    </Button>
                  </div>
                  <p className="text-sm leading-6 text-muted-foreground">{text}</p>
                  {current === id ? (
                    <audio key={id} controls autoPlay src={faqAudioUrl(faq.slug, language.id, faq.audioVersion)} className="w-full" />
                  ) : null}
                </div>
              );
            })}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
