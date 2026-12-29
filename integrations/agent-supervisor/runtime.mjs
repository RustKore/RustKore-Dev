import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

// Events originate in the CLI protocol, never in model text or command output.
export class TurnState {
	constructor(provider) {
		this.provider = provider;
		this.state = 'starting';
		this.session = null;
		this.succeeded = false;
	}
	accept(event) {
		if (this.provider === 'codex') {
			if (event.type === 'thread.started') this.session = event.thread_id;
			if (event.type === 'turn.started' && this.session && this.state === 'starting') this.state = 'active';
			if (event.type === 'turn.completed') {
				this.state = 'ended';
				this.succeeded = true;
			}
			if (event.type === 'item.completed' && event.item?.type === 'agent_message') {
				try {
					this.output = JSON.parse(event.item.text);
				} catch {
					/* Only structured output is usable. */
				}
			}
			if (['turn.failed', 'error'].includes(event.type)) {
				this.state = 'ended';
				this.succeeded = false;
			}
		} else {
			if (
				event.type === 'system' &&
				event.subtype === 'hook_response' &&
				event.hook_name === 'UserPromptSubmit' &&
				event.outcome === 'success' &&
				event.session_id &&
				this.state === 'starting'
			) {
				this.session = event.session_id;
				this.state = 'active';
			}
			if (event.type === 'result') {
				this.state = 'ended';
				this.succeeded = event.subtype === 'success' && !event.is_error && event.session_id === this.session;
				this.output = event.structured_output;
			}
		}
		return this.state;
	}
}

export function launch(
	provider,
	cwd,
	prompt,
	onState,
	{ executable = provider, claudeSettings = {}, structuredSubmission = false, schemaPath } = {},
) {
	if (!['codex', 'claude'].includes(provider)) throw new Error('Unsupported provider');
	const hooks = { ...claudeSettings.hooks };
	for (const name of ['UserPromptSubmit', 'Stop']) {
		hooks[name] = [...(hooks[name] || []), { hooks: [{ type: 'command', command: 'node -e "process.exit(0)"' }] }];
	}
	const hook = { ...claudeSettings, hooks };
	const args =
		provider === 'codex'
			? ['exec', '--json', '--sandbox', 'workspace-write', ...(schemaPath ? ['--output-schema', schemaPath] : []), '-']
			: [
					'--print',
					'--output-format',
					'stream-json',
					'--verbose',
					'--include-hook-events',
					'--permission-prompts',
					'none',
					'--disallowedTools',
					'AskUserQuestion',
					'--settings',
					JSON.stringify(hook),
					...(structuredSubmission
						? [
								'--json-schema',
								JSON.stringify({
									type: 'object',
									properties: {
										commitSha: { type: 'string' },
										pullRequestUrl: { type: 'string' },
										summary: { type: 'string' },
									},
									required: ['commitSha', 'pullRequestUrl', 'summary'],
									additionalProperties: false,
								}),
							]
						: []),
				];
	const env = { ...process.env };
	delete env.RUSTKORE_MCP_TOKEN;
	const guardian = fileURLToPath(new URL('./guardian.mjs', import.meta.url));
	const child = spawn(process.execPath, [guardian], { cwd, env, stdio: ['pipe', 'pipe', 'pipe', 'ipc'], windowsHide: true });
	const state = new TurnState(provider);
	const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
	lines.on('line', (line) => {
		try {
			const event = JSON.parse(line);
			const previous = state.state;
			if (state.accept(event) !== previous) onState(state.state);
		} catch {
			/* Ignore non-protocol lines. They cannot establish activity. */
		}
	});
	// Drain diagnostics without exposing model output or secrets.
	child.stderr.resume();
	child.stdin.on('error', () => {});
	child.stdin.end(JSON.stringify({ executable, args, prompt }) + '\n');
	const done = new Promise((resolve) => {
		child.once('error', () => resolve({ code: 1, state: state.state }));
		child.once('close', (code, signal) =>
			resolve({ code: code ?? 1, signal, state: state.state, succeeded: state.succeeded, output: state.output }),
		);
	});
	function stop() {
		if (child.exitCode !== null || child.signalCode !== null) return;
		if (child.connected) child.send({ type: 'stop' }, () => {});
	}
	return { child, done, stop };
}

// The caller must await this before releasing ownership on every exit path.
export async function stopUnsettledRuntime(runner, settled) {
	if (!runner || settled) return;
	runner.stop();
	await runner.done;
}
