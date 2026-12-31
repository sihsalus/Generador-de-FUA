import { describe, expect, test } from '@jest/globals';
import { visitMapping } from './mappingUtils';

function values(payload: unknown, section: string, code: string) {
    for (const part of visitMapping({ payload }).pages[0].sections) {
        if (part.codeName !== section) continue;
        const field = part.fields.find(entry => entry.codeName === code);
        if (field?.mappings) return field.mappings.map(entry => 'valueToPut' in entry ? entry.valueToPut : null);
    }
    throw new Error('Missing ' + code);
}

const when = (startDatetime: unknown, name = 'Atención Ambulatoria') => ({ startDatetime, visitType: { name } });

describe('dates on the two FUA layouts', () => {
    test.each(['IPRESS Data', 'Visit Data'])('keeps date and time together in Lima under %s', section => {
        for (const date of ['2026-01-01T03:59:59.000Z', '2025-12-31T22:59:59-0500', '2025-12-31T22:59:59-05:00']) {
            expect(values(when(date), section, 'Visit Date')).toEqual(['31', '12', '2025']);
            expect(values(when(date), section, 'Visit Time')).toEqual(['22:59']);
        }
        expect(values(when('2026-01-01T00:00:00-0500'), section, 'Visit Time')).toEqual(['00:00']);
        expect(values(when('2024-02-29'), section, 'Visit Date')).toEqual(['29', '02', '2024']);
        expect(values(when('2024-02-29'), section, 'Visit Time')).toEqual(['']);
    });

    test('uses the exact, non-estimated civil birth date without timezone conversion', () => {
        const dob = (birthdateEstimated: unknown) => values({
            patient: { person: { birthdateEstimated, birthdate: '2020-01-01T00:00:00.000Z' } },
        }, 'Patient Data', 'BIRTHDATE');
        expect(dob(false)).toEqual(['01', '01', '2020']);
        for (const flag of [true, null, undefined, 'false']) expect(dob(flag)).toEqual(['', '', '']);
    });

    test.each(['2025-02-29', '2026-04-31', '2026-00-00', '2026-01-01T24:60:00Z',
        '2026-01-01T11:30:00', '', '2026', null, 11])('keeps invalid or incomplete %p off the page', value => {
        expect(values(when(value), 'Visit Data', 'Visit Date')).toEqual(['', '', '']);
        expect(values(when(value), 'Visit Data', 'Visit Time')).toEqual(['']);
    });

    test.each(['Hospitalización', 'Sesión Grupal Ambulatoria', 'other'])('does not use the start of %s as a discharge', name => {
        const input = when('2026-01-02T08:00:00.000-0500', name);
        expect(values(input, 'Visit Data', 'Visit Date')).toEqual(['', '', '']);
        expect(values(input, 'Visit Data', 'Visit Time')).toEqual(['']);
    });
});
