import { groupArchitectureElements } from "./architecture-presentation.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const TYPE_LABELS = Object.freeze({
	softwareSystem: "Software System",
	externalSystem: "External System",
	dataStore: "Data Store",
	container: "Container",
	component: "Component",
	person: "Person",
});

const EDGE_LABELS = Object.freeze({
	"api-supervisor": "calls",
	"navigation-planning": "plans",
	"navigation-progress": "progress",
	"runtime-arbiter": "selects",
	"runtime-gateway": "boundary",
	"runtime-observe": "observes",
	"runtime-protocol": "profile",
	"runtime-transport": "I/O",
	"runtime-scheduler": "budgets",
	"runtime-world": "state",
	"supervisor-runtime": "manages",
	"resource-runtime": "shares",
	"transport-state": "facts",
	"scheduler-arbitration": "intent",
	"policy-state": "facts",
	"policy-scheduler": "work",
	"navigation-policy": "plan",
	"navigation-execution": "step",
	"arbitration-transport": "command",
	"config-runtime-c3": "config",
	"client-server": "protocol",
	"operator-cli": "uses",
	"operator-application": "operates",
	"application-server": "sends",
	"server-application": "observations",
	"server-rustkore": "observations",
	"runtime-config": "files",
	"runtime-diagnostics": "logs",
	"runtime-resources": "views",
	"cli-runtime": "calls",
	"transport-protocol-inbound": "bytes in",
	"protocol-transport-outbound": "bytes out",
});

export const architectureGraphGeometry = Object.freeze({
	outerPadding: 44,
	groupPadding: 24,
	groupHeaderHeight: 30,
	nestedGroupHeaderHeight: 40,
	groupGap: 24,
	columnGap: 70,
	nodeGapX: 132,
	nodeGapY: 38,
	nodeWidthMin: 220,
	nodeWidthMax: 280,
	nodeHeightType: 60,
	nodeHeightBase: 45,
	groupBorder: 1.5,
	groupRadius: 12,
	nodeRadius: 10,
	labelRadius: 4,
	nodeTitleFontSize: 15,
	nodeTitleLineHeight: 18,
	routeClearance: 12,
	groupBorderClearance: 8,
	groupBorderParallelPenalty: 0.45,
	portEscape: 14,
	routeLaneGap: 16,
	turnPenalty: 48,
	reversalPenalty: 280,
	crossingPenalty: 72,
	sharedPathPenalty: 900,
	closeLanePenalty: 12,
	groupInteriorPenalty: 14,
	corridorCenterPenalty: 0.08,
	minimumRouteSegment: 8,
	markerPixels: 9,
	edgeLabelFontSize: 12,
	edgeLabelHeight: 25,
	edgeLabelGap: 8,
});

const G = architectureGraphGeometry;

function estimatedWidth(text, fontSize = 13) {
	let units = 0;
	for (const char of String(text)) {
		if (/[ilI|.,'!:;]/.test(char)) units += 0.3;
		else if (/[mwMW@%&]/.test(char)) units += 0.82;
		else if (/[A-Z0-9]/.test(char)) units += 0.62;
		else if (/\s/.test(char)) units += 0.34;
		else if (char.codePointAt(0) > 0x2fff) units += 0.95;
		else units += 0.54;
	}
	return units * fontSize;
}

function wrapText(value, maxWidth, fontSize = 14) {
	const words = String(value).trim().split(/\s+/).filter(Boolean);
	if (!words.length) return [""];
	const lines = [];
	let line = "";
	for (const word of words) {
		const candidate = line ? `${line} ${word}` : word;
		if (line && estimatedWidth(candidate, fontSize) > maxWidth) {
			lines.push(line);
			line = word;
		} else line = candidate;
		while (estimatedWidth(line, fontSize) > maxWidth && line.length > 1) {
			let split = line.length - 1;
			while (split > 1 && estimatedWidth(line.slice(0, split), fontSize) > maxWidth) split--;
			lines.push(line.slice(0, split));
			line = line.slice(split);
		}
	}
	if (line) lines.push(line);
	return lines;
}

function compactRelationshipLabel(relationship, labelForRelationship) {
	const translated = labelForRelationship?.(relationship);
	if (translated) return translated;
	if (EDGE_LABELS[relationship.id]) return EDGE_LABELS[relationship.id];
	const text = String(relationship.label || relationship.purpose || relationship.meaning || "Related operation").trim().replace(/\s+/g, " ");
	const words = text.split(/[\s.;:]+/).filter(Boolean);
	return words.slice(0, 3).join(" ") || "Related operation";
}

export function initialArchitectureScale(level, fitScale = 1) {
	const preferredScale = level === "C3" ? 1.12 : level === "C2" ? 1.02 : 1.06;
	const minimumReadableScale = 0.78;
	return Math.min(8, Math.max(preferredScale, minimumReadableScale / Math.max(fitScale, 0.01)));
}

function cardMetrics(item, level, options = {}) {
	const titleWidth = estimatedWidth(item.name, G.nodeTitleFontSize) + 40;
	const width = Math.max(G.nodeWidthMin, Math.min(G.nodeWidthMax, Math.ceil(titleWidth / 10) * 10));
	const nameLines = wrapText(item.name, width - 28, G.nodeTitleFontSize);
	const showType = level !== "C3";
	return {
		width,
		height: (showType ? G.nodeHeightType : G.nodeHeightBase) + nameLines.length * G.nodeTitleLineHeight,
		nameLines,
		showType,
		type: options.typeLabel?.(item.type) ?? TYPE_LABELS[item.type] ?? item.type,
	};
}

function groupLayout(elements, level, metrics, options = {}) {
	const groups = groupArchitectureElements(elements, level).map((group) => ({
		...group,
		name: options.groupLabel?.(group) ?? group.name,
		parentName: group.parentId ? options.parentLabel?.(group.parentId, group.parentName) ?? group.parentName : group.parentName,
	}));
	const parentRows = new Map(), parentColumns = new Map();
	const layouts = groups.map((group, groupIndex) => {
		const canonicalC3Group = level === "C3" && group.id !== "other-components" && !group.id.endsWith(":other-components");
		const columns = canonicalC3Group ? 1 : Math.max(1, Math.min(group.columns, group.elements.length));
		const rows = [];
		for (let index = 0; index < group.elements.length; index += columns) rows.push(group.elements.slice(index, index + columns));
		const rowWidths = rows.map((row) => row.reduce((total, item) => total + metrics.get(item.id).width, 0) + Math.max(0, row.length - 1) * G.nodeGapX);
		const rowHeights = rows.map((row) => Math.max(...row.map((item) => metrics.get(item.id).height)));
		const headerHeight = group.parentName ? G.nestedGroupHeaderHeight : G.groupHeaderHeight;
		const inset = G.groupPadding + G.groupBorder / 2;
		const width = Math.max(180, estimatedWidth(group.name, 12) + 12, ...rowWidths) + inset * 2;
		const contentHeight = rowHeights.reduce((total, value) => total + value, 0) + Math.max(0, rows.length - 1) * G.nodeGapY;
		const height = headerHeight + inset + contentHeight + inset;
		let row = group.row ?? groupIndex, column = group.column ?? 0;
		if (level === "C3" && group.parentName) {
			if (!parentRows.has(group.parentId)) parentRows.set(group.parentId, parentRows.size);
			row = parentRows.get(group.parentId);
			column = parentColumns.get(group.parentId) ?? 0;
			parentColumns.set(group.parentId, column + 1);
		} else if (level === "C3") {
			row = 0;
			column = groupIndex;
		}
		return {
			group,
			rows,
			rowWidths,
			rowHeights,
			row,
			column,
			width,
			height,
			headerHeight,
			x: 0,
			y: 0,
		};
	});
	const rowCount = Math.max(1, ...layouts.map((entry) => entry.row + 1));
	const columnCount = Math.max(1, ...layouts.map((entry) => entry.column + 1));
	const rowHeights = Array.from({ length: rowCount }, (_, row) => Math.max(0, ...layouts.filter((entry) => entry.row === row).map((entry) => entry.height)));
	const columnWidths = Array.from({ length: columnCount }, (_, column) => Math.max(0, ...layouts.filter((entry) => entry.column === column).map((entry) => entry.width)));
	const rowOffsets = [], columnOffsets = [];
	let offset = G.outerPadding;
	for (const height of rowHeights) { rowOffsets.push(offset); offset += height + G.groupGap; }
	const contentHeight = Math.max(1, offset - (rowHeights.length ? G.groupGap : 0) - G.outerPadding);
	offset = G.outerPadding;
	for (const width of columnWidths) { columnOffsets.push(offset); offset += width + G.columnGap; }
	const contentWidth = Math.max(1, offset - (columnWidths.length ? G.columnGap : 0) - G.outerPadding);
	for (const entry of layouts) {
		entry.x = columnOffsets[entry.column] + (columnWidths[entry.column] - entry.width) / 2;
		entry.y = rowOffsets[entry.row] + (rowHeights[entry.row] - entry.height) / 2;
		const inset = G.groupPadding + G.groupBorder / 2;
		let y = entry.y + entry.headerHeight + inset;
		entry.group.nodes = [];
		entry.rows.forEach((row, rowIndex) => {
			let x = entry.x + inset + (entry.width - 2 * inset - entry.rowWidths[rowIndex]) / 2;
			row.forEach((item) => {
				const size = metrics.get(item.id);
				const point = { x, y: y + (entry.rowHeights[rowIndex] - size.height) / 2, width: size.width, height: size.height };
				entry.group.nodes.push({ id: item.id, ...point });
				x += size.width + G.nodeGapX;
			});
			y += entry.rowHeights[rowIndex] + G.nodeGapY;
		});
	}
	return {
		width: contentWidth + G.outerPadding * 2,
		height: contentHeight + G.outerPadding * 2,
		groups: layouts.map(({ group, x, y, width, height, headerHeight }) => ({
			id: group.id,
			name: group.name,
			parentName: group.parentName,
			parentId: group.parentId,
			x,
			y,
			width,
			height,
			padding: G.groupPadding,
			headerHeight,
			header: { x: x + G.groupBorder + 7, y: y + G.groupBorder + 3, width: Math.max(1, width - (G.groupBorder + 7) * 2), height: headerHeight },
			nodeIds: group.elements.map((item) => item.id),
		})),
		children: layouts.flatMap((entry) => entry.group.nodes),
	};
}

function makeHeap() {
	const values = [];
	return {
		push(value) {
			values.push(value);
			let index = values.length - 1;
			while (index > 0) {
				const parent = Math.floor((index - 1) / 2);
				if (values[parent].score <= value.score) break;
				values[index] = values[parent];
				index = parent;
			}
			values[index] = value;
		},
		pop() {
			if (!values.length) return null;
			const first = values[0], last = values.pop();
			if (values.length && last) {
				let index = 0;
				while (true) {
					const left = index * 2 + 1, right = left + 1;
					if (left >= values.length) break;
					const child = right < values.length && values[right].score < values[left].score ? right : left;
					if (values[child].score >= last.score) break;
					values[index] = values[child];
					index = child;
				}
				values[index] = last;
			}
			return first;
		},
	};
}

function pointKey(point) { return `${point.x.toFixed(3)}:${point.y.toFixed(3)}`; }

function uniqueCoordinates(values) {
	const result = [];
	for (const value of values.filter(Number.isFinite).sort((a, b) => a - b)) {
		if (!result.length || Math.abs(value - result.at(-1)) > 0.001) result.push(value);
	}
	return result;
}

function pointInsideRect(point, rect) {
	return point.x > rect.x + 0.001 && point.x < rect.x + rect.width - 0.001 && point.y > rect.y + 0.001 && point.y < rect.y + rect.height - 0.001;
}

function segmentIntersectsRect(start, end, rect) {
	if (Math.max(start.x, end.x) <= rect.x || Math.min(start.x, end.x) >= rect.x + rect.width || Math.max(start.y, end.y) <= rect.y || Math.min(start.y, end.y) >= rect.y + rect.height) return false;
	const dx = end.x - start.x, dy = end.y - start.y;
	let enter = 0, leave = 1;
	for (const [origin, delta, min, max] of [[start.x, dx, rect.x, rect.x + rect.width], [start.y, dy, rect.y, rect.y + rect.height]]) {
		if (Math.abs(delta) < 0.0001) {
			if (origin <= min || origin >= max) return false;
			continue;
		}
		let a = (min - origin) / delta, b = (max - origin) / delta;
		if (a > b) [a, b] = [b, a];
		enter = Math.max(enter, a);
		leave = Math.min(leave, b);
		if (leave - enter <= 0.0001) return false;
	}
	const middle = (enter + leave) / 2;
	return pointInsideRect({ x: start.x + dx * middle, y: start.y + dy * middle }, rect);
}

function segmentsIntersect(a, b, c, d) {
	const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
	const abC = cross(a, b, c), abD = cross(a, b, d), cdA = cross(c, d, a), cdB = cross(c, d, b);
	return abC * abD < -0.0001 && cdA * cdB < -0.0001;
}

function segmentOverlapLength(a, b, c, d) {
	if (Math.abs(a.y - b.y) < 0.001 && Math.abs(c.y - d.y) < 0.001 && Math.abs(a.y - c.y) < 0.001) {
		return Math.max(0, Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)));
	}
	if (Math.abs(a.x - b.x) < 0.001 && Math.abs(c.x - d.x) < 0.001 && Math.abs(a.x - c.x) < 0.001) {
		return Math.max(0, Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)));
	}
	return 0;
}

