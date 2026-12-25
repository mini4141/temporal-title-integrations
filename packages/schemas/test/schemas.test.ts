import { expect, it } from 'vitest';
import { assertValid, type Report } from '../src/index.ts';

const report: Report = {
  property: { parcel: '014-2201', address: '12 Mill Avenue', county: 'Essex' },
  taxes: { year: 2026, amountDueCents: 125050, status: 'due' },
  deeds: [{ instrument: '2019-004211', grantor: 'A', grantee: 'B', recordedOn: '2019-03-27' }],
  liens: [],
  judgments: [],
  missing: [],
  notes: '',
};

it('accepts a complete report', () => {
  expect(() => assertValid('report', report)).not.toThrow();
});

it('names the field that is wrong', () => {
  const broken = { ...report, deeds: [{ ...report.deeds[0], recordedOn: '27.03.2019' }] };
  expect(() => assertValid('report', broken)).toThrow('/deeds/0/recordedOn');
});
