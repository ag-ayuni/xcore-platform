import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Do not inject raw HTML (XSS risk).',
        },
        {
          selector: "CallExpression[callee.object.name='window'][callee.property.name=/^(alert|confirm|prompt)$/]",
          message: 'Use notify / confirmAction from @/lib/feedback.',
        },
      ],
      'no-eval': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // the pictures of a journey stand beside the texts and moments they use
    files: ['src/pages/journeys/*Scenes.tsx', 'src/pages/journeys/kit.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
);
