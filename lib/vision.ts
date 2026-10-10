import { generateText } from "ai";
import { visionModel } from "@/lib/llm/providers";
import type { GuideSettings } from "@/lib/settings/schema";

export async function describeFrame(input: {
  bytes: Uint8Array;
  mediaType: string;
  provider: GuideSettings["visionProvider"];
  model: string;
}) {
  const model = visionModel(input.provider, input.model);
  if (!model) {
    throw new Error("The selected vision provider is not configured.");
  }

  const result = await generateText({
    model,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "Describe what is visible for an HKU campus guide. Mention buildings, signs, logos, or text that look related to the University of Hong Kong. If nothing is campus-related, say so plainly. Do not invent names that are not visible.",
          },
          {
            type: "image",
            image: input.bytes,
            mediaType: input.mediaType,
          },
        ],
      },
    ],
  });

  return result.text.trim();
}
