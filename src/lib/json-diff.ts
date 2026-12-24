// JSON diff engine: compare an expected/documentation JSON against an actual
// payload and report extra, missing, misspelled, case-different, null and
// value-different fields. Pure functions, no DOM — unit-testable in Node.

export type IssueKind =
  | 'extra' // in payload, not in documentation (undocumented)
  | 'missing' // in documentation, not in payload
  | 'spelling' // payload key looks like a typo of a documented key
  | 'case' // same key, different letter case (PascalCase vs camelCase)
  | 'value' // same key, different value
  | 'type' // same key, different JSON type
  | 'null' // payload value is null/empty where documentation has a value
  | 'required'; // a user-listed required field is absent/empty in payload

export interface JsonIssue {
  kind: IssueKind;
  path: string;
  message: string;
  expected?: string;
  actual?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const typeOf = (v: unknown): string =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;

const show = (v: unknown): string => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 80 ? s.slice(0, 77) + '…' : s;
};

/** Levenshtein edit distance. */
export function editDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[n];
}

/** Is `actual` plausibly a misspelling of `expected`? Case-insensitive. */
export function looksLikeTypo(actual: string, expected: string): boolean {
  const a = actual.toLowerCase(), b = expected.toLowerCase();
  if (a === b) return false; // pure case difference, handled separately
  const d = editDistance(a, b);
  // Allow 1 edit for short keys, 2 for longer ones; also a transposed pair.
  return d <= (Math.max(a.length, b.length) >= 7 ? 2 : 1);
}

interface CompareOpts { ignoreValues?: boolean; ignoreCase?: boolean }
function compare(expected: unknown, actual: unknown, path: string, out: JsonIssue[], opts: CompareOpts = {}): void {
  if (actual === null || actual === '') {
    if (expected !== null && expected !== '' && expected !== undefined) {
      out.push({
        kind: 'null', path: path || '(root)',
        message: `Value is ${actual === null ? 'null' : 'empty'} in the payload, documentation shows ${show(expected)}`,
        expected: show(expected), actual: show(actual),
      });
    }
    return;
  }
  if (typeOf(expected) !== typeOf(actual)) {
    out.push({
      kind: 'type', path: path || '(root)',
      message: `Type differs: documentation ${typeOf(expected)}, payload ${typeOf(actual)}`,
      expected: show(expected), actual: show(actual),
    });
    return;
  }
  if (isObj(expected) && isObj(actual)) {
    const expKeys = Object.keys(expected);
    const actKeys = Object.keys(actual);
    const matchedExp = new Set<string>();

    for (const ak of actKeys) {
      const p = path ? `${path}.${ak}` : ak;
      if (expKeys.includes(ak)) {
        matchedExp.add(ak);
        compare(expected[ak], actual[ak], p, out, opts);
        continue;
      }
      // Case-only difference, e.g. FullName vs fullName.
      const caseKey = expKeys.find((ek) => ek.toLowerCase() === ak.toLowerCase());
      if (caseKey) {
        matchedExp.add(caseKey);
        if (!opts.ignoreCase) out.push({
          kind: 'case', path: p,
          message: `Case differs: payload "${ak}", documentation "${caseKey}" — confirm the API is case-sensitive`,
          expected: caseKey, actual: ak,
        });
        compare(expected[caseKey], actual[ak], p, out, opts);
        continue;
      }
      // Spelling: close to an unmatched documented key, e.g. Emil vs email.
      const typoKey = expKeys.find((ek) => !matchedExp.has(ek) && looksLikeTypo(ak, ek));
      if (typoKey) {
        matchedExp.add(typoKey);
        out.push({
          kind: 'spelling', path: p,
          message: `Spelling mistake? Payload "${ak}" — expected "${typoKey}"`,
          expected: typoKey, actual: ak,
        });
        compare(expected[typoKey], actual[ak], p, out, opts);
        continue;
      }
      out.push({
        kind: 'extra', path: p,
        message: `Extra / undocumented field "${ak}" — not in the documentation`,
        actual: show(actual[ak]),
      });
    }
    for (const ek of expKeys) {
      if (!matchedExp.has(ek)) {
        out.push({
          kind: 'missing', path: path ? `${path}.${ek}` : ek,
          message: `Documented field "${ek}" is missing / omitted in the payload (optional?)`,
          expected: show(expected[ek]),
        });
      }
    }
    return;
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (!opts.ignoreValues && expected.length !== actual.length) {
      out.push({
        kind: 'value', path: path || '(root)',
        message: `Array length differs: documentation ${expected.length}, payload ${actual.length}`,
      });
    }
    const n = Math.min(expected.length, actual.length);
    for (let i = 0; i < n; i++) compare(expected[i], actual[i], `${path}[${i}]`, out, opts);
    return;
  }
  if (!opts.ignoreValues && expected !== actual) {
    out.push({
      kind: 'value', path: path || '(root)',
      message: `Value differs: documentation ${show(expected)}, payload ${show(actual)}`,
      expected: show(expected), actual: show(actual),
    });
  }
}