function groupInteriorLength(start, end, group) {
	if (Math.abs(start.y - end.y) < 0.001) {
		if (start.y <= group.y + G.groupBorder || start.y >= group.y + group.height - G.groupBorder) return 0;
		return Math.max(0, Math.min(Math.max(start.x, end.x), group.x + group.width - G.groupBorder) - Math.max(Math.min(start.x, end.x), group.x + G.groupBorder));
	}
	if (Math.abs(start.x - end.x) < 0.001) {
		if (start.x <= group.x + G.groupBorder || start.x >= group.x + group.width - G.groupBorder) return 0;
		return Math.max(0, Math.min(Math.max(start.y, end.y), group.y + group.height - G.groupBorder) - Math.max(Math.min(start.y, end.y), group.y + G.groupBorder));
	}
	return 0;
}

function interstitialCorridorCost(start, end, groups) {
	const vertical = Math.abs(start.x - end.x) < 0.001;
	const horizontal = Math.abs(start.y - end.y) < 0.001;
	if (!vertical && !horizontal) return 0;
	const corridors = interstitialGroupCorridors(groups, vertical ? "x" : "y");
	let best = 0;
	for (const corridor of corridors) {
		const coordinate = vertical ? start.x : start.y;
		if (coordinate < corridor.start || coordinate > corridor.end) continue;
		const routeStart = vertical ? Math.min(start.y, end.y) : Math.min(start.x, end.x);
		const routeEnd = vertical ? Math.max(start.y, end.y) : Math.max(start.x, end.x);
		const overlap = Math.max(0, Math.min(routeEnd, corridor.overlapEnd) - Math.max(routeStart, corridor.overlapStart));
		if (overlap <= 0) continue;
		best = Math.max(best, Math.abs(coordinate - corridor.center) * overlap * G.corridorCenterPenalty);
	}
	return best;
}

function interstitialGroupCorridors(groups, axis) {
	const horizontal = axis === "x";
	const sorted = [...groups].sort((a, b) => (horizontal ? a.x - b.x : a.y - b.y));
	const corridors = [];
	for (let firstIndex = 0; firstIndex < sorted.length; firstIndex++) for (let secondIndex = firstIndex + 1; secondIndex < sorted.length; secondIndex++) {
		const first = sorted[firstIndex], second = sorted[secondIndex];
		const firstEnd = horizontal ? first.x + first.width : first.y + first.height;
		const secondStart = horizontal ? second.x : second.y;
		if (secondStart - firstEnd < G.groupBorderClearance * 2) continue;
		const overlapStart = horizontal ? Math.max(first.y, second.y) : Math.max(first.x, second.x);
		const overlapEnd = horizontal ? Math.min(first.y + first.height, second.y + second.height) : Math.min(first.x + first.width, second.x + second.width);
		if (overlapEnd <= overlapStart) continue;
		const blocked = sorted.some((other, index) => {
			if (index === firstIndex || index === secondIndex) return false;
			const otherStart = horizontal ? other.x : other.y;
			const otherEnd = otherStart + (horizontal ? other.width : other.height);
			const blocksCorridor = otherStart < secondStart - G.groupBorderClearance && otherEnd > firstEnd + G.groupBorderClearance;
			const overlapsProjection = horizontal
				? Math.min(other.y + other.height, overlapEnd) > Math.max(other.y, overlapStart)
				: Math.min(other.x + other.width, overlapEnd) > Math.max(other.x, overlapStart);
			return blocksCorridor && overlapsProjection;
		});
		if (blocked) continue;
		corridors.push({
			start: firstEnd + G.groupBorderClearance,
			end: secondStart - G.groupBorderClearance,
			center: (firstEnd + secondStart) / 2,
			overlapStart,
			overlapEnd,
		});
	}
	return corridors;
}

function routeSegmentCost(start, end, previousSegments, groups = [], endpointGroupIds = new Set()) {
	let cost = 0;
	for (const [a, b] of previousSegments) {
		const overlap = segmentOverlapLength(start, end, a, b);
		if (overlap > 0.5) {
			cost += G.sharedPathPenalty + overlap * 32;
			continue;
		}
		if (segmentsIntersect(start, end, a, b)) {
			cost += G.crossingPenalty;
			continue;
		}
		const horizontal = Math.abs(start.y - end.y) < 0.001 && Math.abs(a.y - b.y) < 0.001;
		const vertical = Math.abs(start.x - end.x) < 0.001 && Math.abs(a.x - b.x) < 0.001;
		if (horizontal && Math.max(Math.min(start.x, end.x), Math.min(a.x, b.x)) < Math.min(Math.max(start.x, end.x), Math.max(a.x, b.x))) {
			const gap = Math.abs(start.y - a.y);
			if (gap < G.routeLaneGap) cost += (G.routeLaneGap - gap) * G.closeLanePenalty;
		}
		if (vertical && Math.max(Math.min(start.y, end.y), Math.min(a.y, b.y)) < Math.min(Math.max(start.y, end.y), Math.max(a.y, b.y))) {
			const gap = Math.abs(start.x - a.x);
			if (gap < G.routeLaneGap) cost += (G.routeLaneGap - gap) * G.closeLanePenalty;
		}
	}
	for (const group of groups) {
		const interior = groupInteriorLength(start, end, group);
		if (interior > 0) {
			const endpointAllowance = endpointGroupIds.size === 1 && endpointGroupIds.has(group.id)
				? Infinity
				: endpointGroupIds.has(group.id) ? G.groupPadding + G.groupBorderClearance : 0;
			cost += Math.max(0, interior - endpointAllowance) * G.groupInteriorPenalty;
		}
		if (Math.abs(start.y - end.y) < 0.001) {
			const overlap = Math.max(0, Math.min(Math.max(start.x, end.x), group.x + group.width) - Math.max(Math.min(start.x, end.x), group.x));
			const gap = Math.min(Math.abs(start.y - group.y), Math.abs(start.y - (group.y + group.height)));
			if (overlap > 0 && gap < G.groupBorderClearance) cost += (G.groupBorderClearance - gap) * overlap * G.groupBorderParallelPenalty;
		}
		if (Math.abs(start.x - end.x) < 0.001) {
			const overlap = Math.max(0, Math.min(Math.max(start.y, end.y), group.y + group.height) - Math.max(Math.min(start.y, end.y), group.y));
			const gap = Math.min(Math.abs(start.x - group.x), Math.abs(start.x - (group.x + group.width)));
			if (overlap > 0 && gap < G.groupBorderClearance) cost += (G.groupBorderClearance - gap) * overlap * G.groupBorderParallelPenalty;
		}
	}
	cost += interstitialCorridorCost(start, end, groups);
	return cost;
}

function corridorCoordinates(groups, axis, limit) {
	const coordinates = [];
	for (const corridor of interstitialGroupCorridors(groups, axis)) {
		for (const offset of [0, -G.routeLaneGap, G.routeLaneGap, -G.routeLaneGap * 2, G.routeLaneGap * 2]) {
			const coordinate = corridor.center + offset;
			if (coordinate >= corridor.start && coordinate <= corridor.end && coordinate >= 0 && coordinate <= limit) coordinates.push(coordinate);
		}
	}
	return coordinates;
}

function routeOrthogonal(start, end, obstacles, bounds, previousSegments, groups, endpointGroupIds) {
	const laneCoordinates = previousSegments.flatMap(([a, b]) => {
		if (Math.abs(a.y - b.y) < 0.001) return [a.y - G.routeLaneGap, a.y + G.routeLaneGap];
		if (Math.abs(a.x - b.x) < 0.001) return [a.x - G.routeLaneGap, a.x + G.routeLaneGap];
		return [];
	});
	const xs = uniqueCoordinates([
		0, bounds.width, start.x, end.x,
		...corridorCoordinates(groups, "x", bounds.width),
		...obstacles.flatMap((rect) => [Math.max(0, rect.x), Math.min(bounds.width, rect.x + rect.width)]),
		...groups.flatMap((group) => [group.x - G.groupBorderClearance, group.x + G.groupBorderClearance, group.x + group.width - G.groupBorderClearance, group.x + group.width + G.groupBorderClearance]),
		...previousSegments.flatMap(([a, b]) => Math.abs(a.x - b.x) < 0.001 ? [a.x - G.routeLaneGap, a.x + G.routeLaneGap] : []),
	]);
	const ys = uniqueCoordinates([
		0, bounds.height, start.y, end.y,
		...corridorCoordinates(groups, "y", bounds.height),
		...obstacles.flatMap((rect) => [Math.max(0, rect.y), Math.min(bounds.height, rect.y + rect.height)]),
		...groups.flatMap((group) => [group.y - G.groupBorderClearance, group.y + G.groupBorderClearance, group.y + group.height - G.groupBorderClearance, group.y + group.height + G.groupBorderClearance]),
		...laneCoordinates,
	]);
	const xIndex = new Map(xs.map((x, index) => [x.toFixed(3), index]));
	const yIndex = new Map(ys.map((y, index) => [y.toFixed(3), index]));
	const columns = xs.length, rows = ys.length, count = columns * rows;
	const startCell = yIndex.get(start.y.toFixed(3)) * columns + xIndex.get(start.x.toFixed(3));
	const endCell = yIndex.get(end.y.toFixed(3)) * columns + xIndex.get(end.x.toFixed(3));
	const startState = startCell * 5 + 4;
	const costs = new Float64Array(count * 5).fill(Infinity), previous = new Int32Array(count * 5).fill(-1), heap = makeHeap();
	costs[startState] = 0;
	const pointFor = (cell) => ({ x: xs[cell % columns], y: ys[Math.floor(cell / columns)] });
	const endPoint = pointFor(endCell);
	const heuristic = (cell) => { const point = pointFor(cell); return Math.abs(point.x - endPoint.x) + Math.abs(point.y - endPoint.y); };
	heap.push({ state: startState, score: heuristic(startCell) });
	let found = -1;
	while (true) {
		const current = heap.pop();
		if (!current) break;
		const cell = Math.floor(current.state / 5), direction = current.state % 5;
		if (cell === endCell) { found = current.state; break; }
		const x = cell % columns, y = Math.floor(cell / columns), point = pointFor(cell);
		const neighbors = [];
		if (x + 1 < columns) neighbors.push({ cell: cell + 1, direction: 0 });
		if (y + 1 < rows) neighbors.push({ cell: cell + columns, direction: 1 });
		if (x > 0) neighbors.push({ cell: cell - 1, direction: 2 });
		if (y > 0) neighbors.push({ cell: cell - columns, direction: 3 });
		for (const next of neighbors) {
			const nextPoint = pointFor(next.cell);
			if (obstacles.some((rect) => segmentIntersectsRect(point, nextPoint, rect))) continue;
			const nextState = next.cell * 5 + next.direction;
			const distance = Math.hypot(nextPoint.x - point.x, nextPoint.y - point.y);
			const reverse = direction < 4 && (direction + 2) % 4 === next.direction;
			const turn = direction < 4 && direction !== next.direction ? G.turnPenalty + (reverse ? G.reversalPenalty : 0) : 0;
			const nextCost = costs[current.state] + distance + turn + routeSegmentCost(point, nextPoint, previousSegments, groups, endpointGroupIds);
			if (nextCost >= costs[nextState]) continue;
			costs[nextState] = nextCost;
			previous[nextState] = current.state;
			heap.push({ state: nextState, score: nextCost + heuristic(next.cell) });
		}
	}
	if (found < 0) return [];
	const path = [];
	for (let cursor = found; cursor >= 0; cursor = previous[cursor]) {
		path.push(pointFor(Math.floor(cursor / 5)));
		if (cursor === startState) break;
	}
	const candidates = [simplifyPoints(path.reverse())];
	const addCandidate = (points) => {
		const candidate = simplifyPoints(points);
		if (candidate.length < 2 || obstacles.some((rect) => pathIntersectsRect(candidate, rect))) return;
		candidates.push(candidate);
	};
	addCandidate([start, { x: start.x, y: end.y }, end]);
	addCandidate([start, { x: end.x, y: start.y }, end]);
	for (const x of xs) {
		if (Math.abs(x - start.x) < 0.001 || Math.abs(x - end.x) < 0.001) continue;
		addCandidate([start, { x, y: start.y }, { x, y: end.y }, end]);
	}
	for (const y of ys) {
		if (Math.abs(y - start.y) < 0.001 || Math.abs(y - end.y) < 0.001) continue;
		addCandidate([start, { x: start.x, y }, { x: end.x, y }, end]);
	}
	const score = (points) => {
		const segments = routeSegments(points);
		const distance = segments.reduce((total, [a, b]) => total + Math.hypot(b.x - a.x, b.y - a.y), 0);
		return distance + Math.max(0, points.length - 2) * G.turnPenalty + segments.reduce((total, [a, b]) => total + routeSegmentCost(a, b, previousSegments, groups, endpointGroupIds), 0);
	};
	return candidates.sort((a, b) => score(a) - score(b))[0];
}

