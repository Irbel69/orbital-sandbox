import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const physicsPurity = 'src/physics must stay pure (see CLAUDE.md)';

export default defineConfig(
  { ignores: ['dist', 'legacy', 'node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
    ],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
  },
  {
    files: ['*.config.{ts,js}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/physics/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: physicsPurity },
            { name: 'react-dom', message: physicsPurity },
            { name: 'three', message: physicsPurity },
          ],
          patterns: [
            { group: ['../sim/*', '../render/*', '../ui/*'], message: physicsPurity },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: physicsPurity },
        { name: 'document', message: physicsPurity },
      ],
    },
  },
);
