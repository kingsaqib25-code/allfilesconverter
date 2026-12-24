'use client';

import { useMemo, useState } from 'react';
import {
  diffJson, validateJson, repairJson, duplicateKeys, sortKeysDeep, allPaths,
  jsonPathQuery, jsonSchema, toTypeScript, autoFixPayload, jsonStats,
  type IssueKind, type JsonIssue,
} from '@/lib/json-diff';

const SAMPLE_EXPECTED = `{
  "type": "individual",
  "basicInfo": {
    "fullName": "James Bond",
    "nationality": "Australia",
    "countryOfResidence": "United Kingdom"
  },
  "contactInfo": {
    "city": "London",
    "phoneNumber": "123456789",
    "email": "test@email.com"
  }
}`;

const SAMPLE_ACTUAL = `{
  "Type": "individual",
  "BasicInfo": {
    "FullName": "Ali Raza",
    "Nationality": "",
    "CountryOfResidence": "PK",
    "FatherName": "Muhammad Raza",
    "PlaceOfBirth": ""
  },
  "ContactInfo": {
    "City": "",
    "PhoneNumber": "",
    "Emil": ""
  },
  "ExternalId": "abc-123"
}`;

const KIND_META: Record<IssueKind, { label: string; bg: string; fg: string }> = {
  spelling: { label: 'Spelling mistake', bg: '#fee2e2', fg: '#b91c1c' },
  required: { label: 'Required missing', bg: '#fee2e2', fg: '#b91c1c' },
  extra: { label: 'Extra / undocumented', bg: '#e2e8f0', fg: '#334155' },
  missing: { label: 'Missing / optional omitted', bg: '#f1f5f9', fg: '#64748b' },
  case: { label: 'Case difference', bg: '#fef3c7', fg: '#92400e' },
  null: { label: 'Null / empty', bg: '#ffedd5', fg: '#9a3412' },
  type: { label: 'Type difference', bg: '#ffedd5', fg: '#9a3412' },
  value: { label: 'Value difference', bg: '#e0e7ff', fg: '#3730a3' },
};

