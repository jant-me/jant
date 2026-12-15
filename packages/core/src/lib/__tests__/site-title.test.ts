/**
 * The narrow-screen header sets a long site name at the size that fits one
 * line, from a width the server estimates, and wraps it at spaced separators.
 *
 * The estimate is checked against widths measured in the browser: it has to
 * run a little wide (a narrow estimate wraps a name that would have fit), but
 * not so wide that names are set visibly smaller than they need to be.
 */

import { describe, expect, it } from "vitest";
import {
  bindSiteTitleSeparators,
  estimateSiteTitleEm,
  getSiteTitleStyle,
} from "../site-title.js";

const NBSP = "\u00a0";

describe("bindSiteTitleSeparators", () => {
  it("binds a spaced separator to the word before it", () => {
    expect(bindSiteTitleSeparators("AuraStellaris · 星流靈")).toBe(
      `AuraStellaris${NBSP}· 星流靈`,
    );
    expect(bindSiteTitleSeparators("Notes | Links — Quotes")).toBe(
      `Notes${NBSP}| Links${NBSP}— Quotes`,
    );
    expect(bindSiteTitleSeparators("A - B / C • D – E")).toBe(
      `A${NBSP}- B${NBSP}/ C${NBSP}• D${NBSP}– E`,
    );
  });

  it("leaves joined punctuation and plain names alone", () => {
    expect(bindSiteTitleSeparators("Jean-Paul's Notes")).toBe(
      "Jean-Paul's Notes",
    );
    expect(bindSiteTitleSeparators("AuraStellaris·星流靈")).toBe(
      "AuraStellaris·星流靈",
    );
    expect(bindSiteTitleSeparators("我的博客")).toBe("我的博客");
  });
});

describe("estimateSiteTitleEm", () => {
  // Measured in Chrome on macOS (Iowan Old Style), letter-spacing included.
  const measured: [string, number][] = [
    ["AuraStellaris · 星流靈", 9.173],
    ["我的博客", 3.92],
  ];

  it.each(measured)("runs a little wide of %s", (name, em) => {
    const estimate = estimateSiteTitleEm(name);

    expect(estimate).toBeGreaterThanOrEqual(em);
    expect(estimate).toBeLessThanOrEqual(em * 1.1);
  });

  it("counts a wide character as an em and an emoji once", () => {
    expect(estimateSiteTitleEm("星流靈")).toBeCloseTo(3 * 0.98 * 1.04, 5);
    expect(estimateSiteTitleEm("🌙🌙")).toBeCloseTo(2 * 0.98 * 1.04, 5);
  });

  it("measures the separators a bound name carries like spaces", () => {
    expect(estimateSiteTitleEm(`A${NBSP}· B`)).toBeCloseTo(
      estimateSiteTitleEm("A · B"),
      5,
    );
  });

  it("never returns less than one em", () => {
    expect(estimateSiteTitleEm("")).toBe(1);
    expect(estimateSiteTitleEm("i")).toBe(1);
  });
});

describe("getSiteTitleStyle", () => {
  it("sets the width the header divides its room by", () => {
    expect(getSiteTitleStyle("星流靈")).toBe("--site-title-em:3.06");
  });
});