/** Look up a dotted path in a value, exact key first, then case-insensitive. */
function lookup(root: unknown, dotted: string): { found: boolean; value?: unknown } {
  let cur: unknown = root;
  for (const part of dotted.split('.').map((s) => s.trim()).filter(Boolean)) {
    if (!isObj(cur)) return { found: false };
    if (part in cur) { cur = cur[part]; continue; }
    const k = Object.keys(cur).find((x) => x.toLowerCase() === part.toLowerCase());
    if (!k) return { found: false };
    cur = cur[k];
  }
  return { found: true, value: cur };
}

export function diffJson(
  expected: unknown,
  actual: unknown,
  requiredPaths: string[] = [],
  opts: CompareOpts = {},
): JsonIssue[] {
  const out: JsonIssue[] = [];
  compare(expected, actual, '', out, opts);
  for (const rp of requiredPaths.map((s) => s.trim()).filter(Boolean)) {
    const r = lookup(actual, rp);
    if (!r.found) {
      out.push({ kind: 'required', path: rp, message: `Required field "${rp}" is missing in the payload` });
    } else if (r.value === null || r.value === '') {
      out.push({ kind: 'required', path: rp, message: `Required field "${rp}" is present but ${r.value === null ? 'null' : 'empty'}` });
    }
  }
  const order: IssueKind[] = ['spelling', 'required', 'extra', 'missing', 'case', 'null', 'type', 'value'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

// ---- Advance functionality log sab se zyada mangte hain ----

/** Syntax error with line/column, validator style. */
export function validateJson(text: string): { ok: boolean; message: string; line?: number; column?: number } {
  if (!text.trim()) return { ok: false, message: 'Empty — paste JSON first.' };
  try {
    JSON.parse(text);
    return { ok: true, message: 'Valid JSON ✓' };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const m = msg.match(/position (\d+)/i);
    if (m) {
      const pos = Number(m[1]);
      const before = text.slice(0, pos);
      const line = before.split('\n').length;
      const column = pos - before.lastIndexOf('\n');
      return { ok: false, message: `${msg} (line ${line}, column ${column})`, line, column };
    }
    return { ok: false, message: msg };
  }
}

/** Repair common JSON mistakes: comments, trailing commas, single quotes, unquoted keys. */
export function repairJson(text: string): { text: string; fixes: string[] } {
  const fixes: string[] = [];
  let s = text;
  const step = (re: RegExp, rep: string, label: string) => {
    const next = s.replace(re, rep);
    if (next !== s) { fixes.push(label); s = next; }
  };
  step(/\/\*[\s\S]*?\*\//g, '', 'removed /* */ comments');
  step(/(^|[^:])\/\/.*$/gm, '$1', 'removed // comments');
  step(/,\s*([}\]])/g, '$1', 'removed trailing commas');
  // single-quoted strings -> double-quoted (only simple ones without escapes)
  step(/'([^'\\\n]*)'/g, '"$1"', 'converted single quotes to double quotes');
  // unquoted keys: { key:  or , key:
  step(/([{,]\s*)([A-Za-z_$][\w$]*)(\s*:)/g, '$1"$2"$3', 'quoted unquoted keys');
  step(/\bundefined\b/g, 'null', 'replaced undefined with null');
  step(/\bNaN\b/g, 'null', 'replaced NaN with null');
  return { text: s, fixes };
}

/** Duplicate keys in raw JSON text (JSON.parse silently keeps the last). */
export function duplicateKeys(text: string): string[] {
  const seen = new Map<string, number>();
  const re = /"([^"\\]+)"\s*:/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) seen.set(m[1], (seen.get(m[1]) ?? 0) + 1);
  return [...seen.entries()].filter(([, n]) => n > 1).map(([k, n]) => `"${k}" ×${n}`);
}

