import { z } from "zod";

export const cacheResultFields = {
  cachedAt: z.string().datetime().describe("UTC time when the upstream snapshot was fetched."),
  cacheHit: z.boolean().describe("Whether a cached snapshot was reused.")
};

export const matchLinkFields = {
  publicUrl: z.string().url().describe("English public match page, also available as publicUrls.en."),
  publicUrls: z.object({
    en: z.string().url().describe("English match page."),
    pt: z.string().url().describe("Portuguese match page."),
    zh: z.string().url().describe("Chinese match page.")
  })
};
