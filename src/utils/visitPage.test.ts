import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { parse } from 'jsonc-parser';
import FUAFormat from '../modelsTypeScript/FUAFormat';
import { visitPage } from './visitPage';
import { visitMapping } from './mappingUtils';

const template = readFileSync('src/utils/FUA_Schema_Examples/FUA_1.0.jsonc', 'utf8');
const back = () => parse(template).pages[1];
const device = 'COMPLEMENTARY SUPPLIES';
const procedure = 'PROCEDURES/DIAGNOSTIC IMAGING/LABORATORY';
const sample = 'AEROCAMARA DE PLASTICO ADULTO';
type Row = { cells: { text: string }[] };

function rows(page: any, name: string, side = 1): Row[] {
    const section = page.sections.find((s: any) => s.codeName === 'Medications');
    return section.fields.flatMap((group: any) => group.fields ?? [])
        .find((table: any) => table.codeName === name + ' list ' + side).rows;
}

const values = (row: Row) => row.cells.map(cell => cell.text);
const column = (page: any, side: number) => rows(page, 'Medications', side).slice(1).map(values);

describe('printing the back of a visit on a stock FUA 1.0', () => {
    test('keeps one list in the same grid and never edits the source', () => {
        const page = back();
        const original = JSON.stringify(page);
        const result = visitPage(page);
        expect(JSON.stringify(page)).toBe(original);
        expect(column(result, 1)).toEqual(column(page, 1));
        expect(column(result, 1).filter(row => row[0])).toHaveLength(58);
        expect(column(result, 2)).toHaveLength(column(page, 2).length);
        expect(column(result, 2).flat().filter(Boolean)).toEqual([]);
        expect(visitPage(result)).toEqual(result);
    });

    test('clears the two factory device sequences and fixes only the empty sample for D0120', () => {
        const page = back();
        expect(JSON.stringify(page).split(sample)).toHaveLength(92);
        const copy = visitPage(page);
        expect(JSON.stringify(copy)).not.toContain(sample);
        expect(values(rows(copy, procedure)[1])).toEqual(['D0120', 'Evaluación oral periódica', '', '', '', '']);
        for (const side of [1, 2]) {
            expect(values(rows(copy, 'Medications', side)[0]).slice(-3)).toEqual(['PRES', 'ENTR', 'DX']);
            expect(values(rows(copy, device, side)[0]).slice(-5)).toEqual(['PR', 'CARACT', 'PRES', 'ENTR', 'DX']);
            expect(values(rows(copy, procedure, side)[0]).slice(-4)).toEqual(['IND', 'EJE', 'DX', 'RES']);
        }
    });

    test.each([0, 1, 2, 3, 4, 5, 6])('preserves a second list with a distinct value in column %i', i => {
        const page = back();
        rows(page, 'Medications', 2)[2].cells[i].text = i < 4 ? 'local' : '0';
        expect(column(visitPage(page), 2)).toEqual(column(page, 2));
    });

    test.each([device, procedure])('preserves entered values and their headings in %s', name => {
        const page = back();
        const data = rows(page, name, 2);
        for (let i = 2; i < data[1].cells.length; ++i) data[i].cells[i].text = i === 2 ? '0' : '1';
        const copy = rows(visitPage(page), name, 2);
        expect(copy[0]).toEqual(data[0]);
        expect(copy.slice(2, data[1].cells.length)).toEqual(data.slice(2, data[1].cells.length));
    });

    test('preserves local device lists, a completed dental row and other versions', () => {
        const page = back();
        rows(page, device)[4].cells[0].text = 'LOCAL';
        rows(page, procedure)[1].cells[2].text = '1';
        const copy = visitPage(page);
        expect(rows(copy, device)).toEqual(rows(page, device));
        expect(rows(copy, procedure)[1]).toEqual(rows(page, procedure)[1]);
        for (const override of [{ pageNumber: 1 }, { versionTag: '2.0' }, { codeName: 'custom' }]) {
            const other = { ...page, ...override };
            expect(visitPage(other)).toBe(other);
        }
    });

    test.each([0, 1, 2, 3])('keeps the same local change in both medicine lists, column %i', index => {
        const page = back();
        for (const side of [1, 2]) rows(page, 'Medications', side)[24].cells[index].text = 'LOCAL';
        const copy = visitPage(page);
        for (const side of [1, 2]) expect(rows(copy, 'Medications', side)).toEqual(rows(page, 'Medications', side));
    });

    test.each(['Medications', device, procedure])('preserves every row in the %s group with a recorded zero', name => {
        const page = back();
        rows(page, name, 1)[5].cells[4].text = '0';
        const copy = visitPage(page);
        for (const side of [1, 2]) expect(rows(copy, name, side)).toEqual(rows(page, name, side));
    });

    test.each(['Medications', device, procedure])('leaves a custom heading intact with the rest of %s', name => {
        const page = back();
        rows(page, name, 2)[0].cells[3].text = 'LOCAL';
        const copy = visitPage(page);
        for (const side of [1, 2]) expect(rows(copy, name, side)).toEqual(rows(page, name, side));
    });

    test('leaves room for the 63 different codes on each side of the hospital reference', () => {
        const page = back();
        for (const side of [1, 2]) {
            const data = rows(page, 'Medications', side);
            while (data.length < 64) data.push(structuredClone(data[1]));
            data.slice(1).forEach((row, i) => { row.cells[0].text = 'TEST-' + side + '-' + i; });
        }
        const copy = visitPage(page);
        for (const side of [1, 2]) expect(rows(copy, 'Medications', side)).toEqual(rows(page, 'Medications', side));
    });

    test('keeps the template editor intact and applies the same rows to visit previews and downloads', async () => {
        const db = { ...parse(template), content: template };
        delete db.pages;
        const mapping = visitMapping({ payload: {} });
        const visit = FUAFormat.forVisit(db);
        for (const mode of [false, true]) {
            const html = await visit.renderHtmlContent(mode, mapping);
            expect(html).not.toContain(sample);
            expect(html.match(/>\s*00143\s*</g)).toHaveLength(1);
            expect(html).toContain('Evaluación oral periódica');
        }
        expect(db.pages).toBeUndefined();
        const original = await new FUAFormat(db).renderHtmlContent(false);
        expect(original.split(sample)).toHaveLength(92);
        expect(original.match(/>\s*00143\s*</g)).toHaveLength(2);
    });
});
