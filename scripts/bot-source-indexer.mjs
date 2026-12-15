import ts from 'typescript';

const MAX_SYMBOL_CHARS = 12_000;

function lineNumberAt(offsets, offset) {
	let low = 0;
	let high = offsets.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (offsets[middle] < offset) low = middle + 1;
		else high = middle;
	}
	return Math.max(1, low);
}

function sourceOffsets(content) {
	const offsets = [0];
	for (let index = 0; index < content.length; index++) if (content[index] === '\n') offsets.push(index + 1);
	return offsets;
}

function balancedEnd(content, openOffset, language) {
	let depth = 0;
	let quote = '';
	let escaped = false;
	let lineComment = false;
	let blockComment = false;
	for (let index = openOffset; index < content.length; index++) {
		const current = content[index];
		const next = content[index + 1];
		if (lineComment) {
			if (current === '\n') lineComment = false;
			continue;
		}
		if (blockComment) {
			if (current === '*' && next === '/') {
				blockComment = false;
				index++;
			}
			continue;
		}
		if (quote) {
			if (escaped) escaped = false;
			else if (current === '\\') escaped = true;
			else if (current === quote) quote = '';
			continue;
		}
		if (current === '"' || current === "'" || (language === 'rust' && current === '`')) {
			quote = current;
			continue;
		}
		if (current === '#' && language === 'perl') {
			lineComment = true;
			continue;
		}
		if (current === '/' && next === '/' && language !== 'perl') {
			lineComment = true;
			index++;
			continue;
		}
		if (current === '/' && next === '*' && language !== 'perl') {
			blockComment = true;
			index++;
			continue;
		}
		if (current === '{') depth++;
		else if (current === '}' && --depth === 0) return index + 1;
	}
	return content.length;
}

function languageFor(path) {
	const lower = path.toLowerCase();
	if (/\.(?:tsx?|jsx?|mjs|cjs)$/.test(lower)) return 'typescript';
	if (/\.(?:pl|pm)$/.test(lower)) return 'perl';
	if (/\.rs$/.test(lower)) return 'rust';
	if (/\.(?:xs|c|h|cc|cpp|cxx|hpp|hxx)$/.test(lower)) return 'native';
	if (/\.(?:md|mdx)$/.test(lower)) return 'markdown';
	if (/\.(?:txt|conf|ini|cfg)$/.test(lower)) return 'configuration';
	return 'text';
}

