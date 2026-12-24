'use client';

import { useMemo, useRef, useState } from 'react';
import {
  diffJson, validateJson, repairJson, duplicateKeys, sortKeysDeep, allPaths,
  jsonPathQuery, jsonSchema, toTypeScript, autoFixPayload, jsonStats, alignToReference, type AlignResult,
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
  "Name": "Ali Raza",
  "ExternalId": "abc-123",
  "ContactInfo": {
    "Emil": "",
    "City": "",
    "PhoneNumber": ""
  },
  "BasicInfo": {
    "FatherName": "Muhammad Raza",
    "PlaceOfBirth": "",
    "FullName": "Ali Raza",
    "CountryOfResidence": "PK",
    "Nationality": ""
  },
  "Type": "individual"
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
  const [aligned, setAligned] = useState<AlignResult | null>(null);
  // King: default half-half, lekin har box ke liye full visibility option.
  const [expanded, setExpanded] = useState<'expected' | 'actual' | null>(null);
  const paneRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const toggleFullscreen = (id: 'expected' | 'actual') => {
    const el = paneRefs.current[id];
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      setExpanded(id);
      el.requestFullscreen?.().catch(() => {});
    }
  };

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
    // King ka rule: payload order me na ho to pehle documentation ke hisaab
    // se sort karo, phir validation chalao.
    const align = alignToReference(exp.value, act.value, {
      typos: true, types: true, values: !ignoreValues,
      required: required.split(',').map((x) => x.trim()).filter(Boolean),
    });
    setAligned(align);
    setIssues(diffJson(exp.value, align.sorted, required.split(','), { ignoreValues, ignoreCase }));
    showOutput('Sorted payload (documentation order, original keys preserved)', JSON.stringify(align.sorted, null, 2));
    setNotice('Step 1: payload documentation order me sort ho gaya. Step 2: validation sorted payload par chali.');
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

  const exportPng = () => {
    if (!aligned) return;
    const rows = aligned.rows;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const lh = 31, pad = 35, gap = 22;
    ctx.font = '22px monospace';
    const longest = Math.max(55, ...rows.map((r) => Math.max(r.a.length, r.b.length + (r.note ? r.note.length + 5 : 0))));
    const panel = Math.min(3200, Math.max(900, longest * 14 + 52));
    const w = pad * 2 + panel * 2 + gap;
    const h = 222 + rows.length * lh + 100;
    if (w * h > 80e6 || h > 30000) { setError('This comparison is too large for a single PNG. Compare a smaller payload.'); return; }
    canvas.width = w; canvas.height = h;
    ctx.fillStyle = '#f1f5f9'; ctx.fillRect(0, 0, w, h);
    const t = (x: number, y: number, s: string, color = '#263348', f = '22px monospace') => {
      ctx.font = f; ctx.fillStyle = color; ctx.fillText(s, x, y);
    };
    t(pad, 57, 'JSON Diff Checker', '#102a43', 'bold 38px system-ui');
    t(pad, 94, 'Documentation JSON vs Request Payload (sorted to documentation order)', '#536579', '25px system-ui');
    t(pad, 130, 'Additional (struck through)   ·   Likely typo (red)   ·   Not sent (neutral)   ·   Case differences (note)', '#526477', '20px system-ui');
    const right = pad + panel + gap;
    for (const [x, title] of [[pad, 'DOCUMENTATION JSON'], [right, 'REQUEST PAYLOAD']] as const) {
      ctx.fillStyle = '#fff'; ctx.fillRect(x, 154, panel, h - 235);
      ctx.fillStyle = '#dce9f7'; ctx.fillRect(x, 154, panel, 51);
      t(x + 17, 188, title, '#193653', 'bold 24px system-ui');
    }
    const colors: Record<string, [string, string]> = {
      extra: ['#edf1f5', '#526477'], typo: ['#fee2e2', '#b91c1c'], required: ['#fee2e2', '#b91c1c'],
      omitted: ['#f1f5f9', '#64748b'], type: ['#fff3cc', '#82521a'], value: ['#fff3cc', '#82521a'],
    };
    rows.forEach((r, i) => {
      const y = 230 + i * lh;
      const col = colors[r.status];
      if (col) { ctx.fillStyle = col[0]; ctx.fillRect(right + 5, y - 23, panel - 10, 29); }
      t(pad + 15, y, r.a, r.leftStatus ? '#718096' : '#263348');
      t(right + 15, y, r.b, col ? col[1] : '#263348', r.status === 'typo' ? 'bold 22px monospace' : '22px monospace');
      if (r.status === 'extra') {
        ctx.font = '22px monospace';
        const lead = r.b.length - r.b.trimStart().length;
        ctx.strokeStyle = '#526477'; ctx.lineWidth = 2; ctx.beginPath();
        ctx.moveTo(right + 15 + ctx.measureText(r.b.slice(0, lead)).width, y - 7);
        ctx.lineTo(right + 15 + ctx.measureText(r.b).width, y - 7);
        ctx.stroke();
      }
      if (r.note) {
        ctx.font = '18px system-ui';
        const size = ctx.measureText(r.note).width;
        t(Math.max(right + panel - size - 15, right + 15 + r.b.length * 13.3 + 18), y, r.note,
          r.status === 'typo' || r.status === 'required' ? '#b91c1c' : r.status === 'case' ? '#96641d' : '#64748b', '18px system-ui');
      }
    });
    t(pad, h - 40, 'Sorted to documentation order first, then validated. Original payload spelling and values retained.', '#536579', '20px system-ui');
    canvas.toBlob((blob) => {
      if (!blob) { setError('Could not export PNG.'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'JSON_Payload_Comparison.png'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('PNG exported.');
    }, 'image/png');
  };

  const pane = (
    id: 'expected' | 'actual',
    label: string,
    value: string,
    setter: (s: string) => void,
    placeholder: string,
  ) => {
    const isFull = expanded === id;
    return (
    <div
      ref={(el) => { paneRefs.current[id] = el; }}
      style={{
        flex: isFull ? '1 1 100%' : '1 1 320px', minWidth: 0,
        display: expanded && !isFull ? 'none' : 'block',
        background: 'var(--bg, #fff)', padding: isFull ? '0.25rem' : 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: 6, flexWrap: 'wrap' }}>
        <span className="opt-label">{label}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem' }}>
          <button
            type="button" className="btn secondary"
            style={{ padding: '0.25rem 0.65rem', fontSize: '0.8rem' }}
            aria-pressed={isFull}
            title={isFull ? 'Back to half screen' : 'Show this box full width'}
            onClick={() => setExpanded(isFull ? null : id)}
          >
            {isFull ? '⧉ Half view' : '⛶ Full view'}
          </button>
          <button
            type="button" className="btn secondary"
            style={{ padding: '0.25rem 0.65rem', fontSize: '0.8rem' }}
            title="Open this box in full screen (Esc to exit)"
            onClick={() => toggleFullscreen(id)}
          >
            Full screen
          </button>
        </span>
      </div>
      <textarea
        value={value}
        onChange={(e) => setter(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        rows={isFull ? 28 : 16}
        style={{
          width: '100%', boxSizing: 'border-box', fontFamily: 'ui-monospace, Menlo, monospace',
          fontSize: '0.82rem', padding: '0.75rem', border: '1px solid var(--line)',
          borderRadius: 10, background: 'var(--bg-soft)', color: 'inherit', resize: 'vertical',
          height: isFull ? '68vh' : undefined,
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
  };

  return (
    <div className="widget widget-wide">
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        {pane('expected', 'Documentation / expected JSON', expectedText, setExpectedText, 'Paste the documented example JSON here…')}
        {pane('actual', 'Actual payload JSON', actualText, setActualText, 'Paste the request/response payload you actually sent…')}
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
        <button
          className="btn secondary"
          onClick={() => { setExpectedText(''); setActualText(''); setIssues(null); setAligned(null); setOutput(null); setError(null); setNotice(null); }}
        >
          Clear
        </button>
      </div>

      <details style={{ marginTop: '1rem', border: '1px solid var(--line)', borderRadius: 10, padding: '0.75rem 1rem' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
          Advance options <span className="opt-hint">(auto-fix, schema, TypeScript, JSONPath, ignore rules)</span>
        </summary>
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

      </details>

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

      {aligned && (
        <div style={{ marginTop: '1.25rem' }}>
          <div className="opt-label" style={{ marginBottom: 6 }}>
            Side-by-side comparison — aligned by documentation order
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
            {([['matched', 'Matched keys'], ['extra', 'Additional'], ['typo', 'Likely typos'], ['case', 'Case differences'], ['omitted', 'Not sent'], ['required', 'Required missing'], ['type', 'Type changes'], ['value', 'Value changes']] as const).map(([k, label]) => (
              <span key={k} style={{
                padding: '0.2rem 0.65rem', borderRadius: 999, fontSize: '0.82rem', fontWeight: 700,
                background: k === 'typo' || k === 'required' ? '#fee2e2' : k === 'case' ? '#fef3c7' : '#e2e8f0',
                color: k === 'typo' || k === 'required' ? '#b91c1c' : k === 'case' ? '#92400e' : '#334155',
                textDecoration: k === 'extra' ? 'line-through' : 'none',
              }}>{label}: {aligned.counts[k]}</span>
            ))}
            <button className="btn secondary" style={{ padding: '0.25rem 0.7rem', fontSize: '0.82rem' }} onClick={exportPng}>Export PNG</button>
          </div>
          <div style={{ overflow: 'auto', maxHeight: '65vh', border: '1px solid var(--line)', borderRadius: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', minWidth: 760, background: '#e9eff7', fontWeight: 700, fontSize: '0.82rem' }}>
              <div style={{ padding: '0.6rem 1rem' }}>DOCUMENTATION JSON</div>
              <div style={{ padding: '0.6rem 1rem', borderLeft: '1px solid #cdd8e6' }}>REQUEST PAYLOAD (sorted)</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', minWidth: 760 }}>
              {aligned.rows.map((row, i) => {
                const bg = row.status === 'extra' ? '#edf1f5'
                  : row.status === 'typo' || row.status === 'required' ? '#ffeded'
                  : row.status === 'omitted' ? '#f7f9fc'
                  : row.status === 'type' || row.status === 'value' ? '#fff7da' : 'transparent';
                const fg = row.status === 'typo' || row.status === 'required' ? '#b91c1c' : 'inherit';
                const cell: React.CSSProperties = {
                  fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '0.8rem', lineHeight: 1.8,
                  padding: '0 0.8rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minHeight: 24,
                  display: 'flex', alignItems: 'baseline', gap: 8,
                };
                return [
                  <div key={`a${i}`} style={{ ...cell, color: row.leftStatus ? '#68788a' : 'inherit', background: row.leftStatus === 'required' ? '#ffeded' : 'transparent' }}>
                    <span>{row.a}</span>
                  </div>,
                  <div key={`b${i}`} style={{ ...cell, borderLeft: '1px solid #e2e7ef', background: bg, color: fg }}>
                    <span style={{ textDecoration: row.status === 'extra' ? 'line-through' : 'none', fontWeight: row.status === 'typo' ? 700 : 400 }}>{row.b}</span>
                    {row.note && <span style={{ marginLeft: 'auto', fontSize: '0.72rem', whiteSpace: 'nowrap', color: fg === '#b91c1c' ? fg : '#6b7a8e' }}>{row.note}</span>}
                  </div>,
                ];
              })}
            </div>
          </div>
          <p style={{ color: '#64748b', fontSize: '0.88rem', marginTop: '0.5rem' }}>
            Additional keys are struck through. Suspected spelling errors are red. Unsent
            fields are not assumed required. Original payload keys and values are preserved.
          </p>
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