export function sortKeysDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeysDeep);
  if (isObj(v)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) out[k] = sortKeysDeep(v[k]);
    return out;
  }
  return v;
}

/** Every path in the document, e.g. $.basicInfo.fullName — JSONPath finder list. */
export function allPaths(v: unknown, base = '$', out: { path: string; value: unknown }[] = []): { path: string; value: unknown }[] {
  out.push({ path: base, value: v });
  if (isObj(v)) for (const k of Object.keys(v)) allPaths(v[k], `${base}.${k}`, out);
  else if (Array.isArray(v)) v.forEach((item, i) => allPaths(item, `${base}[${i}]`, out));
  return out;
}

/** Simple JSONPath: $.a.b, $.a[0], $..key (recursive), $.a[*] */
export function jsonPathQuery(root: unknown, query: string): { path: string; value: unknown }[] {
  const q = query.trim();
  if (!q.startsWith('$')) return [];
  if (q.startsWith('$..')) {
    const key = q.slice(3).trim().toLowerCase();
    return allPaths(root).filter((p) => p.path.toLowerCase().endsWith('.' + key));
  }
  const parts = q.slice(1).match(/\.([^.[\]]+)|\[(\d+|\*)\]/g) ?? [];
  let cur: { path: string; value: unknown }[] = [{ path: '$', value: root }];
  for (const part of parts) {
    const next: { path: string; value: unknown }[] = [];
    for (const node of cur) {
      if (part.startsWith('.')) {
        const key = part.slice(1);
        if (isObj(node.value)) {
          const k = key in node.value ? key : Object.keys(node.value).find((x) => x.toLowerCase() === key.toLowerCase());
          if (k) next.push({ path: `${node.path}.${k}`, value: node.value[k] });
        }
      } else {
        const idx = part.slice(1, -1);
        if (Array.isArray(node.value)) {
          if (idx === '*') node.value.forEach((item, i) => next.push({ path: `${node.path}[${i}]`, value: item }));
          else if (node.value[Number(idx)] !== undefined) next.push({ path: `${node.path}[${idx}]`, value: node.value[Number(idx)] });
        }
      }
    }
    cur = next;
  }
  return cur;
}

/** JSON Schema (draft-07 style) generated from a sample document. */
export function jsonSchema(v: unknown): Record<string, unknown> {
  if (v === null) return { type: 'null' };
  if (Array.isArray(v)) return { type: 'array', items: v.length ? jsonSchema(v[0]) : {} };
  if (isObj(v)) {
    const properties: Record<string, unknown> = {};
    for (const k of Object.keys(v)) properties[k] = jsonSchema(v[k]);
    return { type: 'object', properties, required: Object.keys(v) };
  }
  return { type: typeof v === 'number' && Number.isInteger(v) ? 'integer' : typeof v };
}

/** TypeScript interface generated from a sample document. */
export function toTypeScript(v: unknown, name = 'Root'): string {
  const interfaces: string[] = [];
  const tsType = (val: unknown, key: string): string => {
    if (val === null) return 'null';
    if (Array.isArray(val)) return val.length ? `${tsType(val[0], key)}[]` : 'unknown[]';
    if (isObj(val)) {
      const iface = key.charAt(0).toUpperCase() + key.slice(1);
      const body = Object.keys(val).map((k) => `  ${k}: ${tsType(val[k], k)};`);
      interfaces.push(`interface ${iface} {\n${body.join('\n')}\n}`);
      return iface;
    }
    return typeof val;
  };
  const rootType = tsType(v, name.toLowerCase());
  if (!isObj(v)) interfaces.push(`type ${name} = ${rootType};`);
  return interfaces.reverse().join('\n\n');
}

/**
 * Auto-fix payload to match documentation: rename typo/case keys to the
 * documented name, optionally drop extra undocumented fields, optionally add
 * missing documented fields as null. Values are never invented.
 */
