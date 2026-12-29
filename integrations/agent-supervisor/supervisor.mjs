import { McpError } from './mcp.mjs';

// A single renewal is in flight at a time. Server time and ownership remain authoritative.
export class LeaseSupervisor {
	constructor(client, task, interval, { now = Date.now, random = Math.random, onLost = () => {}, log = () => {} } = {}) {
		if (!task?.id || !task.leaseId || !Number.isFinite(task.leaseUntil) || !(interval > 0)) throw new Error('Invalid lease');
		this.client = client;
		this.task = task;
		this.interval = interval;
		this.now = now;
		this.random = random;
		this.onLost = onLost;
		this.log = log;
		this.active = false;
		this.closed = false;
		this.attempt = 0;
		this.abort = new AbortController();
	}
	start() {
		if (this.closed || this.active) return;
		this.active = true;
		this.watchExpiry();
		this.schedule(0);
	}
	watchExpiry() {
		clearTimeout(this.watchdog);
		this.watchdog = setTimeout(() => this.lose('expiry margin reached'), Math.max(1, this.task.leaseUntil * 1000 - this.now() - 10000));
	}
	schedule(ms) {
		clearTimeout(this.timer);
		if (this.active && !this.closed)
			this.timer = setTimeout(() => {
				this.pending = this.tick();
			}, ms);
	}
	lose(reason) {
		if (this.closed) return;
		this.log('lease_lost', { reason });
		this.active = false;
		clearTimeout(this.timer);
		clearTimeout(this.watchdog);
		this.abort.abort();
		this.onLost(reason);
	}
	async tick() {
		if (!this.active || this.closed) return;
		const remaining = () => this.task.leaseUntil * 1000 - this.now() - 10000;
		if (remaining() <= 0) return this.lose('expiry margin reached');
		try {
			const result = await this.client.call('heartbeat', { taskId: this.task.id, leaseId: this.task.leaseId }, this.abort.signal);
			if (!this.active || this.closed) return;
			if (
				result.id !== this.task.id ||
				!Number.isFinite(result.leaseUntil) ||
				result.leaseUntil * 1000 <= this.now() ||
				result.leaseUntil < this.task.leaseUntil
			)
				return this.lose('invalid lease response');
			this.task.leaseUntil = result.leaseUntil;
			this.watchExpiry();
			this.attempt = 0;
			this.log('heartbeat', { renewed: result.renewed === true, leaseUntil: result.leaseUntil });
			if (result.stopRequested) return this.lose('server requested stop');
			// The cap can be reached before the lease expires. The watchdog
			// enforces the returned deadline even when no further extension is possible.
			this.schedule(Math.max(1, Math.min(this.interval * 750, remaining() / 3)));
		} catch (error) {
			if (!this.active || this.closed) return;
			if (error instanceof McpError && error.definitive) return this.lose('server rejected lease');
			const delay = Math.max(
				(error.retryAfter || 0) * 1000,
				Math.min(30000, 1000 * 2 ** Math.min(this.attempt++, 5)) * (0.75 + this.random() * 0.5),
			);
			this.log('heartbeat_retry', { delayMs: Math.round(delay) });
			if (delay >= remaining()) return this.lose('retry exceeds expiry margin');
			this.schedule(delay);
		}
	}
	async close() {
		this.closed = true;
		this.active = false;
		clearTimeout(this.timer);
		clearTimeout(this.watchdog);
		this.abort.abort();
		await this.pending;
	}
}
