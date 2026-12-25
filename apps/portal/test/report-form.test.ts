import '@angular/compiler';
import { expect, it } from 'vitest';
import type { Report } from '../src/app/core/models.ts';
import { reportForm, rowGroup, SECTIONS, toReport } from '../src/app/review/report-form.ts';

const report: Report = {
  property: { parcel: '014-2201', address: '12 Mill Avenue', county: 'Essex' },
  taxes: { year: 2026, amountDueCents: 125050, status: 'due' },
  deeds: [{ instrument: '2019-004211', grantor: 'A', grantee: 'B', recordedOn: '2019-03-27' }],
  liens: [{ holder: 'Old Mill Bank', amountCents: 20000000 }],
  judgments: [],
  missing: ['court'],
  notes: 'checked',
};

it('turns a report into a form and back without changing it', () => {
  expect(toReport(reportForm(report), report.missing)).toEqual(report);
});

it('marks a wrong amount and an incomplete new row', () => {
  const form = reportForm(report);
  form.controls.taxes.controls.amount.setValue('12,5');
  expect(form.controls.taxes.controls.amount.errors).toEqual({ money: true });
  form.controls.judgments.push(rowGroup(SECTIONS[2].columns));
  expect(form.controls.judgments.valid).toBe(false);
});
