import {
  type AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import type { Report } from '../core/models';

export interface Column {
  key: string;
  label: string;
  type: 'text' | 'date' | 'money';
}
/** The repeated sections of a report. The editor renders its tables and builds its controls from this list. */
export const SECTIONS = [
  {
    key: 'deeds',
    title: 'Deeds',
    columns: [
      { key: 'instrument', label: 'Instrument', type: 'text' },
      { key: 'grantor', label: 'Grantor', type: 'text' },
      { key: 'grantee', label: 'Grantee', type: 'text' },
      { key: 'recordedOn', label: 'Recorded', type: 'date' },
    ],
  },
  {
    key: 'liens',
    title: 'Liens',
    columns: [
      { key: 'holder', label: 'Holder', type: 'text' },
      { key: 'amountCents', label: 'Amount (USD)', type: 'money' },
    ],
  },
  {
    key: 'judgments',
    title: 'Judgments',
    columns: [
      { key: 'caseNumber', label: 'Case', type: 'text' },
      { key: 'debtor', label: 'Debtor', type: 'text' },
      { key: 'amountCents', label: 'Amount (USD)', type: 'money' },
      { key: 'filedOn', label: 'Filed', type: 'date' },
    ],
  },
] as const satisfies readonly { key: 'deeds' | 'liens' | 'judgments'; title: string; columns: readonly Column[] }[];

type SectionKey = (typeof SECTIONS)[number]['key'];
type Row = Record<string, string | number>;

const money = (control: AbstractControl): ValidationErrors | null =>
  /^\d+(\.\d{1,2})?$/.test(String(control.value)) ? null : { money: true };
const instrument = Validators.pattern(/^\d{4}-\d{6}$/);
const text = (value: string, ...extra: ReturnType<typeof Validators.pattern>[]) =>
  new FormControl(value, { nonNullable: true, validators: [Validators.required, ...extra] });
const dollars = (cents: number) => (cents / 100).toFixed(2);
const cents = (value: unknown) => Math.round(Number(value) * 100);

export function rowGroup(columns: readonly Column[], row: Row = {}): FormGroup {
  const controls = columns.map(({ key, type }) => {
    if (type === 'money')
      return [key, new FormControl(dollars(Number(row[key] ?? 0)), { nonNullable: true, validators: money })];
    return [key, text(String(row[key] ?? ''), ...(key === 'instrument' ? [instrument] : []))];
  });
  return new FormGroup(Object.fromEntries(controls));
}

export function reportForm(report: Report) {
  const rows = (section: (typeof SECTIONS)[number]) =>
    new FormArray((report[section.key] as Row[]).map((row) => rowGroup(section.columns, row)));
  return new FormGroup({
    property: new FormGroup({
      parcel: text(report.property.parcel),
      address: text(report.property.address),
      county: text(report.property.county),
    }),
    taxes: new FormGroup({
      year: new FormControl(report.taxes?.year ?? new Date().getFullYear(), {
        nonNullable: true,
        validators: [Validators.required, Validators.min(1900)],
      }),
      amount: new FormControl(dollars(report.taxes?.amountDueCents ?? 0), { nonNullable: true, validators: money }),
      status: text(report.taxes?.status ?? 'due'),
    }),
    deeds: rows(SECTIONS[0]),
    liens: rows(SECTIONS[1]),
    judgments: rows(SECTIONS[2]),
    notes: new FormControl(report.notes, { nonNullable: true, validators: Validators.maxLength(2000) }),
  });
}
export type ReportForm = ReturnType<typeof reportForm>;

/** Back to the shape of the JSON Schema: money in cents again. */
export function toReport(form: ReportForm, missing: string[]): Report {
  const { property, taxes, notes } = form.getRawValue();
  const rows = (key: SectionKey, columns: readonly Column[]) =>
    form.controls[key].getRawValue().map((row) => {
      const values = row as Row;
      return Object.fromEntries(columns.map((c) => [c.key, c.type === 'money' ? cents(values[c.key]) : values[c.key]]));
    });
  return {
    property,
    taxes: {
      year: Number(taxes.year),
      amountDueCents: cents(taxes.amount),
      status: taxes.status as NonNullable<Report['taxes']>['status'],
    },
    deeds: rows('deeds', SECTIONS[0].columns) as Report['deeds'],
    liens: rows('liens', SECTIONS[1].columns) as Report['liens'],
    judgments: rows('judgments', SECTIONS[2].columns) as Report['judgments'],
    missing,
    notes,
  };
}