export function autoFixPayload(
  expected: unknown,
  actual: unknown,
  opts: { dropExtra?: boolean; addMissing?: boolean } = {},
): { fixed: unknown; changes: string[] } {
  const changes: string[] = [];
  const fix = (exp: unknown, act: unknown, path: string): unknown => {
    if (isObj(exp) && isObj(act)) {
      const out: Record<string, unknown> = {};
      const expKeys = Object.keys(exp);
      const used = new Set<string>();
      for (const ak of Object.keys(act)) {
        const p = path ? `${path}.${ak}` : ak;
        let target: string | undefined;
        if (expKeys.includes(ak)) target = ak;
        else target = expKeys.find((ek) => ek.toLowerCase() === ak.toLowerCase())
          ?? expKeys.find((ek) => !used.has(ek) && looksLikeTypo(ak, ek));
        if (target) {
          used.add(target);
          if (target !== ak) changes.push(`renamed "${p}" → "${target}"`);
          out[target] = fix(exp[target], act[ak], p);
        } else if (opts.dropExtra) {
          changes.push(`removed extra field "${p}"`);
        } else {
          out[ak] = act[ak];
        }
      }
      if (opts.addMissing) {
        for (const ek of expKeys) {
          if (!used.has(ek) && !(ek in out)) {
            out[ek] = null;
            changes.push(`added missing field "${path ? path + '.' : ''}${ek}": null`);
          }
        }
      }
      return out;
    }
    if (Array.isArray(exp) && Array.isArray(act)) {
      return act.map((item, i) => fix(exp[Math.min(i, exp.length - 1)], item, `${path}[${i}]`));
    }
    return act;
  };
  return { fixed: fix(expected, actual, ''), changes };
}

export function jsonStats(v: unknown): { keys: number; depth: number; arrays: number; nulls: number } {
  let keys = 0, arrays = 0, nulls = 0, depth = 0;
  const walk = (val: unknown, d: number) => {
    depth = Math.max(depth, d);
    if (val === null) nulls++;
    else if (Array.isArray(val)) { arrays++; val.forEach((i) => walk(i, d + 1)); }
    else if (isObj(val)) { keys += Object.keys(val).length; Object.values(val).forEach((i) => walk(i, d + 1)); }
  };
  walk(v, 1);
  return { keys, depth, arrays, nulls };
}

// ---- Align to reference order (King ka rule) ----
// Agar payload order me nahi hai to pehle documentation payload ke hisaab se
// sort karo, phir validation chalao. Original keys/values preserve hote hain,
// extra keys apne object ke end par rehte hain.

export interface AlignRow { a: string; b: string; status: string; note: string; leftStatus: string }
export interface AlignResult {
  rows: AlignRow[];
  counts: Record<'matched' | 'case' | 'typo' | 'extra' | 'omitted' | 'required' | 'type' | 'value', number>;
  sorted: unknown;
}

