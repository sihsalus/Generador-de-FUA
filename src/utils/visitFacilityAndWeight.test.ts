import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { parse } from 'jsonc-parser';
import FUAFormat from '../modelsTypeScript/FUAFormat';
import { visitMapping } from './mappingUtils';

function cells(payload: unknown, table: string) {
    for (const section of visitMapping({ payload }).pages[0].sections) {
        // A historical diagnosis table also has the code 'Basic Triage'.
        if (section.codeName !== (table === 'Basic Triage' ? 'Triages Data' : 'IPRESS Data')) continue;
        const field = section.fields.find(item => item.codeName === table);
        if (field?.mappings) return field.mappings.map(cell => 'valueToPut' in cell ? cell.valueToPut : null);
    }
    throw new Error('Missing ' + table);
}

const site = { name: 'Hospital <QA> & Prueba', code: '00000213' };
const triage = { uuid: '67a71486-1a54-468f-ac3e-7091a9a79584', name: 'Triaje' };
const observation = (value: unknown) => ({ concept: { uuid: '5089AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }, value });
const weight = (...encounters: unknown[]) => cells({ encounters }, 'Basic Triage')[0];

describe('facility and triage in the FUA', () => {
    test.each(['IPRESS provider', 'TEMO FIELD FOR TAKING MEASURES'])('uses only the facility of this visit in %s', table => {
        const values = (ipress: unknown) => cells({ location: { name: 'UPSS', ipress } }, table);
        expect(values(site)).toEqual([site.code, site.name]);
        for (const bad of [null, {}, { code: '00000000' }, { ...site, code: '1234567' }, { ...site, name: ' ' }]) {
            expect(values(bad)).toEqual(['', '']);
        }
    });

    test('does not concatenate a sample facility with the visit and escapes its name', async () => {
        const form = new FUAFormat(parse(readFileSync('src/utils/FUA_Schema_Examples/FUA_1.0.jsonc', 'utf8')));
        const html = await form.renderHtmlContent(false, visitMapping({ payload: { location: { ipress: site } } }));
        expect(html.includes('Hospital &lt;QA&gt; &amp; Prueba')).toBe(true);
        for (const unexpected of ['SANTA CLOTILDE', '###', '???', '<QA>']) expect(html.includes(unexpected)).toBe(false);
    });

    test.each([['12.5', '12.5'], ['3,25', '3.25'], [3.25, '3.25'], [12, '12.0']] as const)(
        'accepts %s as the weight in kg, preserving precision', (input, expected) => {
            expect(weight({ encounterType: triage, obs: [observation(input)] })).toBe(expected);
            expect(weight({ encounterType: { name: 'Triaje' }, obs: [observation(input)] })).toBe(expected);
        });

    test('does not use the wrong encounter, voided data, another concept or an arbitrary weight', () => {
        const valid = { encounterType: triage, obs: [observation('12.5')] };
        const other = { encounterType: { uuid: 'other', name: 'Triaje' }, obs: [observation(77.9)] };
        const ignored = [
            null, {}, { encounterType: triage }, { ...valid, voided: true }, other,
            { ...valid, obs: [{ ...observation(88), voided: true }, { concept: { uuid: 'not-weight' }, value: 99 }] },
        ];
        expect(weight(...ignored)).toBe('');
        expect(weight(...ignored, valid, valid)).toBe('12.5');
        expect(weight(valid, { ...valid, obs: [observation(22)] })).toBe('');
        expect(weight({ ...valid, obs: [observation(22), observation(21)] })).toBe('');
    });

    test('keeps missing, malformed and non-positive values out of the form', () => {
        const obs = [undefined, null, true, '', '3.25 kg', '12,3.4', 'NaN', '1e10', -1, 0, Infinity].map(observation);
        expect(weight({ encounterType: triage, obs })).toBe('');
    });
});