function sideForPair(source, target) {
	const dx = target.x + target.width / 2 - (source.x + source.width / 2);
	const dy = target.y + target.height / 2 - (source.y + source.height / 2);
	const sameRow = Math.abs(dy) <= Math.max(source.height, target.height) / 2 + 20;
	if (sameRow || Math.abs(dx) > Math.abs(dy) * 1.25) return dx >= 0 ? "right" : "left";
	return dy >= 0 ? "bottom" : "top";
}

function oppositeSide(side) {
	return ({ right: "left", left: "right", bottom: "top", top: "bottom" })[side];
}

function anchorFor(node, side, ids, relationId) {
	const index = Math.max(0, ids.indexOf(relationId));
	const ratio = (index + 1) / ((ids.length || 1) + 1);
	if (side === "left") return { x: node.x, y: node.y + node.height * ratio, side };
	if (side === "right") return { x: node.x + node.width, y: node.y + node.height * ratio, side };
	if (side === "top") return { x: node.x + node.width * ratio, y: node.y, side };
	return { x: node.x + node.width * ratio, y: node.y + node.height, side };
}

function escapePoint(anchor) {
	const amount = G.portEscape;
	if (anchor.side === "left") return { x: anchor.x - amount, y: anchor.y };
	if (anchor.side === "right") return { x: anchor.x + amount, y: anchor.y };
	if (anchor.side === "top") return { x: anchor.x, y: anchor.y - amount };
	return { x: anchor.x, y: anchor.y + amount };
}

function choosePortSides(source, target, sourceId, targetId, preferred, nodePositions, headers) {
	const sides = ["right", "bottom", "left", "top"];
	const sourceOrder = [preferred, ...sides.filter((side) => side !== preferred)];
	const targetPreferred = oppositeSide(preferred), targetOrder = [targetPreferred, ...sides.filter((side) => side !== targetPreferred)];
	const isBlocked = (node, side, excluded) => {
		const point = escapePoint(anchorFor(node, side, ["candidate"], "candidate"));
		for (const [id, other] of nodePositions) {
			if (id === excluded) continue;
			if (point.x >= other.x - G.routeClearance && point.x <= other.x + other.width + G.routeClearance && point.y >= other.y - G.routeClearance && point.y <= other.y + other.height + G.routeClearance) return true;
		}
		return headers.some((header) => point.x >= header.x && point.x <= header.x + header.width && point.y >= header.y && point.y <= header.y + header.height);
	};
	let best = { sourceSide: preferred, targetSide: targetPreferred, score: Infinity };
	for (let si = 0; si < sourceOrder.length; si++) for (let ti = 0; ti < targetOrder.length; ti++) {
		const sourceSide = sourceOrder[si], targetSide = targetOrder[ti];
		const score = si * 24 + ti * 18 + (isBlocked(source, sourceSide, sourceId) ? 1000 : 0) + (isBlocked(target, targetSide, targetId) ? 1000 : 0) + (targetSide !== oppositeSide(sourceSide) ? 12 : 0);
		if (score < best.score) best = { sourceSide, targetSide, score };
	}
	return best;
}

function assignPorts(elements, nodePositions, relationships, headers) {
	const endpoints = [];
	for (const relationship of relationships) {
		const source = nodePositions.get(relationship.fromId), target = nodePositions.get(relationship.toId);
		if (!source || !target) continue;
		const preferred = sideForPair(source, target);
		const { sourceSide, targetSide } = choosePortSides(source, target, relationship.fromId, relationship.toId, preferred, nodePositions, headers);
		endpoints.push({ relationship, source, target, sourceSide, targetSide });
	}
	const portGroups = new Map();
	for (const entry of endpoints) for (const [id, side] of [[entry.relationship.fromId, entry.sourceSide], [entry.relationship.toId, entry.targetSide]]) {
		const key = `${id}:${side}`;
		if (!portGroups.has(key)) portGroups.set(key, []);
		portGroups.get(key).push(entry.relationship.id);
	}
	for (const ids of portGroups.values()) ids.sort((a, b) => String(a).localeCompare(String(b), "en"));
	for (const entry of endpoints) {
		entry.sourceAnchor = anchorFor(entry.source, entry.sourceSide, portGroups.get(`${entry.relationship.fromId}:${entry.sourceSide}`), entry.relationship.id);
		entry.targetAnchor = anchorFor(entry.target, entry.targetSide, portGroups.get(`${entry.relationship.toId}:${entry.targetSide}`), entry.relationship.id);
		const sourceAxis = ["left", "right"].includes(entry.sourceSide) ? "y" : "x";
		const targetAxis = ["left", "right"].includes(entry.targetSide) ? "y" : "x";
		if (sourceAxis === targetAxis && Math.abs(entry.sourceAnchor[sourceAxis] - entry.targetAnchor[targetAxis]) < G.minimumRouteSegment) {
			const sourceRange = sourceAxis === "x" ? [entry.source.x + G.routeClearance, entry.source.x + entry.source.width - G.routeClearance] : [entry.source.y + G.routeClearance, entry.source.y + entry.source.height - G.routeClearance];
			const targetRange = targetAxis === "x" ? [entry.target.x + G.routeClearance, entry.target.x + entry.target.width - G.routeClearance] : [entry.target.y + G.routeClearance, entry.target.y + entry.target.height - G.routeClearance];
			const occupied = (id, side, coordinate) => endpoints.some((other) => other.relationship.id !== entry.relationship.id && (
				(other.relationship.fromId === id && other.sourceSide === side && other.sourceAnchor && Math.abs(other.sourceAnchor[sourceAxis] - coordinate) < G.minimumRouteSegment)
				|| (other.relationship.toId === id && other.targetSide === side && other.targetAnchor && Math.abs(other.targetAnchor[sourceAxis] - coordinate) < G.minimumRouteSegment)
			));
			const targetCoordinate = entry.targetAnchor[targetAxis], sourceCoordinate = entry.sourceAnchor[sourceAxis];
			if (targetCoordinate >= sourceRange[0] && targetCoordinate <= sourceRange[1] && !occupied(entry.relationship.fromId, entry.sourceSide, targetCoordinate)) entry.sourceAnchor[sourceAxis] = targetCoordinate;
			else if (sourceCoordinate >= targetRange[0] && sourceCoordinate <= targetRange[1] && !occupied(entry.relationship.toId, entry.targetSide, sourceCoordinate)) entry.targetAnchor[targetAxis] = sourceCoordinate;
		}
		entry.sourceEscape = escapePoint(entry.sourceAnchor);
		entry.targetEscape = escapePoint(entry.targetAnchor);
	}
	return endpoints;
}

function simplifyPoints(points) {
	const result = [];
	for (const point of points) {
		if (!point || (result.length && Math.hypot(point.x - result.at(-1).x, point.y - result.at(-1).y) < 0.001)) continue;
		result.push(point);
		while (result.length >= 3) {
			const a = result.at(-3), b = result.at(-2), c = result.at(-1);
			const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
			if (Math.abs(cross) < 0.001) result.splice(result.length - 2, 1);
			else break;
		}
	}
	return result;
}

function routeIsClear(points, obstacles, sourceId, targetId) {
	return routeSegments(points).every(([a, b]) => !obstacles.some((rect) => rect.elementId !== sourceId && rect.elementId !== targetId && segmentIntersectsRect(a, b, rect)));
}

function removeShortDoglegs(points, obstacles, sourceId, targetId) {
	let result = [...points];
	if (result.length > 4) {
		const start = result[1], end = result[2], after = result[3];
		if (Math.hypot(end.x - start.x, end.y - start.y) < G.minimumRouteSegment) {
			const candidate = result.map((point) => ({ ...point }));
			const vertical = Math.abs(start.x - end.x) < 0.001 && Math.abs(start.y - end.y) >= 0.001;
			const horizontal = Math.abs(start.y - end.y) < 0.001 && Math.abs(start.x - end.x) >= 0.001;
			if (vertical && Math.abs(result[0].y - start.y) < 0.001 && Math.abs(end.y - after.y) < 0.001) {
				candidate[2].y = start.y;
				candidate[3].y = start.y;
			} else if (horizontal && Math.abs(result[0].x - start.x) < 0.001 && Math.abs(end.x - after.x) < 0.001) {
				candidate[2].x = start.x;
				candidate[3].x = start.x;
			}
			const simplified = simplifyPoints(candidate);
			if (simplified.length < result.length && routeIsClear(simplified, obstacles, sourceId, targetId)) result = simplified;
		}
	}
	for (let index = 2; index + 2 < result.length; index++) {
		const start = result[index], end = result[index + 1];
		if (Math.hypot(end.x - start.x, end.y - start.y) >= G.minimumRouteSegment) continue;
		const before = result[index - 1], after = result[index + 2];
		const verticalShort = Math.abs(start.x - end.x) < 0.001 && Math.abs(start.y - end.y) >= 0.001;
		const horizontalShort = Math.abs(start.y - end.y) < 0.001 && Math.abs(start.x - end.x) >= 0.001;
		const candidate = result.map((point) => ({ ...point }));
		if (verticalShort && Math.abs(before.y - start.y) < 0.001 && Math.abs(end.y - after.y) < 0.001 && Math.abs(result[index - 2].x - before.x) < 0.001) {
			candidate[index - 1].y = end.y;
			candidate[index].y = end.y;
		} else if (horizontalShort && Math.abs(before.x - start.x) < 0.001 && Math.abs(end.x - after.x) < 0.001 && Math.abs(result[index - 2].y - before.y) < 0.001) {
			candidate[index - 1].x = end.x;
			candidate[index].x = end.x;
		} else continue;
		const simplified = simplifyPoints(candidate);
		if (routeIsClear(simplified, obstacles, sourceId, targetId)) result = simplified;
	}
	return result;
}

