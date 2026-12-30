import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { parse } from 'jsonc-parser';
import FUAFormat from '../modelsTypeScript/FUAFormat';
import { visitMapping } from './mappingUtils';

function visit(identifiers: unknown, preferredName: object | null = null) {
    return visitMapping({ payload: { patient: { identifiers, person: { preferredName } } } });
}

function values(mapping: ReturnType<typeof visitMapping>, name: string) {
    const section = mapping.pages[0].sections.find(s => s.codeName === 'Patient Data');
    const field = section?.fields.find(f => f.codeName === name);
    if (!field || !field.mappings) throw new Error('Expected patient field ' + name);
    return field.mappings.map((cell: {valueToPut?: string}) => cell.valueToPut);
}

const dni = { identifier: '00112233', identifierType: { name: 'DNI' } };
const history = { identifier: 'QA-004', identifierType: { name: 'N° Historia Clínica' } };

describe('FUA patient identity', () => {
    test('reads structured identifiers and preferredName from the OpenMRS visit', () => {
        const mapping = visit([history, dni], {
            givenName: ' Lucía ', middleName: 'María', familyName: 'Prueba', familyName2: 'Muñoz'
        });
        expect(values(mapping, 'Patient Identifiers')).toEqual(['DNI', '00112233']);
        expect(values(mapping, 'CLINIC HISTORY NUMBER')).toEqual(['QA-004']);
        expect(values(mapping, 'Firstname')).toEqual(['Lucía']);
        expect(values(mapping, 'Other names')).toEqual(['María']);
        expect(values(mapping, 'Paternal Lastname')).toEqual(['Prueba']);
        expect(values(mapping, 'Maternal Lastname')).toEqual(['Muñoz']);
        expect(values(mapping, 'Healthcare Coverage')[1]).toBe('???');
    });

    test('keeps display-only identifiers from earlier visits', () => {
        const mapping = visit([{ display: 'DNI = 00000000' }, { display: 'N° Historia Clínica = QA001' }]);
        expect(values(mapping, 'Patient Identifiers')).toEqual(['DNI', '00000000']);
        expect(values(mapping, 'CLINIC HISTORY NUMBER')).toEqual(['QA001']);
        expect(values(mapping, 'Healthcare Coverage')[1]).toBe('7-00000000');
    });

    test('never uses a different document type, a voided id, or the first conflicting number', () => {
        const wrong = { identifierType: { name: 'CE' }, identifier: '00112233', display: 'DNI = 00112233' };
        const voided = { ...dni, voided: true, identifier: '00998877' };
        const second = { ...dni, identifier: '00000022' };
        for (const ids of [[wrong, voided], [dni, second], [second, dni], [{ ...dni, identifier: '123' }]]) {
            expect(values(visit(ids), 'Patient Identifiers')).toEqual(['???', '???']);
        }
        expect(values(visit([dni, dni, voided]), 'Patient Identifiers')).toEqual(['DNI', '00112233']);
    });

    test('does not keep identity across two previews or missing fields', () => {
        const first = visit([dni], { givenName: 'Prueba Primera' });
        const next = visit([null, history], { givenName: 'Prueba Segunda' });
        const missing = visit(null);
        expect(values(first, 'Firstname')).toEqual(['Prueba Primera']);
        expect(values(first, 'CLINIC HISTORY NUMBER')).toEqual(['???']);
        expect(values(next, 'Firstname')).toEqual(['Prueba Segunda']);
        expect(values(next, 'Other names')).toEqual(['']);
        expect(values(next, 'Patient Identifiers')).toEqual(['???', '???']);
        expect(values(missing, 'Firstname')).toEqual(['']);
        expect(values(missing, 'CLINIC HISTORY NUMBER')).toEqual(['???']);
    });

    test('renders the actual template with literal text, preserving accents and punctuation', async () => {
        const mapping = visit([{ ...history, identifier: 'A&B' }, dni], { givenName: "Inés <QA> & O'Neil" });
        const form = new FUAFormat(parse(readFileSync('src/utils/FUA_Schema_Examples/FUA_1.0.jsonc', 'utf8')));
        const html = await form.renderHtmlContent(false, mapping);
        expect(html).toContain("Inés &lt;QA&gt; &amp; O'Neil");
        expect(html).toContain('A&amp;B');
        expect(html).toContain('00112233');
        expect(html).not.toContain('<QA>');
    });
});
