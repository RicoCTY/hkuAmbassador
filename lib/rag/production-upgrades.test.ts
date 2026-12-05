import { describe, expect, it } from "vitest";
import { hasAdminRoleClaim } from "@/lib/auth";
import { shouldShortCircuitToLink } from "@/lib/guide-links";
import { scrubPii } from "@/lib/observability";
import { containsInventedPlace, extractAllowedPlacesFromPassages, replyWithoutInventedPlaces } from "@/lib/prompt";
import { chunkText } from "@/lib/rag/chunk";
import { reciprocalRankFusion } from "@/lib/rag/embed";
import { isEligibleForSemanticCache } from "@/lib/rag/flywheel";
import { bundledPassages } from "@/lib/rag/retrieve";
import { checkRateLimit } from "@/lib/rate-limit";

describe("production security, RAG, and flywheel upgrades", () => {
  it("enforces fail-closed Supabase RBAC role claims without env email allowlists", () => {
    expect(hasAdminRoleClaim({ email: "random@hku.hk", app_metadata: {} })).toBeNull();
    expect(hasAdminRoleClaim({ email: "visitor@gmail.com", app_metadata: { role: "user" } })).toBeNull();
    expect(hasAdminRoleClaim({ email: "owner@hku.hk", app_metadata: { role: "owner" } })).toBe("owner");
    expect(hasAdminRoleClaim({ email: "staff@hku.hk", app_metadata: { role: "admin" } })).toBe("admin");
    expect(hasAdminRoleClaim({ email: "editor@hku.hk", app_metadata: { role: "editor" } })).toBe("editor");
  });

  it("scrubs emails, HK phone numbers, and HKU UIDs before analytics persistence", () => {
    const cleaned = scrubPii("My email is alice@connect.hku.hk, phone +852 9123 4567, UID 3035123456.");
    expect(cleaned).not.toContain("alice@connect.hku.hk");
    expect(cleaned).not.toContain("9123 4567");
    expect(cleaned).not.toContain("3035123456");
    expect(cleaned).toContain("[email]");
    expect(cleaned).toContain("[phone]");
    expect(cleaned).toContain("[uid]");
  });

  it("preserves Markdown heading hierarchy as breadcrumbs when chunking", () => {
    const md = "# Campus Dining\n\n## Centennial Campus\n\nTamJai SamGor is on G/F of Jockey Club Tower.\n\n## Main Campus\n\nCYM Canteen is on 4/F.";
    const chunks = chunkText(md, 800, 100);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.content).toContain("[Campus Dining > Centennial Campus]");
    expect(chunks[1]?.content).toContain("[Campus Dining > Main Campus]");
  });

  it("fuses dense and lexical ranked lists with Reciprocal Rank Fusion", () => {
    const fused = reciprocalRankFusion(
      [
        [{ id: "a" }, { id: "b" }, { id: "c" }],
        [{ id: "b" }, { id: "d" }, { id: "a" }],
      ],
      (item) => item.id,
      { limit: 3 },
    );
    // b is rank 2 + rank 1 (1/62 + 1/61) > a at rank 1 + rank 3 (1/61 + 1/63)
    expect(fused.map((i) => i.id)).toEqual(["b", "a", "d"]);
  });

  it("dynamically trusts building names written in retrieved passages while still blocking hallucinations", () => {
    const newDocPassage = {
      title: "New Innovation Wing",
      sourceUrl: "https://hku.hk/innovation",
      content: "梁銶琚樓一樓設有創科實驗室，開放時間為早上九點至晚上九點。",
    };
    const allowed = extractAllowedPlacesFromPassages([newDocPassage]);

    // Without passage context, unknown building is blocked
    expect(containsInventedPlace("你可以去梁銶琚樓參觀。")).toBe(true);
    // With passage context, grounded building is allowed
    expect(containsInventedPlace("你可以去梁銶琚樓參觀。", allowed)).toBe(false);
    // Hallucinated building is STILL blocked even with passage context
    expect(containsInventedPlace("你可以去潤鱗樓參觀。", allowed)).toBe(true);
    expect(replyWithoutInventedPlaces("你可以去梁銶琚樓參觀。也可以去潤鱗樓。", "zh-HK", allowed)).toBe(
      "你可以去梁銶琚樓參觀。",
    );
  });

  it("lets LLM answer documented eateries while short-circuiting undocumented food routes", () => {
    const passages = bundledPassages();
    expect(shouldShortCircuitToLink("Where is BIJAS Vegetarian?", passages)).toBe(false);
    expect(shouldShortCircuitToLink("Urban Coffee Roaster 喺邊？", passages)).toBe(false);
    expect(shouldShortCircuitToLink("Mystery Restaurant 喺邊？", passages)).toBe(true);
  });

  it("strictly gates Layer 1.5 semantic cache entries against follow-ups, ephemeral info, and ungrounded replies", () => {
    const passages = [
      {
        title: "Campus eateries",
        sourceUrl: "https://catering.hku.hk/en/eateries/",
        content: "BIJAS Vegetarian is on G/F of Run Run Shaw Tower (逸夫教學樓).",
      },
    ];
    const allowed = extractAllowedPlacesFromPassages(passages);

    expect(
      isEligibleForSemanticCache({
        query: "Where can I find vegetarian food at HKU?",
        reply: "BIJAS Vegetarian is on G/F of Run Run Shaw Tower at Centennial Campus.",
        isFollowUpTurn: false,
        passages,
        allowedPlaces: allowed,
      }),
    ).toBe(true);

    // Reject follow-ups
    expect(
      isEligibleForSemanticCache({
        query: "What time does it open?",
        reply: "BIJAS Vegetarian is on G/F of Run Run Shaw Tower at Centennial Campus.",
        isFollowUpTurn: true,
        passages,
        allowedPlaces: allowed,
      }),
    ).toBe(false);

    // Reject ephemeral queries
    expect(
      isEligibleForSemanticCache({
        query: "What is open right now today?",
        reply: "Today it is open until 8pm.",
        isFollowUpTurn: false,
        passages,
        allowedPlaces: allowed,
      }),
    ).toBe(false);

    // Reject hallucinated buildings
    expect(
      isEligibleForSemanticCache({
        query: "Where is vegetarian food?",
        reply: "你可以去潤鱗樓地下食素。",
        isFollowUpTurn: false,
        passages,
        allowedPlaces: allowed,
      }),
    ).toBe(false);
  });

  it("enforces rate limits and computes retryAfter", async () => {
    const key = `test-rl-${Date.now()}`;
    const first = await checkRateLimit(key, 2, 10_000);
    const second = await checkRateLimit(key, 2, 10_000);
    const third = await checkRateLimit(key, 2, 10_000);

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThanOrEqual(1);
  });
});