function alignTargetPortWithLane(points, entry, entries, obstacles) {
	if (points.length < 5 || !["left", "right"].includes(entry.targetSide)) return points;
	const lane = points.at(-3), bend = points.at(-2), target = points.at(-1), beforeLane = points.at(-4);
	if (Math.abs(lane.x - bend.x) > 0.001 || Math.abs(lane.y - bend.y) >= G.minimumRouteSegment || Math.abs(beforeLane.y - lane.y) > 0.001 || Math.abs(bend.y - target.y) > 0.001) return points;
	const coordinate = lane.y;
	const low = entry.target.y + G.routeClearance, high = entry.target.y + entry.target.height - G.routeClearance;
	if (coordinate < low || coordinate > high) return points;
	const occupied = entries.some((other) => other.relationship.id !== entry.relationship.id && (
		(other.relationship.fromId === entry.relationship.toId && other.sourceSide === entry.targetSide && other.sourceAnchor && Math.abs(other.sourceAnchor.y - coordinate) < G.minimumRouteSegment)
		|| (other.relationship.toId === entry.relationship.toId && other.targetSide === entry.targetSide && other.targetAnchor && Math.abs(other.targetAnchor.y - coordinate) < G.minimumRouteSegment)
	));
	if (occupied) return points;
	entry.targetAnchor.y = coordinate;
	entry.targetEscape = escapePoint(entry.targetAnchor);
	const adjusted = simplifyPoints([...points.slice(0, -2), entry.targetAnchor]);
	return routeIsClear(adjusted, obstacles, entry.relationship.fromId, entry.relationship.toId) ? adjusted : points;
}

function routeCrossesGroupInterior(points, groups, sourceGroupId, targetGroupId) {
	if (sourceGroupId && sourceGroupId === targetGroupId) return false;
	const endpointGroupIds = new Set([sourceGroupId, targetGroupId].filter(Boolean));
	return routeSegments(points).some(([start, end]) => groups.some((group) => {
		const interior = groupInteriorLength(start, end, group);
		const allowance = endpointGroupIds.size === 1 && endpointGroupIds.has(group.id)
			? Infinity
			: endpointGroupIds.has(group.id) ? G.groupPadding + G.routeClearance + G.portEscape : 0;
		return interior > allowance + 0.001;
	}));
}

function routeCrossesUnrelatedGroupInterior(points, groups, sourceGroupId, targetGroupId) {
	const endpointGroupIds = new Set([sourceGroupId, targetGroupId].filter(Boolean));
	return routeSegments(points).some(([start, end]) => groups.some((group) => !endpointGroupIds.has(group.id) && groupInteriorLength(start, end, group) > 0.001));
}

function pointsForEntry(entry, obstacles, bounds, previousSegments) {
	const directObstacles = obstacles.filter((rect) => rect.elementId !== entry.relationship.fromId && rect.elementId !== entry.relationship.toId);
	const aligned = Math.abs(entry.sourceAnchor.x - entry.targetAnchor.x) < 0.001 || Math.abs(entry.sourceAnchor.y - entry.targetAnchor.y) < 0.001;
	const direct = [entry.sourceAnchor, entry.targetAnchor];
	if (aligned && !directObstacles.some((rect) => segmentIntersectsRect(entry.sourceAnchor, entry.targetAnchor, rect))
		&& !routeCrossesGroupInterior(direct, bounds.groups ?? [], entry.sourceGroupId, entry.targetGroupId)) return direct;
	const orthogonalObstacles = obstacles;
	const endpointGroupIds = new Set([entry.sourceGroupId, entry.targetGroupId].filter(Boolean));
	const middle = routeOrthogonal(entry.sourceEscape, entry.targetEscape, orthogonalObstacles, bounds, previousSegments, bounds.groups ?? [], endpointGroupIds);
	if (!middle.length) throw new Error(`No clear path exists for relationship ${entry.relationship.id}`);
	const points = simplifyPoints([entry.sourceAnchor, entry.sourceEscape, ...middle, entry.targetEscape, entry.targetAnchor]);
	return removeShortDoglegs(points, obstacles, entry.relationship.fromId, entry.relationship.toId);
}

function elementGroupMap(groups) {
	const map = new Map();
	for (const group of groups) for (const id of group.nodeIds ?? []) map.set(id, group);
	return map;
}

function groupsOverlapOnAxis(a, b, axis) {
	return axis === "x"
		? Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y)
		: Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x);
}

function groupCorridor(groups, group, axis, direction) {
	const horizontal = axis === "x";
	const groupStart = horizontal ? group.x : group.y;
	const groupEnd = groupStart + (horizontal ? group.width : group.height);
	const candidates = groups.filter((other) => other.id !== group.id && groupsOverlapOnAxis(group, other, axis)).map((other) => {
		const otherStart = horizontal ? other.x : other.y;
		const otherEnd = otherStart + (horizontal ? other.width : other.height);
		if (direction === "right" || direction === "down") return { other, start: otherEnd, end: groupStart, gap: groupStart - otherEnd };
		return { other, start: groupEnd, end: otherStart, gap: otherStart - groupEnd };
	}).filter((candidate) => candidate.gap >= G.groupBorderClearance * 2)
		.sort((a, b) => b.gap === a.gap ? Math.abs(a.gap) - Math.abs(b.gap) : a.gap - b.gap);
	if (candidates.length) return (candidates[0].start + candidates[0].end) / 2;
	return direction === "right" || direction === "down"
		? groupStart - G.groupBorderClearance - G.routeLaneGap / 2
		: groupEnd + G.groupBorderClearance + G.routeLaneGap / 2;
}

function sharedSourceBundles(layout, entries, obstacles) {
	const groupsByNode = elementGroupMap(layout.groups ?? []), bySourceAndStyle = new Map();
	for (const entry of entries) {
		// Stage changes relationship meaning, not its visual style. Routes from the
		// same origin can share a trunk when their relationship kind is the same.
		const key = `${entry.relationship.fromId}\u0000${entry.relationship.kind}`;
		if (!bySourceAndStyle.has(key)) bySourceAndStyle.set(key, []);
		bySourceAndStyle.get(key).push(entry);
	}
	const result = new Map();
	for (const candidates of bySourceAndStyle.values()) {
		const source = candidates[0]?.source, sourceGroup = groupsByNode.get(candidates[0]?.relationship.fromId);
		if (!source || !sourceGroup) continue;
		const eligible = candidates.filter((entry) => {
			const targetGroup = groupsByNode.get(entry.relationship.toId);
			const direct = Math.abs(entry.sourceAnchor.x - entry.targetAnchor.x) < 0.001 || Math.abs(entry.sourceAnchor.y - entry.targetAnchor.y) < 0.001;
			const directObstacles = obstacles.filter((rect) => rect.elementId !== entry.relationship.fromId && rect.elementId !== entry.relationship.toId);
			const straightAndClear = direct && !directObstacles.some((rect) => segmentIntersectsRect(entry.sourceAnchor, entry.targetAnchor, rect))
				&& !routeCrossesGroupInterior([entry.sourceAnchor, entry.targetAnchor], layout.groups ?? [], sourceGroup.id, targetGroup?.id);
			return targetGroup && targetGroup.id !== sourceGroup.id && !straightAndClear;
		});
		const distinctTargets = new Set(eligible.map((entry) => entry.relationship.toId));
		if (eligible.length < 3 || distinctTargets.size !== eligible.length
			|| new Set(eligible.map((entry) => groupsByNode.get(entry.relationship.toId).id)).size < 2) continue;
		const targetCenters = eligible.map((entry) => ({
			x: entry.target.x + entry.target.width / 2,
			y: entry.target.y + entry.target.height / 2,
		}));
		const sourceCenter = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
		const allRight = targetCenters.every((target) => target.x > sourceCenter.x);
		const allLeft = targetCenters.every((target) => target.x < sourceCenter.x);
		const avgDx = targetCenters.reduce((sum, target) => sum + Math.abs(target.x - sourceCenter.x), 0) / targetCenters.length;
		const avgDy = targetCenters.reduce((sum, target) => sum + Math.abs(target.y - sourceCenter.y), 0) / targetCenters.length;
		const direction = allRight && avgDx >= avgDy * 0.55 ? "right" : allLeft && avgDx >= avgDy * 0.55 ? "left" : null;
		if (!direction) continue;
		const sourceLane = groupCorridor(layout.groups, sourceGroup, "x", direction === "right" ? "left" : "right");
		const busY = Math.max(...layout.groups.map((group) => group.y + group.height)) + G.groupBorderClearance + G.routeLaneGap;
		if (busY > layout.height - G.outerPadding / 3) continue;
		const bundleId = `source-bundle:${eligible[0].relationship.fromId}:${eligible[0].relationship.kind}:${direction}`;
		const sourceAnchor = direction === "right"
			? { x: source.x + source.width, y: source.y + source.height / 2, side: "right" }
			: { x: source.x, y: source.y + source.height / 2, side: "left" };
		const sourceEscape = escapePoint(sourceAnchor);
		const entriesWithRoutes = eligible.map((entry) => {
			const targetGroup = groupsByNode.get(entry.relationship.toId);
			const targetLane = groupCorridor(layout.groups, targetGroup, "x", direction);
			const targetSide = direction === "right" ? "left" : "right";
			const targetAnchor = entry.targetSide === targetSide ? entry.targetAnchor : anchorFor(entry.target, targetSide, [entry.relationship.id], entry.relationship.id);
			const targetEscape = escapePoint(targetAnchor);
			const targetY = targetAnchor.y;
			const points = simplifyPoints([
				sourceAnchor,
				sourceEscape,
				{ x: sourceLane, y: sourceAnchor.y },
				{ x: sourceLane, y: busY },
				{ x: targetLane, y: busY },
				{ x: targetLane, y: targetY },
				targetEscape,
				targetAnchor,
			]);
			return { entry, points, targetAnchor, targetEscape, targetLane, targetGroup };
		});
		const invalidRoutes = entriesWithRoutes.filter(({ entry, points }) => !routeIsClear(points, obstacles, entry.relationship.fromId, entry.relationship.toId)
			|| routeCrossesUnrelatedGroupInterior(points, layout.groups ?? [], sourceGroup.id, groupsByNode.get(entry.relationship.toId)?.id));
		if (invalidRoutes.length) {
			continue;
		}
		for (const route of entriesWithRoutes) {
			const { entry, points, targetAnchor, targetEscape, targetLane, targetGroup } = route;
			entry.sourceSide = sourceAnchor.side;
			entry.sourceAnchor = sourceAnchor;
			entry.sourceEscape = sourceEscape;
			entry.targetSide = direction === "right" ? "left" : "right";
			entry.targetAnchor = targetAnchor;
			entry.targetEscape = targetEscape;
			entry.bundleId = bundleId;
			entry.bundleSourceId = entry.relationship.fromId;
			entry.bundleTargetGroupId = targetGroup.id;
			entry.bundleTargetLane = targetLane;
			result.set(entry.relationship.id, { points, bundleId });
		}
		const participantIds = new Set(eligible.map((entry) => entry.relationship.id));
		for (const entry of candidates) {
			if (participantIds.has(entry.relationship.id)) continue;
			const isAlignedAndClear = (Math.abs(entry.sourceAnchor.x - entry.targetAnchor.x) < 0.001 || Math.abs(entry.sourceAnchor.y - entry.targetAnchor.y) < 0.001)
				&& !obstacles.some((rect) => rect.elementId !== entry.relationship.fromId && rect.elementId !== entry.relationship.toId && segmentIntersectsRect(entry.sourceAnchor, entry.targetAnchor, rect))
				&& !routeCrossesGroupInterior([entry.sourceAnchor, entry.targetAnchor], layout.groups ?? [], sourceGroup.id, groupsByNode.get(entry.relationship.toId)?.id);
			const sharesBundlePort = Math.abs(entry.sourceAnchor.x - sourceAnchor.x) < 0.001 && Math.abs(entry.sourceAnchor.y - sourceAnchor.y) < 0.001;
			if (!isAlignedAndClear || !sharesBundlePort) continue;
			entry.bundleId = bundleId;
			entry.bundleSourceId = entry.relationship.fromId;
			result.set(entry.relationship.id, { points: [entry.sourceAnchor, entry.targetAnchor], bundleId });
		}
	}
	return result;
}

