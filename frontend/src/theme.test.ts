import { describe, expect, it } from 'vitest';
import { colors, contrastRatio, luminance, SPACING, theme } from './theme';

/** WCAG 2.2: 4.5:1 for normal text (1.4.3), 3:1 for borders of controls and focus marks (1.4.11). */
const TEXT = 4.5;
const CONTROL = 3;

const p = theme.palette;

/** A colour drawn with an opacity over a background, as the browser mixes it. */
function over(fg: string, opacity: number, bg: string): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  const [f, b] = [rgb(fg), rgb(bg)];
  return `#${f.map((c, i) => Math.round(c * opacity + b[i] * (1 - opacity)).toString(16).padStart(2, '0')).join('')}`;
}

/** Opacity of an unselected tab with textColor="inherit" (the header), from the theme. */
const tabOpacity = Number(
  (theme.components?.MuiTab?.styleOverrides?.root as { opacity?: number } | undefined)?.opacity ?? 0.6,
);

/** Every pair of foreground and background the theme lets a page use. */
const textPairs: [string, string, string][] = [
  ['text on page', p.text.primary, p.background.default],
  ['text on paper', p.text.primary, p.background.paper],
  ['secondary text on page', p.text.secondary, p.background.default],
  ['secondary text on paper', p.text.secondary, p.background.paper],
  ['head of a table', p.text.primary, colors.tableHead],
  ['secondary text in the head of a table', p.text.secondary, colors.tableHead],
  ['link and text button on paper', p.primary.main, p.background.paper],
  ['link and text button on page', p.primary.main, p.background.default],
  ['contained primary button', p.primary.contrastText, p.primary.main],
  ['header text', p.primary.contrastText, p.primary.main],
  ['unselected tab in the header', over(p.primary.contrastText, tabOpacity, p.primary.main), p.primary.main],
  ['secondary button', p.secondary.contrastText, p.secondary.main],
  ['contained error button', p.error.contrastText, p.error.main],
  ['contained warning button', p.warning.contrastText, p.warning.main],
  ['contained info button', p.info.contrastText, p.info.main],
  ['contained success button', p.success.contrastText, p.success.main],
  ['error text on paper', p.error.main, p.background.paper],
  ['warning text on paper', p.warning.main, p.background.paper],
  ['info text on paper', p.info.main, p.background.paper],
  ['success text on paper', p.success.main, p.background.paper],
  ...Object.entries(colors.availability).map(
    ([kind, bg]): [string, string, string] => [`text on an availability cell ${kind}`, p.text.primary, bg],
  ),
];

const controlPairs: [string, string, string][] = [
  ['border of a text field on paper', colors.controlBorder, p.background.paper],
  ['border of a text field on page', colors.controlBorder, p.background.default],
  ['focused field and outlined button on paper', p.primary.main, p.background.paper],
  ['marker of the selected tab on the header', p.secondary.main, p.primary.main],
  ['error border on paper', p.error.main, p.background.paper],
];

describe('luminance', () => {
  it('reads long and short hex colours', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1, 10);
    expect(luminance('#000')).toBe(0);
    expect(luminance('#f00')).toBeCloseTo(0.2126, 10);
    expect(luminance('#808080')).toBeCloseTo(0.2158605, 6);
  });
});

describe('contrast ratio', () => {
  it('follows the WCAG formula', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    // Known value: #767676 on white is the lightest grey that reaches 4.5:1.
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 5);
  });
});

describe('theme reaches WCAG 2.2 AA', () => {
  it.each(textPairs)('%s: at least 4.5:1', (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(TEXT);
  });

  it.each(controlPairs)('%s: at least 3:1', (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(CONTROL);
  });

  it('uses the colours of the guide in its palette', () => {
    expect(p.primary.main).toBe(colors.primary);
    expect(p.text.primary).toBe(colors.text);
    expect(p.background.default).toBe(colors.page);
  });
});

describe('theme holds type and spacing', () => {
  it('spaces in steps of 8 px', () => {
    expect(theme.spacing(1)).toBe(`${SPACING}px`);
    expect(theme.spacing(2)).toBe('16px');
  });

  it('keeps text no smaller than 13 px and buttons in sentence case', () => {
    expect(theme.typography.caption.fontSize).toBe('0.8125rem');
    expect(theme.typography.button.textTransform).toBe('none');
  });
});

describe('texts of the components', () => {
  it('are Bulgarian where Material UI has English ones', () => {
    const texts = [
      theme.components?.MuiAutocomplete?.defaultProps?.noOptionsText,
      theme.components?.MuiAutocomplete?.defaultProps?.clearText,
      theme.components?.MuiAutocomplete?.defaultProps?.openText,
      theme.components?.MuiAutocomplete?.defaultProps?.closeText,
      theme.components?.MuiAlert?.defaultProps?.closeText,
    ];
    for (const text of texts) expect(text).toMatch(/^[А-Я][а-я ]+$/);
  });
});
