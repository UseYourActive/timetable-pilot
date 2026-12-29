import { bgBG } from '@mui/material/locale';
import { createTheme } from '@mui/material/styles';

/**
 * The one theme of the client (docs/design.md). Pages take colours, type and spacing from here and
 * never write a colour, a font size or a pixel distance of their own. The timetable sheet
 * (SheetView) is the exception: it follows the official layout and keeps its fixed styles.
 *
 * Every pair of text and background below is checked against WCAG 2.2 AA in theme.test.ts.
 */
export const colors = {
  /** Dark blue of the header, contained buttons, links and selected rows. */
  primary: '#1f3a68',
  /** Amber of the marker under the selected tab in the header. */
  secondary: '#f2b705',
  error: '#b3261e',
  warning: '#8a5300',
  info: '#0b5cad',
  success: '#1e6b34',
  /** Text. */
  text: '#1b1f24',
  /** Hints, helper texts, counts. */
  textSecondary: '#4b5563',
  /** Behind the cards of a page. */
  page: '#f5f6f8',
  /** Cards, tables, dialogs. */
  paper: '#ffffff',
  /** Head row of a table. */
  tableHead: '#eef1f5',
  /** Lines that only separate (cards, table rows); not a control. */
  divider: '#d0d5dd',
  /** Border of a text field or a select: a control, so at least 3:1 (WCAG 1.4.11). */
  controlBorder: '#6b7280',
  /** Cells of the availability grid of a teacher; the text on them is `text`. */
  availability: { UNAVAILABLE: '#e57373', UNWANTED: '#ffb74d', PREFERRED: '#81c784' },
} as const;

/** Relative luminance of a colour `#rgb` or `#rrggbb` (WCAG 2.2, definition "relative luminance"). */
export function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio of two colours, from 1 to 21 (WCAG 2.2, definition "contrast ratio"). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** One unit of spacing in pixels; `p: 2` is 16 px. */
export const SPACING = 8;

export const FONT_FAMILY = '"Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif';

export const theme = createTheme(
  {
    spacing: SPACING,
    shape: { borderRadius: 4 },
    palette: {
      mode: 'light',
      primary: { main: colors.primary, contrastText: '#ffffff' },
      secondary: { main: colors.secondary, contrastText: colors.text },
      error: { main: colors.error, contrastText: '#ffffff' },
      warning: { main: colors.warning, contrastText: '#ffffff' },
      info: { main: colors.info, contrastText: '#ffffff' },
      success: { main: colors.success, contrastText: '#ffffff' },
      text: { primary: colors.text, secondary: colors.textSecondary },
      background: { default: colors.page, paper: colors.paper },
      divider: colors.divider,
    },
    typography: {
      fontFamily: FONT_FAMILY,
      fontSize: 14,
      htmlFontSize: 16,
      // Page title, section title (the title of a card), small title inside a card.
      h5: { fontSize: '1.375rem', fontWeight: 600, lineHeight: 1.3 },
      h6: { fontSize: '1.125rem', fontWeight: 600, lineHeight: 1.4 },
      subtitle1: { fontSize: '1rem', fontWeight: 600 },
      body1: { fontSize: '1rem', lineHeight: 1.5 },
      body2: { fontSize: '0.875rem', lineHeight: 1.45 },
      caption: { fontSize: '0.8125rem' },
      // Bulgarian words in capitals are hard to read; buttons keep the case of the sentence.
      button: { textTransform: 'none', fontWeight: 600, fontSize: '0.875rem' },
    },
    components: {
      MuiAppBar: { defaultProps: { elevation: 0 } },
      MuiPaper: { defaultProps: { variant: 'outlined' } },
      // An accordion sits inside a card: it is a row with a divider, not a second frame (design D4.1,
      // detector rule nested-cards, #218).
      MuiAccordion: {
        defaultProps: { variant: 'elevation', elevation: 0, square: true },
        styleOverrides: { root: { backgroundColor: 'transparent' } },
      },
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600 } } },
      MuiTextField: { defaultProps: { size: 'small' } },
      MuiFormControl: { defaultProps: { size: 'small' } },
      MuiOutlinedInput: { styleOverrides: { notchedOutline: { borderColor: colors.controlBorder } } },
      MuiTable: { defaultProps: { size: 'small' } },
      MuiTableCell: {
        styleOverrides: { head: { fontWeight: 600, backgroundColor: colors.tableHead } },
      },
      // An Alert is a Paper and would take its outline: a message inside a card is a coloured box, not a
      // second card (design D8.1, detector rule nested-cards, #218).
      MuiAlert: { defaultProps: { variant: 'standard' }, styleOverrides: { root: { border: 'none' } } },
      MuiLink: { defaultProps: { underline: 'always' } },
      // The built-in focus circle of a switch that is off is white on a white card. The ring lies inside the
      // button, because the switch cuts off what is outside of it.
      MuiSwitch: {
        styleOverrides: {
          switchBase: {
            '&.Mui-focusVisible': { outline: `2px solid ${colors.primary}`, outlineOffset: -2 },
          },
        },
      },
    },
  },
  // The texts of the library (buttons, tooltips, empty and loading lists) in Bulgarian.
  bgBG,
  // Later arguments win: "Няма налични опции" of bgBG does not say that the typed text matches nothing.
  { components: { MuiAutocomplete: { defaultProps: { noOptionsText: 'Няма съвпадения' } } } },
);