function buildBundleGeometry(edges) {
	const byBundleId = new Map();
	for (const edge of edges) {
		if (!edge.bundleId) continue;
		if (!byBundleId.has(edge.bundleId)) byBundleId.set(edge.bundleId, []);
		byBundleId.get(edge.bundleId).push(edge);
	}
	const bundles = [];
	for (const [id, bundleEdges] of byBundleId) {
		const lines = new Map();
		for (const edge of bundleEdges) for (const [a, b] of routeSegments(edge.points)) {
			const horizontal = Math.abs(a.y - b.y) < 0.001;
			const coordinate = horizontal ? a.y : a.x;
			const key = `${horizontal ? "h" : "v"}:${coordinate.toFixed(3)}`;
			if (!lines.has(key)) lines.set(key, { horizontal, coordinate, intervals: [], coordinates: new Set() });
			const line = lines.get(key), start = horizontal ? a.x : a.y, end = horizontal ? b.x : b.y;
			line.intervals.push({ edgeId: edge.id, low: Math.min(start, end), high: Math.max(start, end) });
			line.coordinates.add(start);
			line.coordinates.add(end);
		}
		const sharedSegments = [];
		const sharedSegmentOwners = [];
		for (const line of lines.values()) {
			const coordinates = [...line.coordinates].sort((a, b) => a - b), sharedIntervals = [];
			let previousOwnerSegment = null;
			for (let index = 0; index + 1 < coordinates.length; index++) {
				const low = coordinates[index], high = coordinates[index + 1], middle = (low + high) / 2;
				const relationshipIds = [...new Set(line.intervals.filter((interval) => middle > interval.low - 0.001 && middle < interval.high + 0.001).map((interval) => interval.edgeId))].sort();
				if (relationshipIds.length < 2) { previousOwnerSegment = null; continue; }
				const point = (value) => line.horizontal ? { x: value, y: line.coordinate } : { x: line.coordinate, y: value };
				if (previousOwnerSegment && previousOwnerSegment.relationshipIds.join("\u0000") === relationshipIds.join("\u0000") && Math.abs((line.horizontal ? previousOwnerSegment.points[1].x : previousOwnerSegment.points[1].y) - low) < 0.001) {
					previousOwnerSegment.points[1] = point(high);
				} else {
					previousOwnerSegment = { points: [point(low), point(high)], relationshipIds };
					sharedSegmentOwners.push(previousOwnerSegment);
				}
				const previous = sharedIntervals.at(-1);
				if (previous && Math.abs(previous.high - low) < 0.001) previous.high = high;
				else sharedIntervals.push({ low, high });
			}
			const point = (value) => line.horizontal ? { x: value, y: line.coordinate } : { x: line.coordinate, y: value };
			for (const interval of sharedIntervals) sharedSegments.push([point(interval.low), point(interval.high)]);
		}
		for (const edge of bundleEdges) {
			const renderSegments = [];
			let run = [];
			const flush = () => { if (run.length > 1) renderSegments.push(run); run = []; };
			for (const [a, b] of routeSegments(edge.points)) {
				const horizontal = Math.abs(a.y - b.y) < 0.001;
				const coordinate = horizontal ? a.y : a.x;
				const line = lines.get(`${horizontal ? "h" : "v"}:${coordinate.toFixed(3)}`);
				const start = horizontal ? a.x : a.y, end = horizontal ? b.x : b.y, low = Math.min(start, end), high = Math.max(start, end);
				const cuts = [...new Set([low, high, ...line.coordinates].filter((value) => value >= low - 0.001 && value <= high + 0.001))].sort((left, right) => left - right);
				for (let index = 0; index + 1 < cuts.length; index++) {
					const atomLow = cuts[index], atomHigh = cuts[index + 1], middle = (atomLow + atomHigh) / 2;
					const ownerCount = new Set(line.intervals.filter((interval) => middle > interval.low - 0.001 && middle < interval.high + 0.001).map((interval) => interval.edgeId)).size;
					if (ownerCount > 1) { flush(); continue; }
					const point = (value) => horizontal ? { x: value, y: coordinate } : { x: coordinate, y: value };
					const from = point(end >= start ? atomLow : atomHigh), to = point(end >= start ? atomHigh : atomLow);
					if (run.length && Math.hypot(run.at(-1).x - from.x, run.at(-1).y - from.y) < 0.001) run.push(to);
					else { flush(); run = [from, to]; }
				}
			}
			flush();
			edge.renderSegments = renderSegments;
			edge.labelPoints = renderSegments.reduce((best, points) => {
				const length = (candidate) => routeSegments(candidate).reduce((sum, [from, to]) => sum + Math.hypot(to.x - from.x, to.y - from.y), 0);
				return length(points) > length(best) ? points : best;
			}, renderSegments[0] ?? edge.points);
		}
		const first = bundleEdges[0];
		const stages = new Set(bundleEdges.map((edge) => edge.rel.stage ?? ""));
		bundles.push({
			id,
			sourceId: first.bundleSourceId,
			targetIds: [...new Set(bundleEdges.map((edge) => edge.rel.toId))],
			relationshipIds: bundleEdges.map((edge) => edge.id),
			kind: first.rel.kind,
			stage: stages.size === 1 ? first.rel.stage ?? "" : "mixed",
			sharedSegments,
			sharedSegmentOwners,
		});
	}
	return bundles;
}

function rectsOverlap(a, b) {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function rectIntersectsGroupBorder(rect, group, border = 4) {
	const outer = { x: group.x, y: group.y, width: group.width, height: group.height };
	if (!rectsOverlap(rect, outer)) return false;
	const inner = { x: group.x + border, y: group.y + border, width: group.width - border * 2, height: group.height - border * 2 };
	return !(
		rect.x >= inner.x && rect.y >= inner.y && rect.x + rect.width <= inner.x + inner.width && rect.y + rect.height <= inner.y + inner.height
	);
}

function routeSegments(points) {
	return points.slice(1).map((point, index) => [points[index], point]).filter(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) > 0.001);
}

function pathIntersectsRect(points, rect) {
	return routeSegments(points).some(([a, b]) => segmentIntersectsRect(a, b, rect));
}

function findLabelPosition(points, label, nodes, usedLabels, bounds, headers, groups, allPaths, routeIndex) {
	const width = Math.ceil(estimatedWidth(label, G.edgeLabelFontSize) + 20), height = G.edgeLabelHeight;
	const candidates = [];
	for (const [a, b] of routeSegments(points)) {
		const length = Math.hypot(b.x - a.x, b.y - a.y);
		const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
		const slotLength = horizontal ? width : height;
		if (length < Math.min(slotLength + G.edgeLabelGap, 54)) continue;
		const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
		const dx = b.x - a.x, dy = b.y - a.y, norm = Math.max(1, Math.hypot(dx, dy));
		const normal = { x: -dy / norm, y: dx / norm };
		for (const offset of [0, G.edgeLabelHeight / 2 + G.edgeLabelGap, -(G.edgeLabelHeight / 2 + G.edgeLabelGap)]) {
			const x = center.x + normal.x * offset, y = center.y + normal.y * offset;
			candidates.push({ x: x - width / 2, y: y - height / 2, width, height, text: label, attach: center });
		}
	}
	candidates.sort((a, b) => {
		const distanceA = Math.hypot(a.x + a.width / 2 - a.attach.x, a.y + a.height / 2 - a.attach.y);
		const distanceB = Math.hypot(b.x + b.width / 2 - b.attach.x, b.y + b.height / 2 - b.attach.y);
		return distanceA - distanceB;
	});
	for (const rect of candidates) {
		const available = rect.x >= G.outerPadding / 2 && rect.y >= G.outerPadding / 2 && rect.x + rect.width <= bounds.width - G.outerPadding / 2 && rect.y + rect.height <= bounds.height - G.outerPadding / 2
			&& !nodes.some((node) => rectsOverlap(rect, node))
			&& !headers.some((header) => rectsOverlap(rect, header))
			&& !groups.some((group) => rectIntersectsGroupBorder(rect, group))
			&& !usedLabels.some((other) => rectsOverlap(rect, other))
			&& !allPaths.some((path, index) => index !== routeIndex && pathIntersectsRect(path, rect));
		if (available) return rect;
	}
	return null;
}

function createRoutes(layout, elements, relationships, options = {}) {
	if (!relationships.length) return [];
	const nodePositions = new Map(layout.children.map((node) => [node.id, node]));
	const headers = layout.groups.map((group) => ({ ...group.header, id: group.id }));
	const entries = assignPorts(elements, nodePositions, relationships, headers);
	const groupsByNode = elementGroupMap(layout.groups);
	for (const entry of entries) {
		entry.sourceGroupId = groupsByNode.get(entry.relationship.fromId)?.id;
		entry.targetGroupId = groupsByNode.get(entry.relationship.toId)?.id;
	}
	const obstacles = [
		...layout.children.map((node) => ({ x: node.x - G.routeClearance, y: node.y - G.routeClearance, width: node.width + G.routeClearance * 2, height: node.height + G.routeClearance * 2, elementId: node.id })),
		...headers.map((header) => ({ x: header.x - 2, y: header.y - 2, width: header.width + 4, height: header.height + 4, groupId: header.id })),
	];
	const routingBounds = { ...layout, groups: layout.groups };
	const bundledRoutes = sharedSourceBundles(layout, entries, obstacles);
	const routedSegments = [];
	const registeredBundleSegments = new Set();
	for (const { points, bundleId } of bundledRoutes.values()) for (const [a, b] of routeSegments(points)) {
		const key = `${bundleId}:${a.x.toFixed(3)},${a.y.toFixed(3)}:${b.x.toFixed(3)},${b.y.toFixed(3)}`;
		if (registeredBundleSegments.has(key)) continue;
		registeredBundleSegments.add(key);
		routedSegments.push([a, b]);
	}
	const routingOrder = [...entries].sort((a, b) => {
		const center = (node) => ({ x: node.x + node.width / 2, y: node.y + node.height / 2 });
		const aSource = center(a.source), aTarget = center(a.target), bSource = center(b.source), bTarget = center(b.target);
		const aDistance = Math.abs(aSource.x - aTarget.x) + Math.abs(aSource.y - aTarget.y);
		const bDistance = Math.abs(bSource.x - bTarget.x) + Math.abs(bSource.y - bTarget.y);
		return aDistance - bDistance || String(a.relationship.id).localeCompare(String(b.relationship.id), "en");
	});
	const routed = routingOrder.map((entry) => {
		const bundle = bundledRoutes.get(entry.relationship.id);
		const points = bundle?.points ?? alignTargetPortWithLane(pointsForEntry(entry, obstacles, routingBounds, routedSegments), entry, entries, obstacles);
		if (!bundle) routedSegments.push(...routeSegments(points));
		return {
			id: entry.relationship.id,
			points,
			bundleId: bundle?.bundleId ?? null,
			bundleSourceId: bundle ? entry.bundleSourceId : null,
			sourceAnchor: entry.sourceAnchor,
			targetAnchor: entry.targetAnchor,
			rel: entry.relationship,
			label: compactRelationshipLabel(entry.relationship, options.relationshipEdgeLabel),
			sources: [entry.relationship.fromId],
			targets: [entry.relationship.toId],
			sections: [{ startPoint: points[0], bendPoints: points.slice(1, -1), endPoint: points.at(-1) }],
		};
	});
	const bundles = buildBundleGeometry(routed);
	const allPaths = routed.map((edge) => edge.points), usedLabels = [];
	const labeledRoutes = routed.map((edge, routeIndex) => {
		const label = findLabelPosition(edge.labelPoints ?? edge.points, edge.label, layout.children, usedLabels, layout, headers, layout.groups, allPaths, routeIndex);
		if (label) usedLabels.push(label);
		return { ...edge, labels: label ? [{ id: `${edge.id}-label`, ...label }] : [] };
	});
	const relationshipOrder = new Map(relationships.map((relationship, index) => [relationship.id, index]));
	return {
		edges: labeledRoutes.sort((a, b) => relationshipOrder.get(a.id) - relationshipOrder.get(b.id)),
		bundles,
	};
}

