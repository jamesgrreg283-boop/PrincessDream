// ============================================================================
// Party packages. `price` = total in GBP (whole pounds).
// `depositOnline` = amount paid online via Stripe (whole pounds).
// Remaining balance (and extra princess) is paid in cash to the entertainer.
// ============================================================================

export type Package = {
  slug: string;
  name: string;
  duration: string;
  price: number;
  /** Fixed GBP amount charged on Stripe for this package */
  depositOnline: number;
  /** Extra princess add-on, paid in cash to the entertainer (whole pounds) */
  extraPrincessCash: number;
  popular?: boolean;
  tagline: string;
  includes: string[];
};

export const PACKAGES: Package[] = [
  {
    slug: "30-minute-appearance",
    name: "30 Minute Appearance",
    duration: "30 minutes",
    price: 100,
    depositOnline: 60,
    extraPrincessCash: 40,
    tagline: "A magical short visit — perfect for younger children.",
    includes: [
      "Meet and Greet",
      "Sing Along",
      "Fairy Dust Wish",
      "Photos",
      "Special Present for the Birthday Child",
    ],
  },
  {
    slug: "1-hour-party",
    name: "1 Hour Party",
    duration: "1 hour",
    price: 180,
    depositOnline: 120,
    extraPrincessCash: 60,
    popular: true,
    tagline: "Our most popular package — packed with magical moments.",
    includes: [
      "Meet and Greet",
      "Games (Musical Statues and more)",
      "Pass the Parcel",
      "Sing Along",
      "Magical Wish",
      "Photos",
      "Special Present for the Birthday Child",
    ],
  },
  {
    slug: "2-hour-party",
    name: "2 Hour Party",
    duration: "2 hours",
    price: 230,
    depositOnline: 150,
    extraPrincessCash: 80,
    tagline: "The complete fairytale experience — every detail included.",
    includes: [
      "Meet and Greet",
      "Games",
      "Pass the Parcel",
      "Sing Along",
      "Dancing",
      "Crafts and Colouring",
      "Magical Wish",
      "Photos",
      "Special Present for the Birthday Child",
    ],
  },
];

export const depositFor = (pkg: Package) => pkg.depositOnline;

/** Cash balance due on the day (paid to the entertainer). */
export const remainingFor = (pkg: Package) => pkg.price - pkg.depositOnline;

export const extraPrincessCashFor = (pkg: Package) => pkg.extraPrincessCash;

export const totalFor = (pkg: Package) => pkg.price;
