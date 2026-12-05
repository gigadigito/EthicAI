import { z } from "zod";

// The market parser uses .NET char.IsLetterOrDigit, which accepts BMP letters and decimal digits.
export const marketSymbol = z.string().min(2).max(30)
  .regex(/^(?:(?=[\u0000-\uFFFF])[\p{L}\p{Nd}])+(?![\s\S])/u);