export async function layoutArchitectureGraph(elements, relationships, options = {}) {
	const level = options.level ?? elements[0]?.level ?? "C3";
	const metrics = new Map(elements.map((item) => [item.id, cardMetrics(item, level, options)]));
	const layout = groupLayout(elements, level, metrics, options);
	const routes = createRoutes(layout, elements, relationships, options);
	layout.edges = routes.edges;
	layout.bundles = routes.bundles;
	return { layout, metrics, elements, relationships, presentationGroups: layout.groups };
}

function svgElement(tag, attrs = {}, text = "") {
	const node = document.createElementNS(SVG_NS, tag);
	for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
	if (text) node.textContent = text;
	return node;
}

function svgPath(points) {
	return points.map((point, index) => `${index ? "L" : "M"}${point.x} ${point.y}`).join(" ");
}

function svgSegmentsPath(segments) {
	return segments.map(([start, end]) => `M${start.x} ${start.y} L${end.x} ${end.y}`).join(" ");
}

function addMarker(defs, id, color) {
	const marker = svgElement("marker", {
		id,
		viewBox: "0 0 10 10",
		refX: "10",
		refY: "5",
		markerWidth: String(G.markerPixels),
		markerHeight: String(G.markerPixels),
		markerUnits: "userSpaceOnUse",
		orient: "auto",
	});
	marker.append(svgElement("path", { d: "M0 0 L10 5 L0 10Z", fill: color }));
	defs.append(marker);
}

export function updateArchitectureMarkerScale(svg, effectiveScale) {
	const scale = Math.max(0.1, Number(effectiveScale) || 1);
	const markerSize = G.markerPixels / scale;
	svg?.setAttribute?.("data-effective-scale", String(scale));
	for (const marker of svg?.querySelectorAll?.("marker[markerUnits='userSpaceOnUse']") ?? []) {
		marker.setAttribute("markerWidth", String(markerSize));
		marker.setAttribute("markerHeight", String(markerSize));
	}
	return markerSize;
}

function addWrappedText(group, lines, x, firstY, lineHeight, className, maxWidth) {
	lines.forEach((line, index) => {
		const attrs = { x, y: firstY + index * lineHeight, class: className };
		const measured = estimatedWidth(line, G.nodeTitleFontSize);
		if (measured > maxWidth) {
			attrs.textLength = maxWidth;
			attrs.lengthAdjust = "spacingAndGlyphs";
		}
		group.append(svgElement("text", attrs, line));
	});
}

export function renderArchitectureGraph(root, model, options = {}) {
	const { layout, metrics, elements, relationships } = model;
	const typeLabel = options.typeLabel ?? ((type) => TYPE_LABELS[type] ?? type);
	const stateLabel = options.implementationLabel ?? ((value) => String(value || "unknown").replaceAll("_", " "));
	const selectedId = options.selectedId ?? null;
	const selectedRelationshipId = options.selectedRelationshipId ?? null;
	const selectedNeighbors = options.neighbors ?? new Set();
	const matchingIds = options.matchingIds ?? new Set();
	const visibleRelationshipSet = new Set(options.visibleRelations ?? relationships);
	const relationshipById = new Map(relationships.map((rel, index) => [rel.id || `relationship-${index + 1}`, rel]));
	const nodeById = new Map(elements.map((item) => [item.id, item]));
	const svg = svgElement("svg", {
		class: "diagram-svg",
		viewBox: `0 0 ${layout.width || 1} ${layout.height || 1}`,
		preserveAspectRatio: "xMidYMid meet",
		role: "group",
		"aria-label": options.diagramAriaLabel?.() ?? `${options.levelLabel ?? "Architecture"} diagram. ${options.scopeLabel ? `${options.scopeLabel}. ` : ""}Relationship direction shows the stated meaning, not implementation sequence.`,
	});
	svg.append(svgElement("title", {}, options.diagramTitle?.() ?? `${options.levelLabel ?? "Architecture"} diagram`));
	svg.append(svgElement("desc", {}, options.diagramDescription?.() ?? "Architecture elements are grouped by responsibility. Directed lines show the stated relationship meaning."));
	const defs = svgElement("defs");
	addMarker(defs, "architecture-arrow-structural", "#b09a89");
	addMarker(defs, "architecture-arrow-operational", "#91b8e5");
	addMarker(defs, "architecture-arrow-other", "#d4ad6f");
	svg.append(defs);
	const nodePositions = new Map((layout.children ?? []).map((node) => [node.id, node]));
	const groupLayer = svgElement("g", { class: "architecture-container-groups", "aria-hidden": "true" });
	for (const group of model.presentationGroups ?? layout.groups ?? []) {
		groupLayer.append(svgElement("rect", { x: group.x, y: group.y, width: group.width, height: group.height, rx: G.groupRadius, class: "architecture-container-group" }));
	}
	svg.append(groupLayer);

	const edgeGroup = svgElement("g", { class: "architecture-edges" });
	for (const bundle of layout.bundles ?? []) {
		if (!bundle.sharedSegments.length || !bundle.relationshipIds.some((id) => visibleRelationshipSet.has(relationshipById.get(id)))) continue;
		const from = nodeById.get(bundle.sourceId);
		const sharedPaths = bundle.sharedSegmentOwners?.length
			? bundle.sharedSegmentOwners
			: bundle.sharedSegments.map((points) => ({ points, relationshipIds: bundle.relationshipIds }));
		for (const sharedPath of sharedPaths) {
			const relationshipIds = sharedPath.relationshipIds.filter((id) => visibleRelationshipSet.has(relationshipById.get(id)));
			if (!relationshipIds.length) continue;
			const targets = [...new Set(relationshipIds.map((id) => relationshipById.get(id)?.toId).filter(Boolean))].map((id) => nodeById.get(id)).filter(Boolean);
			const related = Boolean(selectedId && (selectedId === bundle.sourceId || relationshipIds.some((id) => {
				const relationship = relationshipById.get(id);
				return relationship?.fromId === selectedId || relationship?.toId === selectedId;
			})));
			const edgeClass = bundle.kind === "structural" ? "structural" : bundle.kind === "operational" ? "operational" : "other";
			const path = svgElement("path", {
				d: svgPath(sharedPath.points),
				class: "architecture-edge architecture-edge-bundle",
				"data-kind": bundle.kind,
				"data-stage": bundle.stage,
				"data-bundle-id": bundle.id,
				"data-source-id": bundle.sourceId,
				"data-relationship-ids": relationshipIds.join(" "),
				"data-related": String(related),
			});
			path.append(svgElement("title", {}, options.sharedRouteTitle?.(from, targets) ?? `${from?.name ?? bundle.sourceId} outgoing route segment shared by ${targets.map((item) => item.name).join(", ")}.`));
			edgeGroup.append(path);
		}
	}
	for (const edge of layout.edges ?? []) {
		const rel = relationshipById.get(edge.id);
		if (!rel || !visibleRelationshipSet.has(rel)) continue;
		const from = nodeById.get(rel.fromId), to = nodeById.get(rel.toId);
		const isRelated = rel.fromId === selectedId || rel.toId === selectedId;
		const edgeClass = rel.kind === "structural" ? "structural" : rel.kind === "operational" ? "operational" : "other";
		const meaning = rel.meaning || rel.purpose || "Relationship";
		const renderSegments = edge.bundleId ? edge.renderSegments ?? [] : [edge.points];
		const relationshipId = rel.id ?? edge.id;
		const relationshipGroup = svgElement("g", {
			class: "architecture-relationship",
			role: "button",
			tabindex: "0",
			"data-relationship-id": relationshipId,
			"data-selected": String(selectedRelationshipId === relationshipId),
			"aria-pressed": String(selectedRelationshipId === relationshipId),
			"aria-label": options.relationshipAriaLabel?.(rel, from, to, meaning)
				?? options.relationshipTitle?.(rel, from, to, meaning)
				?? `${from?.name ?? rel.fromId} → ${to?.name ?? rel.toId}. ${meaning}. Select to inspect this relationship.`,
		});
		for (const [segmentIndex, points] of renderSegments.entries()) {
			const reachesTarget = points.length > 1 && Math.hypot(points.at(-1).x - edge.targetAnchor.x, points.at(-1).y - edge.targetAnchor.y) < 0.001;
			for (let index = 1; index < points.length; index++) {
				const start = points[index - 1], end = points[index], horizontal = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
				const width = horizontal ? Math.max(12, Math.abs(end.x - start.x)) : 12;
				const height = horizontal ? 12 : Math.max(12, Math.abs(end.y - start.y));
				relationshipGroup.append(svgElement("rect", {
					x: horizontal ? Math.min(start.x, end.x) : (start.x + end.x) / 2 - width / 2,
					y: horizontal ? (start.y + end.y) / 2 - height / 2 : Math.min(start.y, end.y),
					width,
					height,
					class: "architecture-edge-hit",
					"data-relationship-id": relationshipId,
					"aria-hidden": "true",
				}));
			}
			const attrs = {
				d: svgPath(points),
				class: "architecture-edge",
				"data-kind": rel.kind,
				"data-stage": rel.stage ?? "",
				"data-relationship-id": relationshipId,
				"data-bundle-id": edge.bundleId ?? "",
				"data-render-segment": segmentIndex,
				"data-related": String(isRelated),
			};
			if (reachesTarget) attrs["marker-end"] = `url(#architecture-arrow-${edgeClass})`;
			const path = svgElement("path", attrs);
			path.append(svgElement("title", {}, options.relationshipTitle?.(rel, from, to, meaning) ?? `${from?.name ?? rel.fromId} → ${to?.name ?? rel.toId}. ${meaning}. Direction expresses this relationship's meaning; it does not define build order.`));
			relationshipGroup.append(path);
		}
		for (const label of edge.labels ?? []) {
			const text = options.relationshipEdgeLabel?.(rel) || label.text || edge.label;
			const centerX = label.x + label.width / 2, centerY = label.y + label.height / 2;
			const labelGroup = svgElement("g", { class: "architecture-edge-caption", "data-relationship-id": relationshipId, "data-related": String(isRelated) });
			if (label.attach && Math.hypot(centerX - label.attach.x, centerY - label.attach.y) > 1) {
				const dx = label.attach.x - centerX, dy = label.attach.y - centerY, scale = Math.min((label.width / 2) / Math.max(1, Math.abs(dx)), (label.height / 2) / Math.max(1, Math.abs(dy)));
				const start = { x: centerX + dx * scale, y: centerY + dy * scale };
				labelGroup.append(svgElement("path", { d: `M${start.x} ${start.y} L${label.attach.x} ${label.attach.y}`, class: "architecture-edge-label-pointer", "aria-hidden": "true" }));
			}
			labelGroup.append(svgElement("rect", { x: label.x, y: label.y, width: label.width, height: label.height, rx: G.labelRadius, "fill-opacity": "1", class: "architecture-edge-label-bg", "aria-hidden": "true" }));
			labelGroup.append(svgElement("text", { x: centerX, y: centerY + 4, class: "architecture-edge-label", "text-anchor": "middle" }, text));
			labelGroup.append(svgElement("title", {}, options.relationshipTitle?.(rel, from, to, rel.meaning || rel.purpose || text) ?? `${from?.name ?? rel.fromId} → ${to?.name ?? rel.toId}. ${rel.meaning || rel.purpose || text}`));
			relationshipGroup.append(labelGroup);
		}
		relationshipGroup.addEventListener("click", () => options.onSelectRelationship?.(relationshipId));
		relationshipGroup.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				options.onSelectRelationship?.(relationshipId);
			}
		});
		edgeGroup.append(relationshipGroup);
	}
	svg.append(edgeGroup);

	const captionLayer = svgElement("g", { class: "architecture-container-captions", "aria-hidden": "true" });
	for (const group of model.presentationGroups ?? layout.groups ?? []) {
		const header = group.header ?? { x: group.x + 6, y: group.y + 4, width: group.width - 12, height: group.headerHeight ?? 28 };
		captionLayer.append(svgElement("rect", { x: header.x, y: header.y, width: header.width, height: header.height, rx: 3, class: "architecture-container-header" }));
		if (group.parentName) captionLayer.append(svgElement("text", { x: group.x + 16, y: group.y + 17, class: "architecture-container-parent" }, group.parentName));
		const captionY = group.y + (group.parentName ? 34 : 21);
		const caption = svgElement("text", { x: group.x + 16, y: captionY, class: "architecture-container-name" }, group.name);
		caption.append(svgElement("title", {}, group.parentName ? `${group.parentName} · ${group.name}` : group.name));
		captionLayer.append(caption);
	}
	svg.append(captionLayer);

	const nodeGroup = svgElement("g", { class: "architecture-nodes" });
	for (const item of elements) {
		const point = nodePositions.get(item.id), size = metrics.get(item.id);
		if (!point || !size) continue;
		const selected = item.id === selectedId, related = selectedNeighbors.has(item.id), matched = matchingIds.has(item.id);
		const group = svgElement("g", {
			class: "architecture-node",
			role: "button",
			tabindex: "0",
			"data-element-id": item.id,
			"data-type": item.type,
			"data-selected": String(selected),
			"data-related": String(related),
			"data-search-match": String(matched),
			"aria-pressed": String(selected),
			"aria-label": options.nodeAriaLabel?.(item, typeLabel(item.type), item.definitionState, stateLabel(item.implementationState)) ?? `${item.name}, ${typeLabel(item.type)}, definition ${item.definitionState}, implementation ${item.implementationState}. Select to inspect details.`,
		});
		group.append(svgElement("rect", { x: point.x, y: point.y, width: size.width, height: size.height, rx: G.nodeRadius, class: "architecture-node-box" }));
		if (size.showType) group.append(svgElement("text", { x: point.x + 16, y: point.y + 19, class: "architecture-node-type" }, size.type.toUpperCase()));
		const badge = item.decisionIds?.length ? options.decisionBadge?.(item.decisionIds.length) ?? `${item.decisionIds.length} ADR` : "";
		if (badge) {
			group.append(svgElement("rect", { x: point.x + size.width - 52, y: point.y + 8, width: 40, height: 17, rx: 3, class: "node-badge" }));
			group.append(svgElement("text", { x: point.x + size.width - 32, y: point.y + 20, class: "node-badge-text", "text-anchor": "middle" }, badge));
		}
		addWrappedText(group, size.nameLines, point.x + 14, point.y + (size.showType ? 39 : 34), G.nodeTitleLineHeight, "architecture-node-name", size.width - 28);
		const stateText = stateLabel(item.implementationState);
		group.append(svgElement("text", { x: point.x + 16, y: point.y + size.height - 10, class: "architecture-node-state" }, stateText));
		group.append(svgElement("title", {}, options.nodeTitle?.(item, typeLabel(item.type), item.definitionState, stateText) ?? `${item.name}. ${typeLabel(item.type)}. Definition: ${item.definitionState}. Implementation: ${stateText}.`));
		group.addEventListener("mouseenter", () => options.onHover?.(item.id, true));
		group.addEventListener("mouseleave", () => options.onHover?.(item.id, false));
		group.addEventListener("click", () => options.onSelect?.(item.id));
		group.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				options.onSelect?.(item.id);
			} else if (event.key.startsWith("Arrow")) options.onNavigate?.(item.id, event.key);
		});
		nodeGroup.append(group);
	}
	svg.append(nodeGroup);
	root.replaceChildren(svg);
	return { svg, nodePositions, bounds: { x: 0, y: 0, width: layout.width || 1, height: layout.height || 1 } };
}