function parse(text: string, label: string): { value?: unknown; error?: string } {
  if (!text.trim()) return { error: `${label} is empty — paste JSON or upload a .json file.` };
  try {
    return { value: JSON.parse(text) };
  } catch (e) {
    return { error: `${label} is not valid JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export default function JsonDiff() {
  const [expectedText, setExpectedText] = useState('');
  const [actualText, setActualText] = useState('');
  const [required, setRequired] = useState('type, basicInfo.fullName');
  const [issues, setIssues] = useState<JsonIssue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ignoreValues, setIgnoreValues] = useState(true);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [dropExtra, setDropExtra] = useState(false);
  const [addMissing, setAddMissing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [output, setOutput] = useState<{ title: string; text: string } | null>(null);
  const [pathQuery, setPathQuery] = useState('$..email');

  const counts = useMemo(() => {
    const c = new Map<IssueKind, number>();
    for (const i of issues ?? []) c.set(i.kind, (c.get(i.kind) ?? 0) + 1);
    return c;
  }, [issues]);

  const loadFile = (setter: (s: string) => void) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) setter(await f.text());
  };

  const run = () => {
    const exp = parse(expectedText, 'Documentation JSON');
    const act = parse(actualText, 'Payload JSON');
    if (exp.error || act.error) {
      setError(exp.error ?? act.error ?? null);
      setIssues(null);
      return;
    }
    setError(null);
    setIssues(diffJson(exp.value, act.value, required.split(','), { ignoreValues, ignoreCase }));
  };

  const paneAction = (action: string, label: string, text: string, setter: (s: string) => void) => {
    setError(null);
    if (action === 'Validate') {
      const v = validateJson(text);
      const dups = duplicateKeys(text);
      setNotice(`${label}: ${v.message}${dups.length ? ` Duplicate keys: ${dups.join(', ')}` : ''}`);
      return;
    }
    if (action === 'Repair') {
      const r = repairJson(text);
      setter(r.text);
      const v = validateJson(r.text);
      setNotice(r.fixes.length ? `${label} repaired: ${r.fixes.join('; ')}. ${v.message}` : `${label}: nothing to repair. ${v.message}`);
      return;
    }
    const parsed = parse(text, label);
    if (parsed.error) { setError(parsed.error); return; }
    if (action === 'Format') setter(JSON.stringify(parsed.value, null, 2));
    if (action === 'Minify') setter(JSON.stringify(parsed.value));
    if (action === 'Sort keys') setter(JSON.stringify(sortKeysDeep(parsed.value), null, 2));
    setNotice(`${label}: ${action.toLowerCase()} done.`);
  };

  const payloadParsed = () => parse(actualText, 'Payload JSON');
  const expectedParsed = () => parse(expectedText, 'Documentation JSON');

  const showOutput = (title: string, text: string) => setOutput({ title, text });

  const autoFix = () => {
    const exp = expectedParsed(); const act = payloadParsed();
    if (exp.error || act.error) { setError(exp.error ?? act.error ?? null); return; }
    const { fixed, changes } = autoFixPayload(exp.value, act.value, { dropExtra, addMissing });
    showOutput('Auto-fixed payload (copy or download)', JSON.stringify(fixed, null, 2));
    setNotice(changes.length ? `Auto-fix: ${changes.join('; ')}` : 'Auto-fix: nothing to change.');
  };

  const downloadOutput = () => {
    if (!output) return;
    const blob = new Blob([output.text], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'fixed-payload.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const pane = (
    label: string,
    value: string,
    setter: (s: string) => void,
    placeholder: string,
  ) => (
    <div style={{ flex: '1 1 320px', minWidth: 0 }}>
      <div className="opt-label" style={{ marginBottom: 6 }}>{label}</div>
      <textarea
        value={value}
        onChange={(e) => setter(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        rows={16}
        style={{
          width: '100%', boxSizing: 'border-box', fontFamily: 'ui-monospace, Menlo, monospace',
          fontSize: '0.82rem', padding: '0.75rem', border: '1px solid var(--line)',
          borderRadius: 10, background: 'var(--bg-soft)', color: 'inherit', resize: 'vertical',
        }}
      />
      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: 6, alignItems: 'center' }}>
        <input type="file" accept=".json,application/json" onChange={loadFile(setter)} />
        {(['Format', 'Minify', 'Sort keys', 'Repair', 'Validate'] as const).map((action) => (
          <button key={action} className="btn secondary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.82rem' }}
            onClick={() => paneAction(action, label, value, setter)}>{action}</button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="widget widget-wide">
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        {pane('Documentation / expected JSON', expectedText, setExpectedText, 'Paste the documented example JSON here…')}
        {pane('Actual payload JSON', actualText, setActualText, 'Paste the request/response payload you actually sent…')}
      </div>

      <label className="opt-row">
        <span className="opt-label">
          Required fields <span className="opt-hint">(comma-separated paths, checked in the payload)</span>
        </span>
        <input type="text" value={required} onChange={(e) => setRequired(e.target.value)} />
      </label>

      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
        <button className="btn" onClick={run}>Compare JSON</button>
        <button
          className="btn secondary"
          onClick={() => { setExpectedText(SAMPLE_EXPECTED); setActualText(SAMPLE_ACTUAL); setIssues(null); setError(null); }}
        >
          Load sample
        </button>
        <button
          className="btn secondary"
          onClick={() => { setExpectedText(actualText); setActualText(expectedText); }}
        >
          Swap sides
        </button>
      </div>

      <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
        <label className="opt-check"><input type="checkbox" checked={ignoreValues} onChange={(e) => setIgnoreValues(e.target.checked)} /> Ignore value differences (structure only)</label>
        <label className="opt-check"><input type="checkbox" checked={ignoreCase} onChange={(e) => setIgnoreCase(e.target.checked)} /> Ignore letter case</label>
        <label className="opt-check"><input type="checkbox" checked={dropExtra} onChange={(e) => setDropExtra(e.target.checked)} /> Auto-fix: drop extra fields</label>
        <label className="opt-check"><input type="checkbox" checked={addMissing} onChange={(e) => setAddMissing(e.target.checked)} /> Auto-fix: add missing as null</label>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '1rem' }}>
        <button className="btn" onClick={autoFix}>Auto-fix payload</button>
        <button className="btn secondary" onClick={() => { const a = payloadParsed(); if (a.error) setError(a.error); else showOutput('JSON Schema from payload', JSON.stringify(jsonSchema(a.value), null, 2)); }}>JSON Schema</button>
        <button className="btn secondary" onClick={() => { const a = payloadParsed(); if (a.error) setError(a.error); else showOutput('TypeScript interface from payload', toTypeScript(a.value)); }}>TypeScript types</button>
        <button className="btn secondary" onClick={() => { const a = payloadParsed(); if (a.error) setError(a.error); else { const st = jsonStats(a.value); setNotice(`Payload stats: ${st.keys} keys, depth ${st.depth}, ${st.arrays} arrays, ${st.nulls} nulls, ${allPaths(a.value).length} paths.`); } }}>Stats</button>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem', alignItems: 'center' }}>
        <span className="opt-label">JSONPath finder</span>
        <input type="text" value={pathQuery} onChange={(e) => setPathQuery(e.target.value)}
          style={{ fontFamily: 'ui-monospace, Menlo, monospace', padding: '0.45rem 0.6rem', border: '1px solid var(--line)', borderRadius: 8, minWidth: 200 }} />
        <button className="btn secondary" onClick={() => {
          const a = payloadParsed();
          if (a.error) { setError(a.error); return; }
          const hits = jsonPathQuery(a.value, pathQuery);
          showOutput(`JSONPath ${pathQuery} — ${hits.length} match(es)`,
            hits.length ? hits.map((h) => `${h.path} = ${JSON.stringify(h.value)}`).join('\n') : 'No matches in the payload.');
        }}>Find</button>
        <span className="opt-hint">Try $.basicInfo.fullName, $.items[0], $.items[*] or $..email</span>
      </div>

      {notice && <p style={{ marginTop: '0.75rem', color: '#166534', fontWeight: 600 }}>{notice}</p>}
      {error && <p className="widget-error" style={{ marginTop: '1rem' }}>{error}</p>}

      {output && (
        <div style={{ marginTop: '1rem' }}>
          <div className="opt-label" style={{ marginBottom: 6 }}>{output.title}</div>
          <textarea readOnly value={output.text} rows={12} spellCheck={false}
            style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '0.82rem', padding: '0.75rem', border: '1px solid var(--line)', borderRadius: 10, background: 'var(--bg-soft)', color: 'inherit' }} />
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: 6 }}>
            <button className="btn secondary" onClick={() => { navigator.clipboard?.writeText(output.text); setNotice('Copied to clipboard.'); }}>Copy</button>
            <button className="btn secondary" onClick={downloadOutput}>Download .json</button>
            <button className="btn secondary" onClick={() => { setActualText(output.text); setNotice('Output loaded into the payload box — compare again to verify.'); }}>Use as payload</button>
          </div>
        </div>
      )}

      {issues && (
        <div style={{ marginTop: '1.25rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
            {issues.length === 0 ? (
              <span style={{ background: '#dcfce7', color: '#166534', padding: '0.25rem 0.7rem', borderRadius: 999, fontWeight: 700, fontSize: '0.85rem' }}>
                No differences — payload matches the documentation
              </span>
            ) : (
              [...counts.entries()].map(([kind, n]) => (
                <span key={kind} style={{ background: KIND_META[kind].bg, color: KIND_META[kind].fg, padding: '0.25rem 0.7rem', borderRadius: 999, fontWeight: 700, fontSize: '0.85rem' }}>
                  {KIND_META[kind].label}: {n}
                </span>
              ))
            )}
          </div>
          {issues.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '0.5rem', borderBottom: '2px solid var(--line)' }}>Type</th>
                    <th style={{ textAlign: 'left', padding: '0.5rem', borderBottom: '2px solid var(--line)' }}>Field</th>
                    <th style={{ textAlign: 'left', padding: '0.5rem', borderBottom: '2px solid var(--line)' }}>What differs</th>
                  </tr>
                </thead>
                <tbody>
                  {issues.map((i, idx) => (
                    <tr key={idx} style={{ background: KIND_META[i.kind].bg }}>
                      <td style={{ padding: '0.5rem', fontWeight: 700, color: KIND_META[i.kind].fg, whiteSpace: 'nowrap' }}>
                        {KIND_META[i.kind].label}
                      </td>
                      <td style={{
                        padding: '0.5rem', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '0.82rem',
                        textDecoration: i.kind === 'extra' ? 'line-through' : 'none',
                      }}>
                        {i.path}
                      </td>
                      <td style={{ padding: '0.5rem' }}>{i.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p style={{ color: '#64748b', fontSize: '0.88rem', marginTop: '0.75rem' }}>
            Note: PascalCase differs from documented camelCase — confirm whether the API is
            case-sensitive, how it treats null/empty values, and country-code formats (e.g. PK
            vs a full country name) before sending.
          </p>
        </div>
      )}
    </div>
  );
}
