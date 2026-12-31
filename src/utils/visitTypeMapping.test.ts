import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { parse } from 'jsonc-parser';
import FUAFormat from '../modelsTypeScript/FUAFormat';
import { visitMapping } from './mappingUtils';

const template = readFileSync('src/utils/FUA_Schema_Examples/FUA_1.0.jsonc', 'utf8');

function mapping(name: unknown) {
    return visitMapping({ payload: { visitType: name === null ? null : { name } } });
}

function cells(name: unknown, codeName: string) {
    const section = mapping(name).pages[0].sections.find(section => section.codeName === 'IPRESS Data');
    const table = section?.fields.find(field => field.codeName === codeName);
    if (!table?.mappings) throw new Error('Missing ' + codeName);
    return table.mappings.map(cell => {
        if (!('column' in cell && 'row' in cell && 'valueToPut' in cell)) throw new Error('Unmapped cell');
        return [cell.column, cell.row, cell.valueToPut];
    });
}

describe('FUA care checkboxes', () => {
    test.each([
        ['Atención Ambulatoria', 1],
        ['Consulta Ambulatoria', 1],
        ['Consulta Ambulatoria - Pediatría', 1],
        ['Referencia', 2],
        ['Consulta Por Referencia', 2],
        ['Consulta por referencia', 2],
        ['Emergencia', 3],
        ['Emergencia - Trauma Shock', 3],
    ] as const)('checks only the matching row for %s', (name, selected) => {
        expect(cells(name, 'Visit Type')).toEqual([1, 2, 3].map(row => [2, row, row === selected ? 'X' : '']));
        expect(cells(name, 'Visit Location Type')).toEqual([[2, 1, 'X'], [2, 2, '']]);
    });

    test('keeps an explicit extramural place separate from the type of care', () => {
        expect(cells('Atención Extramural', 'Visit Location Type')).toEqual([[2, 1, ''], [2, 2, 'X']]);
        expect(cells('Atención Extramural', 'Visit Type')).toEqual([[2, 1, ''], [2, 2, ''], [2, 3, '']]);
    });

    test.each([null, '', 'Emergencia sin confirmar', 'Referencia cancelada', 7])(
        'does not fill an unsupported or missing visit type %p', name => {
            expect(cells(name, 'Visit Type')).toEqual([[2, 1, ''], [2, 2, ''], [2, 3, '']]);
            expect(cells(name, 'Visit Location Type')).toEqual([[2, 1, ''], [2, 2, '']]);
        },
    );

    test('renders the X beside the right label in the actual template', async () => {
        const form = new FUAFormat(parse(template));
        for (const [name, expected] of [
            ['Consulta Ambulatoria', ['INTRAMURAL', 'AMBULATORIA']],
            ['Emergencia', ['INTRAMURAL', 'EMERGENCIA']],
            ['Referencia', ['INTRAMURAL', 'REFERENCIA']],
            ['Atención Extramural', ['EXTRAMURAL']],
        ] as const) {
            const html = await form.renderHtmlContent(false, mapping(name));
            const rows = (html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g) ?? []).map(row => row
                .replace(/<style[^>]*>[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
            const labels = rows.filter(row => /^(INTRAMURAL|EXTRAMURAL|AMBULATORIA|REFERENCIA|EMERGENCIA) X$/.test(row));
            expect(labels.sort()).toEqual(expected.map(label => label + ' X').sort());
        }
    });
});
