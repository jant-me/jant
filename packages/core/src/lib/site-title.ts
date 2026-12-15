/**
 * Site title setting for the narrow-screen header.
 *
 * At hamburger widths the header sets a long site name at the size that just
 * fits one line, down to a floor, and wraps it to two balanced lines below
 * that (`.site-logo-text` in `styles/ui.css`). CSS knows the room but not the
 * text, so the server passes the name's estimated width in em as
 * `--site-title-em`, and binds spaced separators so a wrap never starts a line
 * with one.
 */

/** A no-break space. */
const NBSP = "\u00a0";

/**
 * Advance widths of printable ASCII (U+0020–U+007E) in the title serif, in
 * thousandths of an em, measured from Iowan Old Style: the face Chrome on
 * macOS sets `--font-site-title` in. Other faces in the stack run a few
 * percent apart, which `WIDTH_MARGIN` leaves room for.
 */
const ASCII_WIDTHS = [
  278, 337, 331, 556, 556, 880, 831, 170, 419, 419, 454, 833, 278, 350, 278,
  461, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 833, 833,
  833, 470, 1000, 722, 622, 707, 781, 634, 585, 742, 794, 340, 332, 693, 572,
  910, 808, 802, 589, 802, 703, 541, 631, 787, 717, 1037, 711, 659, 667, 419,
  461, 419, 1000, 500, 500, 481, 556, 447, 562, 488, 320, 516, 586, 297, 274,
  546, 292, 880, 584, 551, 560, 558, 390, 443, 360, 588, 491, 775, 530, 486,
  472, 419, 500, 419, 833,
];

/** Separators and quotes that turn up in names, measured the same way. */
const PUNCTUATION_WIDTHS: Readonly<Record<string, number>> = {
  [NBSP]: 278,
  "·": 278, // ·
  "•": 590, // •
  "–": 500, // –
  "—": 1000, // —
  "‘": 278, // ‘
  "’": 278, // ’
  "“": 474, // “
  "”": 474, // ”
  "…": 1000, // …
};

/** Width of a character this table does not know and that is not wide. */
const FALLBACK_WIDTH_EM = 0.55;

/** `.site-logo` letter-spacing, which every glyph carries. */
const TRACKING_EM = -0.02;

/**
 * Headroom over the measured face. An estimate that runs wide only sets the
 * name a little smaller; one that runs narrow wraps a name that would have
 * fit one line.
 */
const WIDTH_MARGIN = 1.04;

/** Separators that, between spaces, read as one: `A · B`, `A | B`, `A — B`. */
const SPACED_SEPARATOR = / ([·•|/–—-]) /gu;

/**
 * Whether a code point is East Asian Wide or Fullwidth (CJK, kana, Hangul,
 * fullwidth forms) or an emoji, each of which takes about one em.
 */
function isWideCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

/**
 * Binds each spaced separator to the word before it, so a site name that
 * wraps ends its first line with the separator instead of starting the
 * second line with it.
 *
 * @param name - The site name as configured
 * @returns The name with the space before each separator made non-breaking
 * @example
 * bindSiteTitleSeparators("AuraStellaris · 星流靈");
 * // "AuraStellaris\u00a0· 星流靈"
 */
export function bindSiteTitleSeparators(name: string): string {
  return name.replace(SPACED_SEPARATOR, `${NBSP}$1 `);
}

/**
 * Estimates how wide a site name sets in the title serif, in em.
 *
 * The header divides the room it has by this number to pick the size that
 * fits one line, so it errs slightly wide.
 *
 * @param name - The site name as displayed
 * @returns Estimated width in em, at least 1
 * @example
 * estimateSiteTitleEm("星流靈"); // ≈ 3.06
 */
export function estimateSiteTitleEm(name: string): number {
  let em = 0;
  for (const ch of name) {
    const cp = ch.codePointAt(0) ?? 0;
    const measured = ASCII_WIDTHS[cp - 0x20] ?? PUNCTUATION_WIDTHS[ch];
    if (measured !== undefined) em += measured / 1000;
    else if (isWideCodePoint(cp)) em += 1;
    else em += FALLBACK_WIDTH_EM;
    em += TRACKING_EM;
  }
  return Math.max(1, em * WIDTH_MARGIN);
}

/**
 * Builds the inline style that hands a site name's estimated width to the
 * header's CSS.
 *
 * @param name - The site name as configured
 * @returns A `style` attribute value setting `--site-title-em`
 * @example
 * getSiteTitleStyle("星流靈"); // "--site-title-em:3.06"
 */
export function getSiteTitleStyle(name: string): string {
  return `--site-title-em:${estimateSiteTitleEm(name).toFixed(2)}`;
}
