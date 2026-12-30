import myConfig from '@jarsec/eslint-config';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
    globalIgnores(['dist/']),
    {
        extends: [myConfig],
    },
    {
        files: ['**/*.{js,ts}'],
        rules: {
            'unicorn/consistent-class-member-order': 'off',
            'unicorn/no-break-in-nested-loop': 'off',
            'unicorn/prefer-ternary': 'off',
            'unicorn/single-line-block-comment-style': ['error', 'single-line'],
        },
    },
]);
