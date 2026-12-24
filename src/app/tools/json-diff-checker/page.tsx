import Link from 'next/link';
import type { Metadata } from 'next';
import JsonDiff from '@/components/JsonDiff';
import AiSummarize from '@/components/AiSummarize';
import { BRAND } from '@/lib/converters/registry';
import { SITE_URL } from '@/lib/site';
import { ldScript, webApplicationJsonLd, faqPageJsonLd, breadcrumbJsonLd, howToJsonLd } from '@/lib/jsonld';

export const metadata: Metadata = {
  title: 'JSON Diff Checker, Formatter & Validator — Compare and Auto-Fix JSON Online, Free',
  description:
    'Compare documentation JSON against your actual API payload free: extra undocumented fields, spelling mistakes like "Emil" for "email", missing fields, PascalCase vs camelCase, null values, required-field checks — plus formatter, validator, minifier, repair, auto-fix, JSON Schema, TypeScript types and a JSONPath finder. Runs 100% in your browser — nothing is uploaded.',
  alternates: { canonical: '/tools/json-diff-checker/' },
};

const FAQS = [
  {
    q: 'What does the JSON diff checker compare?',
    a: 'Paste the documented example JSON on the left and the payload you actually sent (or received) on the right. The checker walks both objects field by field and lists every difference: extra fields that are not in the documentation, documented fields missing from the payload, likely spelling mistakes, letter-case differences, null or empty values, type differences and value differences.',
  },
  {
    q: 'Can it catch a misspelled field name?',
    a: 'Yes. If a payload key is close to a documented key but not identical — for example "Emil" instead of "email" — it is flagged as a spelling mistake with the expected name, instead of being reported as one extra field plus one missing field. APIs usually ignore unknown fields silently, so a typo like this means your data never arrives.',
  },
  {
    q: 'Does PascalCase vs camelCase matter?',
    a: 'It depends on the API. Some accept any case, many are strictly case-sensitive, so "FullName" and "fullName" are different fields. The checker flags every case-only difference separately so you can confirm with the API provider instead of guessing.',
  },
  {
    q: 'How do required fields work?',
    a: 'Type comma-separated paths such as "type, basicInfo.fullName" and the checker verifies each one exists in the payload and is not null or empty. The lookup is case-insensitive, so a required field sent as "FullName" still counts as present — the case difference itself is reported separately.',
  },
  {
    q: 'Are my JSON files uploaded anywhere?',
    a: `No. Like every tool on ${BRAND}, the comparison runs entirely in your browser. API payloads often contain personal data, so nothing you paste or upload here ever leaves your device.`,
  },
  {
    q: 'Is the JSON diff checker really free?',
    a: `Yes — free forever, no sign-up, no limits. Compare as many payloads as you need while debugging an integration.`,
  },
];

const HOWTO_STEPS = [
  {
    name: 'Paste the documentation JSON',
    text: 'Copy the example request from the API documentation into the left box, or upload it as a .json file.',
  },
  {
    name: 'Paste your actual payload',
    text: 'Put the JSON you really sent (or the response you received) in the right box, by pasting or uploading a .json file.',
  },
  {
    name: 'List required fields',
    text: 'Add the mandatory paths from the docs, comma-separated — for example "type, basicInfo.fullName" — so missing or empty required fields are called out.',
  },
  {
    name: 'Compare and fix',
    text: 'Hit "Compare JSON". Spelling mistakes and missing required fields come first, then extra undocumented fields, missing optional fields, case differences, nulls and value differences — each with its full field path.',
  },
];

const USE_CASES = [
  {
    t: 'API integration debugging',
    d: 'The API returns a vague error or silently drops your data. Compare your payload against the documented example and see in seconds whether a field is misspelled, wrongly cased, null, or simply not part of the documented schema.',
  },
  {
    t: 'KYC / onboarding payloads',
    d: 'Identity and beneficiary APIs have deep nested schemas — basicInfo, identityInfo, contactInfo — where one typo ("Emil") or an undocumented extra field can fail validation. The checker maps the whole tree at once.',
  },
  {
    t: 'Checking a partner’s payload',
    d: 'A partner sends you JSON that does not match your spec. Paste your documented schema on the left and their payload on the right to get a precise, shareable list of what to fix.',
  },
  {
    t: 'Before/after a schema change',
    d: 'When an API version changes, diff the old example against the new one to spot renamed, removed or newly required fields before they break production.',
  },
];

const PAGE_URL = `${SITE_URL}/tools/json-diff-checker/`;

