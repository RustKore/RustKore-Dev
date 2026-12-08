import tseslint from 'typescript-eslint';

export default [
	{
		files: ['src/**/*.ts'],
		languageOptions: {
			parser: tseslint.parser,
			parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
		},
		plugins: { '@typescript-eslint': tseslint.plugin },
		rules: {
			'no-debugger': 'error',
			'no-dupe-keys': 'error',
			'no-fallthrough': 'error',
			'no-unreachable': 'error',
			'no-unsafe-finally': 'error',
			'@typescript-eslint/no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
		},
	},
];
