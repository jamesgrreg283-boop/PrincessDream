/**
 * Mirror of `src/data/extraPrincess.ts` — keep in sync.
 * Extra princess cash fee depends on package (£40 / £60 / £80).
 */

import { extraPrincessCashForSlug } from "./packages.mjs";

export const EXTRA_PRINCESS_REQUIRED_ABOVE = 20;

export function extraPrincessFeeForPackage(packageSlug) {
  return extraPrincessCashForSlug(packageSlug);
}

export function parseChildCount(raw) {
  const n = Number(String(raw ?? "").trim());
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.floor(n);
}

export function extraPrincessRequired(raw) {
  const n = parseChildCount(raw);
  return n != null && n > EXTRA_PRINCESS_REQUIRED_ABOVE;
}

export function extraPrincessFee(extraCharacterSlug, packageSlug) {
  if (!String(extraCharacterSlug || "").trim()) return 0;
  return extraPrincessFeeForPackage(packageSlug);
}
