import { Ajv2020 } from 'ajv/dist/2020.js';
import formats from 'ajv-formats';
import courtSchema from './court.schema.json' with { type: 'json' };
import recordsSchema from './records.schema.json' with { type: 'json' };
import reportSchema from './report.schema.json' with { type: 'json' };
import taxSchema from './tax.schema.json' with { type: 'json' };

export const PROVIDERS = ['tax', 'records', 'court'] as const;
export type Provider = (typeof PROVIDERS)[number];

export interface TaxRecord {
  year: number;
  amountDueCents: number;
  status: 'paid' | 'due' | 'delinquent';
}
export interface Deed {
  instrument: string;
  grantor: string;
  grantee: string;
  recordedOn: string;
}
export interface Lien {
  holder: string;
  amountCents: number;
}
export interface Judgment {
  caseNumber: string;
  debtor: string;
  amountCents: number;
  filedOn: string;
}
export interface Normalized {
  tax: TaxRecord;
  records: { deeds: Deed[]; liens: Lien[] };
  court: { judgments: Judgment[] };
}
export interface Report {
  property: { parcel: string; address: string; county: string };
  taxes: TaxRecord | null;
  deeds: Deed[];
  liens: Lien[];
  judgments: Judgment[];
  missing: Provider[];
  notes: string;
}

/** The answer has the wrong shape. Asking again would return the same answer, so this is never retried. */
export class MalformedPayload extends Error {
  override name = 'MalformedPayload';
}

const ajv = new Ajv2020({ allErrors: true });
formats.default(ajv);
const validators = {
  tax: ajv.compile(taxSchema),
  records: ajv.compile(recordsSchema),
  court: ajv.compile(courtSchema),
  report: ajv.compile(reportSchema),
};

export function assertValid(kind: keyof typeof validators, value: unknown): void {
  const validate = validators[kind];
  if (validate(value)) return;
  const reasons = (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`);
  throw new MalformedPayload(`${kind}: ${reasons.join('; ')}`);
}

export { reportSchema };