function rectOverlaps(a, b) { return rectsOverlap(a, b); }

function svgDescendants(root) {
	return Array.from(root?.children ?? []).flatMap((child) => [child, ...svgDescendants(child)]);
}

function parseRenderedSubpaths(value) {
	const matches = [...String(value ?? "").matchAll(/([ML])\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)];
	const paths = [];
	for (const [, command, x, y] of matches) {
		const point = { x: Number(x), y: Number(y) };
		if (command === "M" || !paths.length) paths.push([point]);
		else paths.at(-1).push(point);
	}
	return paths;
}

export function inspectRenderedArchitectureGeometry(model, svg, effectiveScale = 1) {
	const elements = svgDescendants(svg), paths = elements.filter((element) => element.getAttribute("class") === "architecture-edge");
	const pathById = new Map();
	for (const path of paths) {
		const id = path.getAttribute("data-relationship-id");
		if (!pathById.has(id)) pathById.set(id, []);
		pathById.get(id).push(path);
	}
	const relationshipById = new Map(model.relationships.map((relationship) => [relationship.id, relationship]));
	const pathOrthogonalityErrors = [], renderedEndpointErrors = [], markerKindErrors = [], missingRenderedEdges = [], missingRenderedBundles = [], bundleSegmentErrors = [];
	for (const route of model.layout.edges ?? []) {
		const routePaths = pathById.get(route.id) ?? [];
		if (!routePaths.length) { missingRenderedEdges.push(route.id); continue; }
		const relationship = relationshipById.get(route.id);
		const expectedMarkerKind = relationship?.kind === "structural" ? "structural" : relationship?.kind === "operational" ? "operational" : "other";
		const expectedRuns = route.bundleId ? route.renderSegments ?? [] : [route.points];
		if (routePaths.length !== expectedRuns.length) renderedEndpointErrors.push(route.id);
		let hasTargetMarker = false;
		for (let pathIndex = 0; pathIndex < routePaths.length; pathIndex++) {
			const path = routePaths[pathIndex], subpaths = parseRenderedSubpaths(path.getAttribute("d"));
			const points = subpaths[0] ?? [], expected = expectedRuns[pathIndex] ?? [];
			if (subpaths.length !== 1 || points.length !== expected.length || points.some((point, index) => Math.hypot(point.x - expected[index].x, point.y - expected[index].y) > 0.001)) renderedEndpointErrors.push(route.id);
			for (let index = 1; index < points.length; index++) if (Math.abs(points[index].x - points[index - 1].x) > 0.001 && Math.abs(points[index].y - points[index - 1].y) > 0.001) pathOrthogonalityErrors.push(route.id);
			const reachesTarget = points.length > 1 && Math.hypot(points.at(-1).x - route.targetAnchor.x, points.at(-1).y - route.targetAnchor.y) < 0.001;
			const marker = path.getAttribute("marker-end");
			if (reachesTarget) {
				hasTargetMarker = true;
				if (marker !== `url(#architecture-arrow-${expectedMarkerKind})`) markerKindErrors.push(route.id);
			} else if (marker) markerKindErrors.push(route.id);
		}
		if (!hasTargetMarker) renderedEndpointErrors.push(route.id);
	}
	const bundlePaths = elements.filter((element) => element.getAttribute("class") === "architecture-edge architecture-edge-bundle");
	const bundlePathById = new Map();
	for (const path of bundlePaths) {
		const id = path.getAttribute("data-bundle-id");
		if (!bundlePathById.has(id)) bundlePathById.set(id, []);
		bundlePathById.get(id).push(path);
	}
	for (const bundle of model.layout.bundles ?? []) {
		const paths = bundlePathById.get(bundle.id) ?? [];
		if (!paths.length) { missingRenderedBundles.push(bundle.id); continue; }
		const bundleRelationshipIds = new Set(bundle.relationshipIds);
		const subpaths = paths.flatMap((path) => {
			if (path.getAttribute("marker-end")) bundleSegmentErrors.push(bundle.id);
			const relationshipIds = path.getAttribute("data-relationship-ids")?.split(" ").filter(Boolean) ?? [];
			if (relationshipIds.length < 2 || relationshipIds.some((id) => !bundleRelationshipIds.has(id))) bundleSegmentErrors.push(bundle.id);
			return parseRenderedSubpaths(path.getAttribute("d"));
		});
		for (const points of subpaths) for (let index = 1; index < points.length; index++) if (Math.abs(points[index].x - points[index - 1].x) > 0.001 && Math.abs(points[index].y - points[index - 1].y) > 0.001) pathOrthogonalityErrors.push(bundle.id);
		const renderedSegments = subpaths.flatMap((points) => routeSegments(points));
		for (const [expectedStart, expectedEnd] of bundle.sharedSegments) {
			const horizontal = Math.abs(expectedStart.y - expectedEnd.y) < 0.001;
			const low = horizontal ? Math.min(expectedStart.x, expectedEnd.x) : Math.min(expectedStart.y, expectedEnd.y);
			const high = horizontal ? Math.max(expectedStart.x, expectedEnd.x) : Math.max(expectedStart.y, expectedEnd.y);
			const intervals = renderedSegments.flatMap(([start, end]) => {
				const sameLine = horizontal
					? Math.abs(start.y - expectedStart.y) < 0.001 && Math.abs(end.y - expectedStart.y) < 0.001
					: Math.abs(start.x - expectedStart.x) < 0.001 && Math.abs(end.x - expectedStart.x) < 0.001;
				if (!sameLine) return [];
				const startValue = horizontal ? start.x : start.y, endValue = horizontal ? end.x : end.y;
				const intervalLow = Math.max(low, Math.min(startValue, endValue)), intervalHigh = Math.min(high, Math.max(startValue, endValue));
				return intervalHigh > intervalLow ? [[intervalLow, intervalHigh]] : [];
			});
			intervals.sort((a, b) => a[0] - b[0]);
			let coveredUntil = low;
			for (const [intervalLow, intervalHigh] of intervals) {
				if (intervalLow > coveredUntil + 0.001) break;
				coveredUntil = Math.max(coveredUntil, intervalHigh);
			}
			const covered = coveredUntil >= high - 0.001;
			if (!covered) bundleSegmentErrors.push(bundle.id);
		}
	}
	const markers = svg?.querySelectorAll?.("marker[markerUnits='userSpaceOnUse']") ?? [];
	const markerScaleErrors = Array.from(markers).filter((marker) => Math.abs(Number(marker.getAttribute("markerWidth")) * effectiveScale - G.markerPixels) > 0.1 || Math.abs(Number(marker.getAttribute("markerHeight")) * effectiveScale - G.markerPixels) > 0.1).map((marker) => marker.getAttribute("id"));
	const layers = Array.from(svg?.children ?? []).map((layer) => layer.getAttribute("class"));
	const layerOrderErrors = layers.indexOf("architecture-container-groups") > layers.indexOf("architecture-edges")
		|| layers.indexOf("architecture-edges") > layers.indexOf("architecture-container-captions")
		|| layers.indexOf("architecture-container-captions") > layers.indexOf("architecture-nodes");
	const captionBackgrounds = elements.filter((element) => element.getAttribute("class") === "architecture-edge-label-bg");
	const opaqueLabelErrors = captionBackgrounds.filter((label) => Number(label.getAttribute("fill-opacity") ?? 1) < 1);
	return {
		missingRenderedEdges,
		missingRenderedBundles,
		bundleSegmentErrors: [...new Set(bundleSegmentErrors)],
		pathOrthogonalityErrors,
		renderedEndpointErrors,
		markerKindErrors,
		markerScaleErrors,
		layerOrderErrors,
		labelBackgroundCount: captionBackgrounds.length,
		opaqueLabelErrors: opaqueLabelErrors.map((label) => label.getAttribute("class")),
		reportedEffectiveScale: Number(svg?.getAttribute?.("data-effective-scale") ?? 0),
	};
}