export default function JsonDiffPage() {
  return (
    <div className="wrap">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link> › <Link href="/categories/data">Data Converters</Link> › JSON Diff Checker
      </nav>

      <div className="page-head compact">
        <span className="pill">DATA TOOLS</span>
        <h1>Free JSON Diff Checker</h1>
        <p className="tool-tagline">
          Documentation vs payload diff · Auto-fix · Formatter, validator, repair, schema, TypeScript &amp; JSONPath · Free, private, no sign-up
        </p>
      </div>

      <JsonDiff />

      <AiSummarize
        summaryText={`Free JSON Diff Checker on ${BRAND}. TL;DR: paste the documented example JSON on the left and your actual API payload on the right (or upload .json files), list required field paths, and compare. It flags spelling mistakes like "Emil" instead of "email", extra undocumented fields, missing or omitted documented fields, PascalCase vs camelCase differences, null or empty values, type and value differences, and missing required fields — each with its full path. Everything runs in your browser, so payloads with personal data never leave your device.`}
      />

      <section className="prose">
        <p>
          APIs rarely tell you exactly what is wrong with a payload — they return a generic
          error, or worse, accept the request and silently ignore the fields they do not
          recognise. This checker compares your payload against the documented example
          field by field, so a misspelled key, an undocumented extra, or a PascalCase
          field where the docs say camelCase shows up immediately. Free forever, no
          sign-up, and your JSON never leaves your device.
        </p>
        <h2>How to compare two JSON files</h2>
        <div className="steps">
          {HOWTO_STEPS.map((s, i) => (
            <div className="step" key={s.name} id={`step-${i + 1}`}>
              <div className="s-t">{s.name}</div>
              <div className="s-d">{s.text}</div>
            </div>
          ))}
        </div>

        <h2>What each colour means</h2>
        <p>
          <strong>Red</strong> is what breaks integrations: spelling mistakes (a payload key
          that is nearly a documented key, like &quot;Emil&quot; for &quot;email&quot;) and required
          fields that are missing, null or empty. <strong>Grey, struck through</strong> marks
          extra fields your payload sends that the documentation never mentions — harmless
          with some APIs, a validation error with strict ones. <strong>Light grey</strong> is
          documented fields omitted from your payload, usually optional. <strong>Amber</strong>{' '}
          flags letter-case differences (PascalCase vs camelCase) and null/empty values
          where the documentation shows real data. <strong>Blue</strong> is plain value
          differences, useful when the two sides should be identical.
        </p>

        <h2>More than a diff: the JSON tools developers search for most</h2>
        <p>
          The most-searched JSON tools are the formatter/beautifier, the validator
          (JSONLint-style, with line and column errors), the minifier, and the diff
          checker — so they are all built in here, on both boxes: <strong>Format</strong>,{' '}
          <strong>Minify</strong>, <strong>Sort keys</strong> for stable diffs, <strong>Repair</strong> for
          trailing commas, single quotes, unquoted keys and comments, and{' '}
          <strong>Validate</strong> with duplicate-key detection. On top of the diff itself,{' '}
          <strong>Auto-fix payload</strong> renames misspelled and wrongly-cased fields to the
          documented names (and can drop extra fields or add missing ones as null), then
          lets you copy or download the corrected JSON. You can also generate a{' '}
          <strong>JSON Schema</strong> or <strong>TypeScript interface</strong> from your payload, check
          its stats, and find any field with the <strong>JSONPath finder</strong> ($.a.b,
          $.items[*], $..email). For conversions, see{' '}
          <Link href="/convert/json-to-csv">JSON to CSV</Link> and{' '}
          <Link href="/convert/json-to-yaml">JSON to YAML</Link>.
        </p>

        <h2>When to use the JSON diff checker</h2>
        {USE_CASES.map((u) => (
          <div key={u.t} className="use-case">
            <div className="s-t">{u.t}</div>
            <p>{u.d}</p>
          </div>
        ))}

        <h2>One practical tip</h2>
        <p>
          Confirm three things with the API provider before you go live: whether field
          names are <strong>case-sensitive</strong>, whether <strong>null</strong> is accepted or the
          field should be omitted entirely, and the exact format for values like country
          (a code such as &quot;PK&quot; versus a full name). Those three answers prevent most
          silent data loss.
        </p>

        <h2>JSON diff checker — FAQs</h2>
        {FAQS.map((f) => (
          <details key={f.q} className="faq">
            <summary>{f.q}</summary>
            <div className="faq-a">{f.a}</div>
          </details>
        ))}

        <h2>More free data tools</h2>
        <p>
          Working with JSON beyond comparing? Try{' '}
          <Link href="/convert/json-to-csv">JSON to CSV</Link>,{' '}
          <Link href="/convert/csv-to-json">CSV to JSON</Link> and{' '}
          <Link href="/convert/json-to-yaml">JSON to YAML</Link>, browse{' '}
          <Link href="/categories/data">all data converters</Link>, or see{' '}
          <Link href="/all-converters">every converter</Link> on {BRAND} — all free, all
          on-device.
        </p>
      </section>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ldScript(
          webApplicationJsonLd(
            {
              id: 'json-diff-checker',
              title: 'JSON Diff Checker',
              description:
                'Free JSON diff checker: compare documentation JSON against an actual API payload to find extra undocumented fields, spelling mistakes, missing fields, case differences, null values and missing required fields. 100% in your browser.',
            },
            '/tools/json-diff-checker/'
          )
        )}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={ldScript(faqPageJsonLd(FAQS))} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ldScript(
          breadcrumbJsonLd([
            { name: 'Home', url: `${SITE_URL}/` },
            { name: 'Data Converters', url: `${SITE_URL}/categories/data/` },
            { name: 'JSON Diff Checker', url: PAGE_URL },
          ])
        )}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ldScript(
          howToJsonLd('How to compare two JSON files', 'Compare documentation JSON against an actual payload to find extra, missing, misspelled and wrongly-cased fields, entirely in your browser.', HOWTO_STEPS, PAGE_URL)
        )}
      />
    </div>
  );
}
