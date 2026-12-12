import { describe, expect, it } from 'vitest';
import { parseFocusDate, parseRow, resolveHeader } from '../../src/services/focusParser.service.js';
import { HttpError } from '../../src/utils/httpError.js';

const HEADER_1_0 = [
  'ChargePeriodStart',
  'ChargePeriodEnd',
  'ProviderName',
  'ServiceName',
  'ChargeCategory',
  'EffectiveCost',
  'BillingCurrency',
  'BilledCost',
  'Tags',
];

function header(names) {
  return resolveHeader(names);
}

function row(values) {
  return parseRow(values, header(HEADER_1_0));
}

describe('resolveHeader', () => {
  it('accepts a FOCUS 1.0 header with ProviderName', () => {
    const h = header(HEADER_1_0);
    expect(h.providerColumn).toBe('ProviderName');
    expect(h.focusVersionHint).toBe('1.0/1.1');
    expect(h.columns.serviceName).toBe(3);
  });

  it('accepts ServiceProviderName and prefers it when both are present', () => {
    const h = header([...HEADER_1_0, 'ServiceProviderName']);
    expect(h.providerColumn).toBe('ServiceProviderName');
    expect(h.focusVersionHint).toBe('1.2+');
    expect(h.columns.provider).toBe(HEADER_1_0.length);
  });

  it('ignores case, surrounding spaces and a BOM', () => {
    const h = header(['﻿chargeperiodstart', ' ChargePeriodEnd ', 'PROVIDERNAME', 'servicename', 'ChargeCategory', 'effectivecost', 'BillingCurrency']);
    expect(h.columns.chargePeriodStart).toBe(0);
    expect(h.columns.provider).toBe(2);
    expect(h.columns.effectiveCost).toBe(5);
  });

  it('names every missing required column, including the provider', () => {
    let error;
    try {
      header(['ChargePeriodStart', 'ChargePeriodEnd', 'ChargeCategory', 'BillingCurrency']);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(HttpError);
    expect(error.status).toBe(400);
    expect(error.details.missing).toEqual(['ServiceName', 'EffectiveCost', 'ProviderName or ServiceProviderName']);
    expect(error.message).toBe(
      'Missing required FOCUS columns: ServiceName, EffectiveCost, ProviderName or ServiceProviderName',
    );
    expect(error.details.found).toEqual(['ChargePeriodStart', 'ChargePeriodEnd', 'ChargeCategory', 'BillingCurrency']);
  });
});

describe('parseFocusDate', () => {
  it.each([
    ['2024-09-18 22:00:00', '2024-09-18T22:00:00.000Z'],
    ['2024-09-18T22:00:00Z', '2024-09-18T22:00:00.000Z'],
    ['2024-09-18T22:00:00+05:30', '2024-09-18T16:30:00.000Z'],
    ['2024-09-18', '2024-09-18T00:00:00.000Z'],
  ])('reads %s as UTC unless a zone is given', (input, iso) => {
    expect(parseFocusDate(input).toISOString()).toBe(iso);
  });

  it('returns null for something that is not a date', () => {
    expect(parseFocusDate('18/09/2024')).toBeNull();
    expect(parseFocusDate('2024-13-45 00:00:00')).toBeNull();
  });
});

describe('parseRow', () => {
  const good = ['2024-09-18 22:00:00', '2024-09-18 23:00:00', 'AWS', 'Amazon SQS', 'Usage', '0.0000008', 'usd', 'NULL', '{"env": "dev", "n": 3}'];

  it('maps a good row, upper-casing currency, parsing tags and dropping NULLs', () => {
    expect(row(good)).toEqual({
      record: {
        provider: 'AWS',
        chargePeriodStart: new Date('2024-09-18T22:00:00Z'),
        chargePeriodEnd: new Date('2024-09-18T23:00:00Z'),
        serviceName: 'Amazon SQS',
        chargeCategory: 'Usage',
        effectiveCost: 0.0000008,
        currency: 'USD',
        tags: { env: 'dev', n: '3' },
      },
    });
  });

  it('keeps negative and quoted numbers', () => {
    const values = [...good];
    values[5] = '-0.000026';
    expect(row(values).record.effectiveCost).toBe(-0.000026);
  });

  it('treats "" like NULL', () => {
    const values = [...good];
    values[1] = '';
    expect(row(values).record).not.toHaveProperty('chargePeriodEnd');
  });

  it('rejects a row with an empty required value', () => {
    const values = [...good];
    values[3] = 'NULL';
    expect(row(values)).toEqual({ error: 'ServiceName is empty' });
  });

  it('rejects a bad date, a bad cost and a bad currency, listing each', () => {
    const values = [...good];
    values[0] = 'yesterday';
    values[5] = 'abc';
    values[6] = 'dollars';
    expect(row(values).error).toBe(
      'ChargePeriodStart "yesterday" is not a valid date; EffectiveCost "abc" is not a valid number; BillingCurrency "dollars" is not a valid currency',
    );
  });

  it('rejects a row with no provider', () => {
    const values = [...good];
    values[2] = '';
    expect(row(values).error).toBe('provider is empty');
  });

  it('drops unreadable optional values instead of rejecting the row', () => {
    const values = [...good];
    values[7] = 'n/a';
    values[8] = '{not json';
    const { record } = row(values);
    expect(record).not.toHaveProperty('billedCost');
    expect(record).not.toHaveProperty('tags');
  });
});