/** Build bounded symbol spans and dependency names without copying source text into the catalog. */
export function indexRepositorySource(content, path) {
	const language = languageFor(path);
	const offsets = sourceOffsets(content);
	const symbols = [];
	const references = new Set();
	const add = (name, kind, start, end) => {
		const safeName = String(name).trim();
		if (!safeName || end <= start) return;
		if (end - start <= MAX_SYMBOL_CHARS) {
			symbols.push({ name: safeName, kind, start, end, lineStart: lineNumberAt(offsets, start), lineEnd: lineNumberAt(offsets, end) });
			return;
		}
		let part = 1;
		for (let partStart = start; partStart < end; part++) {
			let partEnd = Math.min(end, partStart + MAX_SYMBOL_CHARS - 512);
			if (partEnd < end) {
				const boundary = content.lastIndexOf('\n', partEnd);
				if (boundary > partStart) partEnd = boundary + 1;
			}
			symbols.push({
				name: `${safeName} (part ${part})`,
				kind: `${kind}_part`,
				start: partStart,
				end: partEnd,
				lineStart: lineNumberAt(offsets, partStart),
				lineEnd: lineNumberAt(offsets, partEnd),
			});
			partStart = partEnd;
		}
	};
	const blockSymbol = (match, kind, nameIndex, openIndex = match.index + match[0].length) => {
		const open = content.indexOf('{', openIndex);
		const end = open >= 0 ? balancedEnd(content, open, language === 'perl' ? 'perl' : 'rust') : match.index + match[0].length;
		add(match[nameIndex], kind, match.index, end);
	};

	if (language === 'typescript') {
		const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
		const visit = (node) => {
			if (
				(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
				node.moduleSpecifier &&
				ts.isStringLiteral(node.moduleSpecifier)
			)
				references.add(node.moduleSpecifier.text);
			if (
				ts.isCallExpression(node) &&
				node.expression.kind === ts.SyntaxKind.ImportKeyword &&
				node.arguments[0] &&
				ts.isStringLiteral(node.arguments[0])
			)
				references.add(node.arguments[0].text);
			if (
				ts.isCallExpression(node) &&
				ts.isIdentifier(node.expression) &&
				node.expression.text === 'require' &&
				node.arguments[0] &&
				ts.isStringLiteral(node.arguments[0])
			)
				references.add(node.arguments[0].text);
			if (ts.isFunctionDeclaration(node) && node.name) add(node.name.text, 'function', node.getStart(source), node.end);
			else if (ts.isClassDeclaration(node) && node.name) {
				add(node.name.text, 'class', node.getStart(source), node.end);
				for (const member of node.members)
					if (ts.isMethodDeclaration(member) || ts.isConstructorDeclaration(member)) {
						const name = ts.isConstructorDeclaration(member) ? 'constructor' : member.name.getText(source);
						add(`${node.name.text}.${name}`, 'method', member.getStart(source), member.end);
					}
			} else if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node))
				add(node.name.text, 'type', node.getStart(source), node.end);
			else if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name)) add(node.name.text, 'module', node.getStart(source), node.end);
			else if (ts.isVariableStatement(node))
				for (const declaration of node.declarationList.declarations) {
					if (!ts.isIdentifier(declaration.name)) continue;
					const initializer = declaration.initializer;
					const kind = initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) ? 'function' : 'value';
					add(declaration.name.text, kind, declaration.getStart(source), declaration.end);
				}
			ts.forEachChild(node, visit);
		};
		visit(source);
	} else if (language === 'rust') {
		for (const match of content.matchAll(
			/\b(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+(?:"[A-Za-z]*"\s+)?)?fn\s+([A-Za-z_]\w*)\s*\([^;]*?\)\s*(?:->[^{;]+)?\s*\{/g,
		))
			blockSymbol(match, 'function', 1, match.index + match[0].length - 1);
		for (const match of content.matchAll(/\b(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|type|mod)\s+([A-Za-z_]\w*)/g)) {
			const lineStart = content.lastIndexOf('\n', match.index) + 1;
			const open = content.indexOf('{', match.index + match[0].length);
			const semicolon = content.indexOf(';', match.index + match[0].length);
			const end =
				open >= 0 && (semicolon < 0 || open < semicolon)
					? balancedEnd(content, open, 'rust')
					: semicolon >= 0
						? semicolon + 1
						: match.index + match[0].length;
			add(match[1], 'type', lineStart, end);
		}
		for (const match of content.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:use|mod)\s+([^;]+);/gm))
			references.add(match[1].replace(/\s+as\s+\w+$/, '').trim());
	} else if (language === 'perl') {
		for (const match of content.matchAll(/^\s*package\s+([A-Za-z_]\w*(?:::\w+)*)\s*;/gm))
			add(match[1], 'package', match.index, match.index + match[0].length);
		for (const match of content.matchAll(/^\s*sub\s+([A-Za-z_]\w*(?:::\w+)*)\b[^\n]*\{/gm))
			blockSymbol(match, 'subroutine', 1, match.index + match[0].length - 1);
		for (const match of content.matchAll(/^\s*(?:use|require)\s+([A-Za-z_]\w*(?:::\w+)*)/gm)) references.add(match[1]);
	} else if (language === 'native') {
		for (const match of content.matchAll(/^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm)) references.add(match[1]);
		for (const match of content.matchAll(/^\s*(?:MODULE|PACKAGE)\s*=\s*([^;\n]+)/gm)) {
			const directive = match[0].trim().match(/^(MODULE|PACKAGE)/)?.[1];
			const name = match[1].trim().split(/\s+(?:PACKAGE|MODULE)\s*=/i)[0];
			add(name, directive?.toLowerCase() === 'module' ? 'xs_module' : 'xs_package', match.index, match.index + match[0].length);
			for (const nested of match[1].matchAll(/\b(MODULE|PACKAGE)\s*=\s*([^;\n]+)/gi))
				add(
					nested[2].trim(),
					nested[1].toLowerCase() === 'module' ? 'xs_module' : 'xs_package',
					match.index,
					match.index + match[0].length,
				);
		}
		for (const match of content.matchAll(/^\s*BOOT\s*:/gm)) {
			const next = content.slice(match.index + match[0].length).search(/^\s*(?:[A-Z][A-Z_]+\s*:|MODULE\s*=)/m);
			add('BOOT', 'xs_boot', match.index, next < 0 ? content.length : match.index + match[0].length + next);
		}
		const functionPattern =
			/^\s*(?:static\s+|inline\s+|extern\s+|virtual\s+)*(?:[A-Za-z_][\w:<>,*&\s]*\s+)?([A-Za-z_]\w*)\s*\([^;{}]*\)\s*(?:const\s*)?\{/gm;
		for (const match of content.matchAll(functionPattern)) blockSymbol(match, 'function', 1, match.index + match[0].length - 1);
		for (const match of content.matchAll(/^\s*(?:class|struct|enum|namespace)\s+([A-Za-z_]\w*)[^;{]*\{/gm))
			blockSymbol(match, 'type', 1, match.index + match[0].length - 1);
	} else if (language === 'markdown') {
		const headings = [...content.matchAll(/^(#{1,6})\s+(.+?)\s*$/gm)];
		for (let index = 0; index < headings.length; index++) {
			const current = headings[index];
			let end = content.length;
			for (let next = index + 1; next < headings.length; next++)
				if (headings[next][1].length <= current[1].length) {
					end = headings[next].index;
					break;
				}
			add(current[2], 'markdown_section', current.index, end);
		}
	} else if (language === 'configuration') {
		for (const match of content.matchAll(/^\s*([A-Za-z][A-Za-z0-9_.-]{1,100})(?=\s)/gm)) {
			const lineEnd = content.indexOf('\n', match.index) < 0 ? content.length : content.indexOf('\n', match.index);
			add(match[1], 'data_key', match.index, lineEnd);
		}
	} else {
		for (const match of content.matchAll(/^\s*([A-Za-z][A-Za-z0-9_.-]{1,100})\s*(?:=|:|\t|$)/gm))
			add(match[1], 'data_key', match.index, content.indexOf('\n', match.index) < 0 ? content.length : content.indexOf('\n', match.index));
	}

	const deduplicated = [...new Map(symbols.map((symbol) => [`${symbol.name}:${symbol.start}`, symbol])).values()].sort(
		(left, right) => left.start - right.start || left.name.localeCompare(right.name),
	);
	const nameCounts = new Map();
	for (const symbol of deduplicated) nameCounts.set(symbol.name, (nameCounts.get(symbol.name) ?? 0) + 1);
	const addressable = deduplicated.map((symbol) =>
		nameCounts.get(symbol.name) > 1 ? { ...symbol, name: `${symbol.name}@${symbol.lineStart}:${symbol.start}` } : symbol,
	);
	if (!deduplicated.length && content.length > 0) add('__file__', 'file', 0, Math.min(content.length, MAX_SYMBOL_CHARS));
	return {
		language,
		symbols: addressable.length ? addressable : symbols,
		references: [...references].filter((value) => value && value.length <= 240).sort(),
	};
}