export function alignToReference(
  ref: unknown,
  actual: unknown,
  options: { typos?: boolean; types?: boolean; values?: boolean; required?: string[] } = {},
): AlignResult {
  const rows: AlignRow[] = [];
  const counts = { matched: 0, case: 0, typo: 0, extra: 0, omitted: 0, required: 0, type: 0, value: 0 };
  const required = new Set(options.required ?? []);
  const indent = (n: number) => '  '.repeat(n);
  const prefix = (d: number, key?: string) => indent(d) + (key === undefined ? '' : JSON.stringify(key) + ': ');
  const fmt = (x: unknown, key: string | undefined, d: number, comma: boolean): string[] => {
    const s = JSON.stringify(x, null, 2).split('\n');
    return s.map((v, i) =>
      i === 0 ? prefix(d, key) + v + (s.length === 1 && comma ? ',' : '')
        : indent(d) + v + (i === s.length - 1 && comma ? ',' : ''));
  };
  const line = (a: string, b: string, status = '', note = '', leftStatus = '') =>
    rows.push({ a, b, status, note, leftStatus });

  const matchKeys = (a: Record<string, unknown>, b: Record<string, unknown>) => {
    const left = Object.keys(a);
    const free = new Set(Object.keys(b));
    const m = new Map<string, { key: string; status: string }>();
    for (const k of left) if (free.has(k)) { m.set(k, { key: k, status: '' }); free.delete(k); }
    for (const k of left) {
      if (m.has(k)) continue;
      const c = [...free].filter((x) => x.toLowerCase() === k.toLowerCase());
      if (c.length === 1) { m.set(k, { key: c[0], status: 'case' }); free.delete(c[0]); }
    }
    if (options.typos !== false) {
      const candidates = (k: string) => [...free]
        .map((x) => ({ x, d: editDistance(k.toLowerCase(), x.toLowerCase()) }))
        .filter(({ x, d }) => Math.min(k.length, x.length) >= 3 && d > 0
          && d <= (Math.max(k.length, x.length) >= 7 ? 2 : 1)
          && d / Math.max(k.length, x.length) <= 0.34)
        .sort((p, q) => p.d - q.d);
      for (const k of left) {
        if (m.has(k)) continue;
        const c = candidates(k);
        if (!c.length || c[1]?.d === c[0].d) continue;
        const best = c[0];
        const rivals = left.filter((l) => l !== k && !m.has(l))
          .filter((l) => candidates(l).some((z) => z.x === best.x && z.d <= best.d));
        if (!rivals.length) { m.set(k, { key: best.x, status: 'typo' }); free.delete(best.x); }
      }
    }
    return { m, free };
  };

  const missing = (a: unknown, ak: string | undefined, d: number, comma: boolean, p: string) => {
    const req = required.has(p) || [...required].some((s) => s.startsWith(p + '.') || s.startsWith(p + '['));
    const status = req ? 'required' : 'omitted';
    counts[status]++;
    fmt(a, ak, d, comma).forEach((s, i) =>
      line(s, '', i === 0 ? status : '', i === 0 ? (req ? 'Required — not sent' : 'Not sent') : '', status));
  };
  const extra = (b: unknown, bk: string | undefined, d: number, comma: boolean) => {
    counts.extra++;
    fmt(b, bk, d, comma).forEach((s, i) => line('', s, 'extra', i === 0 ? 'Undocumented' : ''));
  };

  const walk = (
    a: unknown, b: unknown, ak: string | undefined, bk: string | undefined,
    d: number, aComma: boolean, bComma: boolean, p: string, keyStatus = '',
  ): unknown => {
    if (ak !== undefined) {
      counts.matched++;
      if (keyStatus === 'case' || keyStatus === 'typo') counts[keyStatus]++;
    }
    let note = keyStatus === 'typo' ? 'Expected: ' + ak : keyStatus === 'case' ? 'Case: ' + ak : '';
    if (isObj(a) && isObj(b)) {
      line(prefix(d, ak) + '{', prefix(d, bk) + '{', keyStatus, note);
      const { m, free } = matchKeys(a, b);
      const keys = Object.keys(a);
      const out: Record<string, unknown> = {};
      const rightKeys = [...keys.filter((k) => m.has(k)).map((k) => m.get(k)!.key), ...free];
      let ri = 0;
      keys.forEach((k, i) => {
        const hit = m.get(k);
        const ap = p ? p + '.' + k : k;
        if (hit) {
          out[hit.key] = walk(a[k], b[hit.key], k, hit.key, d + 1, i < keys.length - 1, ri++ < rightKeys.length - 1, ap, hit.status);
        } else missing(a[k], k, d + 1, i < keys.length - 1, ap);
      });
      for (const k of free) { extra(b[k], k, d + 1, ri++ < rightKeys.length - 1); out[k] = b[k]; }
      line(indent(d) + '}' + (aComma ? ',' : ''), indent(d) + '}' + (bComma ? ',' : ''));
      return out;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      line(prefix(d, ak) + '[', prefix(d, bk) + '[', keyStatus, note);
      const result: unknown[] = [];
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const ap = p + '[' + i + ']';
        if (i < a.length && i < b.length) result.push(walk(a[i], b[i], undefined, undefined, d + 1, i < a.length - 1, i < b.length - 1, ap));
        else if (i < a.length) missing(a[i], undefined, d + 1, i < a.length - 1, ap);
        else { extra(b[i], undefined, d + 1, i < b.length - 1); result.push(b[i]); }
      }
      line(indent(d) + ']' + (aComma ? ',' : ''), indent(d) + ']' + (bComma ? ',' : ''));
      return result;
    }
    const typeDiff = typeOf(a) !== typeOf(b);
    const valueDiff = !typeDiff && JSON.stringify(a) !== JSON.stringify(b);
    if (typeDiff) counts.type++; else if (valueDiff) counts.value++;
    const status = keyStatus || (typeDiff && options.types ? 'type' : valueDiff && options.values ? 'value' : '');
    if (typeDiff && options.types) note += (note ? ' · ' : '') + typeOf(a) + ' → ' + typeOf(b);
    else if (valueDiff && options.values) note += (note ? ' · ' : '') + 'Value differs';
    const aa = fmt(a, ak, d, aComma);
    const bb = fmt(b, bk, d, bComma);
    for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
      line(aa[i] || '', bb[i] || '', i === 0 ? status : '', i === 0 ? note : '');
    }
    return b;
  };

  const sorted = walk(ref, actual, undefined, undefined, 0, false, false, '');
  return { rows, counts, sorted };
}