function geometrySegments(route) {
	return route.points.slice(1).map((point, index) => [route.points[index], point]);
}

export function inspectArchitectureGeometry(model) {
	const nodes = model.layout.children ?? [];
	const groups = model.layout.groups ?? [];
	const groupsByNode = elementGroupMap(groups);
	const nodeRects = new Map(nodes.map((node) => [node.id, { x: node.x, y: node.y, width: node.width, height: node.height }]));
	const overlaps = [], groupPaddingViolations = [], groupHeaderNodeCollisions = [], groupBorderNodeCollisions = [], clippedNodes = [];
	for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (rectOverlaps(nodeRects.get(nodes[i].id), nodeRects.get(nodes[j].id))) overlaps.push([nodes[i].id, nodes[j].id]);
	for (const group of groups) {
		const members = group.nodeIds.map((id) => nodeRects.get(id)).filter(Boolean);
		for (const node of members) {
			const left = node.x - group.x - G.groupBorder / 2;
			const right = group.x + group.width - G.groupBorder / 2 - (node.x + node.width);
			const top = node.y - group.y - group.headerHeight - G.groupBorder / 2;
			const bottom = group.y + group.height - G.groupBorder / 2 - (node.y + node.height);
			if (Math.min(left, right, bottom) + 0.001 < G.groupPadding || top + 0.001 < G.groupPadding) groupPaddingViolations.push(group.id);
			if (rectOverlaps(node, group.header)) groupHeaderNodeCollisions.push(group.id);
			if (node.x < group.x || node.y < group.y || node.x + node.width > group.x + group.width || node.y + node.height > group.y + group.height) groupBorderNodeCollisions.push(group.id);
		}
	}
	for (const node of nodes) if (node.x < 0 || node.y < 0 || node.x + node.width > model.layout.width || node.y + node.height > model.layout.height) clippedNodes.push(node.id);
	const headers = groups.map((group) => group.header);
	const obstacles = [
		...nodes.map((node) => ({ x: node.x, y: node.y, width: node.width, height: node.height, elementId: node.id })),
		...headers.map((header) => ({ ...header, groupHeader: true })),
	];
	const blockedEdges = [], headerCrossings = [], groupInteriorCrossings = [], endpointErrors = [], zeroLengthSegments = [], shortSegments = [], redundantTurns = [], nonOrthogonalSegments = [], labelCollisions = [], labelGroupCollisions = [], labelEdgeCollisions = [], outOfBoundsLabels = [], markerAnchorErrors = [], straightRoutesMissed = [], edgeRoutes = new Map();
	const routes = new Map((model.layout.edges ?? []).map((edge) => [edge.id, edge]));
	for (const relationship of model.relationships) {
		const route = routes.get(relationship.id);
		if (!route) { blockedEdges.push(relationship.id); continue; }
		const points = route.points ?? [];
		const source = nodeRects.get(relationship.fromId), target = nodeRects.get(relationship.toId);
		const segments = geometrySegments(route);
		edgeRoutes.set(relationship.id, segments);
		if (points.length < 2 || Math.hypot(points[0].x - (route.sourceAnchor?.x ?? points[0]?.x ?? 0), points[0].y - (route.sourceAnchor?.y ?? points[0]?.y ?? 0)) > 0.001) endpointErrors.push(relationship.id);
		const start = points[0], end = points.at(-1);
		const inside = (point, rect) => point.x >= rect.x - 0.001 && point.x <= rect.x + rect.width + 0.001 && point.y >= rect.y - 0.001 && point.y <= rect.y + rect.height + 0.001;
		if (!source || !inside(start, source)) endpointErrors.push(relationship.id);
		if (!target || !inside(end, target)) endpointErrors.push(relationship.id);
		if (Math.hypot(end.x - (route.targetAnchor?.x ?? end.x), end.y - (route.targetAnchor?.y ?? end.y)) > 0.001) markerAnchorErrors.push(relationship.id);
		for (const [a, b] of segments) {
			const length = Math.hypot(b.x - a.x, b.y - a.y);
			if (length < 0.001) zeroLengthSegments.push(relationship.id);
			else if (length < G.minimumRouteSegment) shortSegments.push([relationship.id, Math.round(length * 100) / 100]);
			if (Math.abs(b.x - a.x) > 0.001 && Math.abs(b.y - a.y) > 0.001) nonOrthogonalSegments.push([relationship.id, a, b]);
		}
		for (let index = 2; index < points.length; index++) {
			const a = points[index - 2], b = points[index - 1], c = points[index];
			const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
			if (Math.abs(cross) < 0.001) redundantTurns.push(relationship.id);
		}
		for (const obstacle of obstacles) {
			if (obstacle.elementId === relationship.fromId || obstacle.elementId === relationship.toId) continue;
			if (segments.some(([a, b]) => segmentIntersectsRect(a, b, obstacle))) { blockedEdges.push(relationship.id); break; }
		}
		for (const header of headers) if (segments.some(([a, b]) => segmentIntersectsRect(a, b, header))) headerCrossings.push(relationship.id);
		if (routeCrossesUnrelatedGroupInterior(points, groups, groupsByNode.get(relationship.fromId)?.id, groupsByNode.get(relationship.toId)?.id)) groupInteriorCrossings.push(relationship.id);
		const directObstacles = obstacles.filter((obstacle) => obstacle.elementId !== relationship.fromId && obstacle.elementId !== relationship.toId);
		const aligned = start && end && (Math.abs(start.x - end.x) < 0.001 || Math.abs(start.y - end.y) < 0.001);
		if (aligned && !directObstacles.some((rect) => segmentIntersectsRect(start, end, rect)) && points.length !== 2) straightRoutesMissed.push(relationship.id);
		for (const label of route.labels ?? []) {
			const labelRect = { x: label.x, y: label.y, width: label.width, height: label.height };
			for (const node of nodes) if (rectOverlaps(labelRect, nodeRects.get(node.id))) labelCollisions.push([relationship.id, node.id]);
			for (const header of headers) if (rectOverlaps(labelRect, header)) labelGroupCollisions.push([relationship.id, header]);
			for (const group of groups) if (rectIntersectsGroupBorder(labelRect, group)) labelGroupCollisions.push([relationship.id, group.id]);
			if (label.x < 0 || label.y < 0 || label.x + label.width > model.layout.width || label.y + label.height > model.layout.height) outOfBoundsLabels.push(relationship.id);
		}
	}
	for (const relationship of model.relationships) for (const label of routes.get(relationship.id)?.labels ?? []) for (const other of model.relationships) {
		if (other.id === relationship.id) continue;
		for (const [a, b] of edgeRoutes.get(other.id) ?? []) if (segmentIntersectsRect(a, b, label)) labelEdgeCollisions.push([relationship.id, other.id]);
	}
	const labels = [...routes.entries()].flatMap(([edgeId, route]) => (route.labels ?? []).map((label) => ({ edgeId, label })));
	const labelLabelCollisions = [];
	for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) if (rectsOverlap(labels[i].label, labels[j].label)) labelLabelCollisions.push([labels[i].edgeId, labels[j].edgeId]);
	const sharedEdgeSegments = [], bundledEdgeSegments = [];
	const edgeCrossings = [], closeParallelSegments = [];
	for (let i = 0; i < model.relationships.length; i++) for (let j = i + 1; j < model.relationships.length; j++) {
		const first = model.relationships[i], second = model.relationships[j];
		let sharedLength = 0;
		const sharesEndpoint = first.fromId === second.fromId || first.fromId === second.toId || first.toId === second.fromId || first.toId === second.toId;
		let crosses = false;
		for (const [a, b] of edgeRoutes.get(first.id) ?? []) for (const [c, d] of edgeRoutes.get(second.id) ?? []) {
			sharedLength = Math.max(sharedLength, segmentOverlapLength(a, b, c, d));
			if (!sharesEndpoint && segmentsIntersect(a, b, c, d)) crosses = true;
			const horizontal = Math.abs(a.y - b.y) < 0.001 && Math.abs(c.y - d.y) < 0.001;
			const vertical = Math.abs(a.x - b.x) < 0.001 && Math.abs(c.x - d.x) < 0.001;
			const axisOverlap = horizontal
				? Math.max(0, Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)))
				: vertical ? Math.max(0, Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y))) : 0;
			const gap = horizontal ? Math.abs(a.y - c.y) : vertical ? Math.abs(a.x - c.x) : Infinity;
			if (!sharesEndpoint && axisOverlap >= G.minimumRouteSegment * 2 && gap > 0.5 && gap < G.routeLaneGap / 2) closeParallelSegments.push([first.id, second.id, Math.round(gap * 10) / 10]);
		}
		if (crosses) edgeCrossings.push([first.id, second.id]);
		if (sharedLength > 4) {
			const firstBundle = routes.get(first.id)?.bundleId, secondBundle = routes.get(second.id)?.bundleId;
			if (firstBundle && firstBundle === secondBundle) bundledEdgeSegments.push([first.id, second.id, Math.round(sharedLength * 10) / 10]);
			else sharedEdgeSegments.push([first.id, second.id, Math.round(sharedLength * 10) / 10]);
		}
	}
	const result = {
		nodeOverlaps: overlaps,
		groupPaddingViolations: [...new Set(groupPaddingViolations)],
		groupHeaderNodeCollisions: [...new Set(groupHeaderNodeCollisions)],
		groupBorderNodeCollisions: [...new Set(groupBorderNodeCollisions)],
		clippedNodes,
		edgesThroughNodes: [...new Set(blockedEdges)],
		edgesThroughHeaders: [...new Set(headerCrossings)],
		edgesThroughUnrelatedGroups: [...new Set(groupInteriorCrossings)],
		endpointErrors: [...new Set(endpointErrors)],
		markerAnchorErrors: [...new Set(markerAnchorErrors)],
		zeroLengthSegments: [...new Set(zeroLengthSegments)],
		shortSegments,
		nonOrthogonalSegments,
		redundantTurns: [...new Set(redundantTurns)],
		straightRoutesMissed: [...new Set(straightRoutesMissed)],
		labelNodeCollisions: labelCollisions,
		labelLabelCollisions,
		labelEdgeCollisions: [...new Set(labelEdgeCollisions.map((pair) => JSON.stringify(pair)))].map((pair) => JSON.parse(pair)),
		labelGroupCollisions,
		outOfBoundsLabels: [...new Set(outOfBoundsLabels)],
		sharedEdgeSegments,
		bundledEdgeSegments,
		edgeCrossings,
		closeParallelSegments: [...new Map(closeParallelSegments.map((pair) => [JSON.stringify(pair.slice(0, 2)), pair])).values()],
		routesWithManyBends: [...routes.entries()].filter(([, route]) => route.points.length - 2 > 4).map(([id, route]) => [id, route.points.length - 2]),
		unlabeledRelationships: [...routes.entries()].filter(([, route]) => !(route.labels ?? []).length).map(([id]) => id),
	};
	return result;
}

export const architectureGraphOptions = Object.freeze({ algorithm: "canonical responsibility-group layout", routing: "single orthogonal style with aligned straight segments and obstacle-aware lanes" });
