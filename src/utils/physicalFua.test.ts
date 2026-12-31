import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { parse } from 'jsonc-parser';
import FUAFormat from '../modelsTypeScript/FUAFormat';
import { visitMapping } from './mappingUtils';

const template = readFileSync('src/utils/FUA_Schema_Examples/FUA_1.0.jsonc', 'utf8');
const mapping = () => visitMapping({ payload: { location: { ipress: { code: '00000213', name: 'Hospital QA' } } } });

describe('pre-numbered FUA paper', () => {
    test('ships no sample identifier or fixed facility in the template', () => {
        const fields = parse(template).pages[0].sections.find((s: { codeName: string }) => s.codeName === 'IPRESS Data').fields;
        function values(code: string) {
            return fields.find((field: { codeName: string }) => field.codeName === code)
                .rows[1].cells.map((cell: { text: string }) => cell.text);
        }
        expect(values('FUA Information')).toEqual(['', '', '']);
        expect(values('TEMO FIELD FOR TAKING MEASURES')).toEqual(['', '']);
    });

    test('keeps the number free on both sides even if a saved template contains examples', async () => {
        const schema = parse(template);
        const front = schema.pages[0].sections.find((s: { codeName: string }) => s.codeName === 'IPRESS Data');
        const back = schema.pages[1].sections.find((s: { codeName: string }) => s.codeName === 'Medications');
        const lookup = (name: string) => (field: { codeName: string }) => field.codeName === name;
        const number = ['00000066', '26', 'XXXXXXXX'].map(text => ({ text }));
        front.fields.find(lookup('FUA Information')).rows[1].cells = number;
        front.fields.find(lookup('TEMO FIELD FOR TAKING MEASURES')).rows[1].cells = [{ text: '00000066' }, { text: 'SANTA CLOTILDE' }];
        back.fields.find(lookup('attention format')).rows[0].cells = number;
        const form = new FUAFormat(schema);
        const html = await form.renderHtmlContent(false, mapping());
        for (const sample of ['00000066', 'XXXXXXXX', 'SANTA CLOTILDE']) expect(html.includes(sample)).toBe(false);
        expect(/>\s*26\s*</.test(html)).toBe(false);
        expect(html.match(/00000213/g)).toHaveLength(1);
        expect(html.includes('Hospital QA')).toBe(true);
        // Rendering a visit does not alter the saved template.
        expect((await form.renderHtmlContent(false)).includes('XXXXXXXX')).toBe(true);
    });

    test('gives both pages one paper size, leaving each layout at its original height', async () => {
        const form = new FUAFormat(parse(template));
        const html = await form.renderHtmlContent(false, mapping());
        expect(html.match(/size:\s*210\.0mm 340\.0mm/g)).toHaveLength(2);
        expect(html.includes('height: 330.0mm;')).toBe(true);
        const noVisit = await form.renderHtmlContent(false);
        expect(noVisit.includes('size: 210.0mm 330.0mm;')).toBe(true);
    });
});
