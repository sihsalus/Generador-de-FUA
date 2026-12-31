import { createHash } from 'node:crypto';
import type { FUAPageInterface } from '../modelsTypeScript/FUAPage';

// Stored as PDF metadata before signing. A protected copy issued before this
// layout keeps the original preview even when the service has been upgraded.
export const visitLayoutKeyword = 'sihsalus-fua-reverso-v2';

type Cell = { text?: string };
type Table = { rows: { cells: Cell[] }[]; columns: unknown[] };
type Group = { codeName: string; label?: string; fields?: Table[] };

// SHA-256 of JSON.stringify(group) in FUA_1.0.jsonc, in order:
// medicines, devices, procedures. Match only complete, untouched samples.
// A new layout, custom heading, local product or entered zero keeps BOTH halves.
const stock = new Set([
    // 3ca3a01 (also shipped in the current schema)
    'f91863ea03b2ef378eb62ea0765dbe835884abb667f1fac92600a832634714b6',
    '171aab5b5e46f89a8f1a98b5f63766d566793a63f948d38f2f46e4f55524df61',
    '9ea27a54d534e696d104031fb50c8b026d2d67a88b9471b512e3fdac85530d80',
    // 14d49e7 (legacy)
    '405f96b365cf1bead8dc128fbee19c1063dda972c4ddd6e9710bcd6f72c6f710',
    '8b2da88d803163b00f41ed45702c7ef53d07b973df162d472b6538be8ef1d0e9',
    '9b4eb57f361401cbbcb27c50369ee2b5115dd953c39a6a9fbca9b8279a41322c',
]);

function setHeadings(table: Table, labels: string[]) {
    const header = table.rows[0].cells;
    const offset = header.length - labels.length;
    labels.forEach((label, i) => { header[offset + i].text = label; });
}

function clearSamples(table: Table, count: number, start = 1) {
    for (const row of table.rows.slice(start)) {
        for (const cell of row.cells.slice(0, count)) cell.text = '';
    }
}

function cleanExample(group: Group) {
    if (group.fields?.length !== 2 || !stock.has(createHash('sha256').update(JSON.stringify(group)).digest('hex'))) return;
    const [left, right] = group.fields;
    switch (group.codeName) {
        case 'MEDICATION LIST LABEL':
            if (group.label === 'PRODUCTOS FARMACEÙTIVOS / MEDICAMENTOS') {
                group.label = 'PRODUCTOS FARMACÉUTICOS / MEDICAMENTOS';
            }
            for (const table of group.fields) setHeadings(table, ['PRES', 'ENTR', 'DX']);
            clearSamples(right, 4);
            break;
        case ' Medical dispositives':
        case 'COMPLEMENTARY SUPPLIES Field':
            for (const table of group.fields) {
                // The six-column legacy grid cannot fit the current device headings.
                if (table.columns.length === 7) setHeadings(table, ['PRES', 'ENTR', 'DX']);
                clearSamples(table, 2);
            }
            break;
        case 'PROCEDURES/DIAGNOSTIC IMAGING/LABORATORY Field':
            // Directiva 002-2024-SIS/GREP-V.02, Anexo 01. Keep CPMS D0120.
            for (const table of group.fields) setHeadings(table, ['IND', 'EJE', 'DX', 'RES']);
            left.rows[1].cells[1].text = 'Evaluación oral periódica';
            clearSamples(left, 2, 2);
            clearSamples(right, 2);
            break;
    }
}

/** Prepare a visit copy only. Leave the administrator's template and stored PDFs untouched. */
export function visitPage(page: FUAPageInterface): FUAPageInterface {
    if (page.pageNumber !== 2 || page.codeName !== 'pagina_2' || page.versionTag !== '1.0') return page;
    const copy = structuredClone(page);
    for (const section of copy.sections) {
        if (section.codeName !== 'Medications') continue;
        for (const group of section.fields as Group[]) cleanExample(group);
    }
    return copy;
}
