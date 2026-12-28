// Linter of the client (#331): typed TypeScript rules, React hooks and accessibility.
// Rules about format and taste are left out; a rule switched off here names its reason.
import js from '@eslint/js';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // Generated from the contracts by `npm run gen`; the only files left out, besides build output.
  { ignores: ['src/api/schema.d.ts', 'src/api/auth.d.ts', 'dist/', 'coverage/', 'reports/', 'playwright-report/', 'test-results/'] },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  reactHooks.configs.flat['recommended-latest'],
  jsxA11y.flatConfigs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    // The buttons of Material UI render a <button>, so the accessibility rules check them as such.
    settings: { 'jsx-a11y': { components: { Button: 'button', IconButton: 'button', ToggleButton: 'button' } } },
    rules: {
      // Not in the recommended set: a button without text or aria-label has no name for a screen reader.
      'jsx-a11y/control-has-associated-label': 'error',
      // Switched off: 15 effects reset their state before they load the next item (the pattern the playbook
      // client-page.md describes). Moving each reset out of its effect changes every page with data; that
      // repair is a ticket of its own, after which the rule is switched on again.
      'react-hooks/set-state-in-effect': 'off',
      // Not off, only adjusted: a parameter that a mock must take and a field left out with `...rest`
      // start with `_` or are rest siblings, which TypeScript already allows.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
  // Switched off for this file only: the rules that need types (no-floating-promises, no-unsafe-* and so on). It is
  // plain JavaScript outside tsconfig.json, so no type information exists for it; all other rules still check it.
  {
    files: ['eslint.config.js'],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
