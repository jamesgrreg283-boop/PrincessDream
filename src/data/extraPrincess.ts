/**
 * Extra princess entertainer — added to the cash balance (Stripe amount unchanged).
 * Fee depends on package: £40 / £60 / £80 for 30-min / 1-hour / 2-hour.
 * Mandatory when more than 20 children are attending.
 */

import { PACKAGES } from "./packages";

export const EXTRA_PRINCESS_REQUIRED_ABOVE = 20;

export function extraPrincessFeeForPackage(
  packageSlug: string | null | undefined
): number {
  const slug = String(packageSlug || "").trim();
  const pkg = PACKAGES.find((p) => p.slug === slug);
  return pkg?.extraPrincessCash ?? 0;
}

export function parseChildCount(raw: string | number | null | undefined): number | null {
  const n = Number(String(raw ?? "").trim());
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.floor(n);
}

export function extraPrincessRequired(raw: string | number | null | undefined): boolean {
  const n = parseChildCount(raw);
  return n != null && n > EXTRA_PRINCESS_REQUIRED_ABOVE;
}

export function extraPrincessFee(
  extraCharacterSlug: string | null | undefined,
  packageSlug?: string | null
): number {
  if (!String(extraCharacterSlug || "").trim()) return 0;
  return extraPrincessFeeForPackage(packageSlug);
}
