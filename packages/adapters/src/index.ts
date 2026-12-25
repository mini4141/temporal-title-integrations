import { assertValid, MalformedPayload, type Normalized, type Provider } from '@title/schemas';
import { XMLParser } from 'fast-xml-parser';

/** What the provider answered, byte for byte. Stored once and never changed. */
export interface RawPayload {
  protocol: 'rest' | 'graphql' | 'soap';
  contentType: string;
  body: string;
}
export interface Lookup {
  parcel: string;
  correlationId: string;
}
interface Adapter<P extends Provider> {
  protocol: RawPayload['protocol'];
  request(baseUrl: string, lookup: Lookup): Request;
  normalize(body: string): Normalized[P];
}

const headers = (lookup: Lookup, extra: Record<string, string> = {}) => ({
  'x-correlation-id': lookup.correlationId,
  ...extra,
});

const tax: Adapter<'tax'> = {
  protocol: 'rest',
  request: (baseUrl, lookup) =>
    new Request(`${baseUrl}/parcels/${encodeURIComponent(lookup.parcel)}/taxes`, { headers: headers(lookup) }),
  normalize: (body) => {
    const answer = JSON.parse(body);
    return { year: answer.tax_year, amountDueCents: cents(answer.amount_due), status: answer.standing?.toLowerCase() };
  },
};

const RECORDS_QUERY = `query Records($parcel: ID!) {
  parcel(id: $parcel) {
    deeds { instrumentNo grantor grantee recorded }
    encumbrances { holder amount }
  }
}`;

const records: Adapter<'records'> = {
  protocol: 'graphql',
  request: (baseUrl, lookup) =>
    new Request(`${baseUrl}/graphql`, {
      method: 'POST',
      headers: headers(lookup, { 'content-type': 'application/json' }),
      body: JSON.stringify({ query: RECORDS_QUERY, variables: { parcel: lookup.parcel } }),
    }),
  normalize: (body) => {
    const answer = JSON.parse(body);
    if (answer.errors?.length) throw new MalformedPayload(`records: ${answer.errors[0].message}`);
    const parcel = answer.data?.parcel;
    return {
      deeds: parcel?.deeds?.map((d: Record<string, string>) => ({
        instrument: d.instrumentNo,
        grantor: d.grantor,
        grantee: d.grantee,
        recordedOn: d.recorded,
      })),
      liens: parcel?.encumbrances?.map((e: Record<string, string>) => ({
        holder: e.holder,
        amountCents: cents(e.amount),
      })),
    };
  },
};

const xml = new XMLParser({ removeNSPrefix: true, parseTagValue: false, isArray: (name) => name === 'Judgment' });
const escapeXml = (text: string) => text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

const court: Adapter<'court'> = {
  protocol: 'soap',
  request: (baseUrl, lookup) =>
    new Request(`${baseUrl}/CourtRecords.asmx`, {
      method: 'POST',
      headers: headers(lookup, {
        'content-type': 'text/xml; charset=utf-8',
        soapaction: '"urn:court:SearchJudgments"',
      }),
      body: `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body><SearchJudgments xmlns="urn:court"><ParcelNumber>${escapeXml(lookup.parcel)}</ParcelNumber></SearchJudgments></soap:Body>
</soap:Envelope>`,
    }),
  normalize: (body) => {
    const response = xml.parse(body)?.Envelope?.Body?.SearchJudgmentsResponse;
    if (!response) throw new MalformedPayload('court: SearchJudgmentsResponse is missing');
    const rows: Record<string, string>[] = response.Result?.Judgment ?? [];
    return {
      judgments: rows.map((j) => ({
        caseNumber: j.CaseNumber as string,
        debtor: j.Debtor as string,
        amountCents: cents(j.Amount),
        filedOn: usDate(j.FiledOn),
      })),
    };
  },
};

const adapters: { [P in Provider]: Adapter<P> } = { tax, records, court };

export async function fetchRaw(provider: Provider, baseUrl: string, lookup: Lookup): Promise<RawPayload> {
  const adapter = adapters[provider];
  const response = await fetch(adapter.request(baseUrl, lookup), { signal: AbortSignal.timeout(5000) });
  const body = await response.text();
  if (!response.ok) throw new Error(`${provider} answered ${response.status}`);
  return { protocol: adapter.protocol, contentType: response.headers.get('content-type') ?? '', body };
}

/** Turns a raw answer into the common shape and checks it against its JSON Schema. */
export function normalize<P extends Provider>(provider: P, raw: RawPayload): Normalized[P] {
  let value: Normalized[P];
  try {
    value = adapters[provider].normalize(raw.body);
  } catch (err) {
    if (err instanceof MalformedPayload) throw err;
    throw new MalformedPayload(`${provider}: ${(err as Error).message}`);
  }
  assertValid(provider, value);
  return value;
}

/** "1,234.50" or 1234.5 to 123450. Anything else becomes NaN, which the schema rejects. */
function cents(amount: unknown): number {
  const text = String(amount ?? '').replaceAll(',', '');
  return /^\d+(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : Number.NaN;
}

/** The court system writes 03/27/2019. */
function usDate(text: string | undefined): string {
  const [, month, day, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text ?? '') ?? [];
  if (!year) return text ?? '';
  return Temporal.PlainDate.from({ year: Number(year), month: Number(month), day: Number(day) }).toString();
}

export * from './notify.ts';
