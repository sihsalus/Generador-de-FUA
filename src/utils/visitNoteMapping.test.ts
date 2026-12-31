import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { parse } from 'jsonc-parser';
import FUAFormat from '../modelsTypeScript/FUAFormat';
import { visitMapping } from './mappingUtils';

const visitType = { uuid: 'b1f0e8a1-9c5d-4f0e-8892-81f3140fbc09' };
const encounterType = { uuid: 'd7151f82-c1f3-4152-a605-2f9ea7414a79' };
const note = {
    encounterType, serviceCode: '056',
    diagnoses: ['P', 'D', 'R'].map((type, i) => ({ type, code: 'Z00' + i, description: 'Sintético <' + i + '>' })),
};

function cells(encounters: unknown[], uuid = visitType.uuid) {
    const page = visitMapping({ payload: { visitType: { uuid }, encounters } }).pages[0];
    function field(code: string) {
        for (const section of page.sections) {
            const hit = section.fields.find(item => item.codeName === code);
            if (hit) return hit;
        }
        throw new Error('Missing field ' + code);
    }
    const box = field('ATTENTION CODE')?.mappings[0] as { valueToPut?: string };
    const entries = field('Diagnostics Table')?.mappings as { row: number; column: number; valueToPut?: string }[];
    return {
        code: box.valueToPut,
        row: (index: number) => entries.filter(item => item.row === index).map(item => item.valueToPut),
        marks: entries.filter(item => item.valueToPut === 'X').map(item => [item.row, item.column]),
    };
}

describe('FUA outpatient note', () => {
    test.each(['056', '001', '301', '302', '303', '304', '305', '306'])('prints the selected service %s', serviceCode => {
        expect(cells([{ ...note, serviceCode }]).code).toBe(serviceCode);
    });

    test('keeps the order and the admission columns separate from discharge', () => {
        const form = cells([note]);
        expect(form.row(1)).toEqual(['P', 'D', 'R', 'CIE-10 INGRESO', 'D', 'R', 'CIE-10 EGRESO']);
        expect(form.marks).toEqual([[2, 3], [3, 4], [4, 5]]);
        expect(form.row(2)).toEqual(['Sintético <0>', 'X', '', '', 'Z000']);
        expect(form.row(4)).toEqual(['Sintético <2>', '', '', 'X', 'Z002']);
        expect(form.row(5)).toEqual(['', '', '', '', '']);
    });

    test('keeps the historical six-column layout separate from triage and discharge', () => {
        const page = visitMapping({ payload: { visitType, encounters: [note] } }).pages[0];
        const old = page.sections.find(s => s.codeName === 'Diagnostics data')?.fields.find(f => f.codeName === 'Basic Triage');
        const values = old?.mappings as { row: number; column: number; valueToPut?: string }[];
        expect(values.filter(entry => entry.row === 4).map(item => [item.column, item.valueToPut]))
            .toEqual([[2, 'Sintético <2>'], [3, 'R'], [4, 'Z002']]);
        expect(values.every(entry => entry.column < 5)).toBe(true);
    });

    test('requires one active note in an ambulatory visit', () => {
        for (const invalid of [
            cells([note], 'other'), cells([note, note]), cells([{ ...note, voided: true }]),
            cells([{ ...note, encounterType: { uuid: 'other' } }]), cells([null, {}]),
        ]) {
            expect(invalid.code).toBe('');
            expect(invalid.row(2).every(v => v === '')).toBe(true);
        }
        expect(cells([note, { ...note, voided: true }]).code).toBe('056');
    });

    test('does not infer service codes or types from numeric, text or legacy values', () => {
        for (const serviceCode of [56, '56', '5x6', undefined, '056 - Consulta', '0123']) {
            const diagnoses = [{ code: 'Z000', type: 'PROVISIONAL', description: 'Consulta de prueba' }];
            const view = cells([{ ...note, serviceCode, diagnoses }]);
            expect(view.code).toBe('');
            expect(view.row(2)).toEqual(['Consulta de prueba', '', '', '', 'Z000']);
        }
    });

    test('does not silently promote a secondary diagnosis or print a partial list', () => {
        const first = note.diagnoses[0];
        for (const diagnoses of [
            [first, first], [null, first], [...note.diagnoses, ...note.diagnoses],
            [{ ...first, voided: true }, note.diagnoses[1]], [{ ...first, code: 'test' }, note.diagnoses[1]],
        ]) {
            expect(cells([{ ...note, diagnoses }]).row(2).every(v => v === '')).toBe(true);
        }
    });

    test('renders text and codes on the real template without interpreting clinical text as HTML', async () => {
        const form = new FUAFormat(parse(readFileSync('src/utils/FUA_Schema_Examples/FUA_1.0.jsonc', 'utf8')));
        const html = await form.renderHtmlContent(false, visitMapping({ payload: { visitType, encounters: [note] } }));
        expect(html.includes('Sintético &lt;0&gt;')).toBe(true);
        expect(html.includes('Sintético <0>')).toBe(false);
        expect(html.includes('Z000')).toBe(true);
        expect(html.includes('CIE-10 INGRESO')).toBe(true);
    });
});
