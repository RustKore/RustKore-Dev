import tseslint from 'typescript-eslint';

const correctnessRules = {
	'no-debugger': 'error',
	'no-dupe-keys': 'error',
	'no-fallthrough': 'error',
	'no-unreachable': 'error',
	'no-unsafe-finally': 'error',
};

const languageOptions = {
	parser: tseslint.parser,
	parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
};

export default [
	{
		// Worker and Discord integration code: correctness rules plus unused-code checks.
		files: ['src/**/*.ts', 'integrations/**/*.ts'],
		languageOptions,
		plugins: { '@typescript-eslint': tseslint.plugin },
		rules: {
			...correctnessRules,
			'@typescript-eslint/no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
		},
	},
	{
		// Browser scripts, tests and tooling: correctness rules only.
		files: [
			'public/**/*.js',
			'public/**/*.mjs',
			'test/**/*.ts',
			'test/agent-supervisor/**/*.mjs',
			'integrations/agent-supervisor/**/*.mjs',
			'e2e/**/*.ts',
			'scripts/**/*.mjs',
		],
		languageOptions,
		rules: correctnessRules,
	},
];
