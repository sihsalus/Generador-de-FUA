const text = value => typeof value === "string" ? value.trim() : "";

// OpenMRS sends identifierType.name + identifier. Older visits used display only.
// Do not select arbitrarily when multiple active identifiers of the same type disagree.
function patientIdentifier(identifiers, type) {
    const distinct = new Set();
    for (const item of Array.isArray(identifiers) ? identifiers : []) {
        if (!item || item.voided) continue;
        const label = text(item.identifierType?.name);
        let value;
        if (label) {
            if (label !== type) continue;
            value = text(item.identifier);
        } else {
            const [name, valueText, extra] = text(item.display).split("=");
            if (text(name) !== type || extra !== undefined) continue;
            value = text(valueText);
        }
        if (value) distinct.add(value);
    }
    if (distinct.size !== 1) return "";
    const [identifier] = distinct;
    return type === "DNI" && !/^\d{8}$/.test(identifier) ? "" : identifier;
}

// The verified visit number may carry its three-digit regional prefix. Never infer a
// region from the facility, a plan from the DNI, or coverage from current person data.
function sisCoverage(visit) {
    // Only the plan plus eight digits, with an optional region, fits this mapping.
    const match = /^(?:(\d{3})-)?([A-Z0-9])-(\d{8})$/.exec(text(visit?.sisInsuranceNumber));
    if (!match) return null;
    const [, region, plan, number] = match;
    if (plan === "2" && patientIdentifier(visit?.patient?.identifiers, "DNI") !== number) return null;
    return { region: region || "", number: plan + "-" + number };
}

const nameField = (codeName, key) => ({
    codeName,
    fieldType: "Box",
    mappings: [{ target: "payload.patient.person.preferredName." + key, extraProcessing: text }]
});

// Older visits retain the name in use at the time, sometimes with a specialty suffix.
function careType(visitType) {
    const name = text(visitType?.name).split(/\s+-\s+/, 1)[0].toLowerCase();
    switch (name) {
        case "consulta ambulatoria":
        case "atención ambulatoria":
            return "outpatient";
        case "consulta por referencia":
        case "referencia":
            return "referral";
        case "emergencia":
            return "emergency";
        case "atención extramural":
            return "extramural";
        default:
            return null;
    }
}

// The two templates use one row per choice and the second column for its mark.
/** @param {string[][]} choices Visit types in the order of the printed rows. */
const careMarks = choices => choices.map((types, index) => ({
    target: "payload.visitType",
    column: 2,
    row: index + 1,
    valueType: "String",
    extraProcessing: value => types.includes(careType(value)) ? "X" : ""
}));

// Location code and name must describe the same facility in this visit.
function ipress(visit) {
    const code = text(visit?.location?.ipress?.code);
    const name = text(visit?.location?.ipress?.name);
    if (!/^[0-9]{8}$/.test(code) || code === "00000000" || !name) return null;
    return { code, name };
}

const facilityCell = (column, key) => ({
    target: "payload",
    row: 2,
    column,
    replaceText: true,
    extraProcessing: visit => ipress(visit)?.[key] || ""
});

const facilityTable = codeName => ({
    codeName,
    fieldType: "Table",
    mappings: [facilityCell(1, "code"), facilityCell(2, "name")]
});

// OpenMRS serializes Obs values as text. Never coerce unrelated observations,
// voided entries, missing values or conflicting weights into a weight.
function triageWeight(encounters) {
    const values = new Set();
    for (const encounter of Array.isArray(encounters) ? encounters : []) {
        if (!encounter || encounter.voided) continue;
        const type = encounter.encounterType;
        const id = text(type?.uuid);
        if (id ? id !== "67a71486-1a54-468f-ac3e-7091a9a79584" : text(type?.name) !== "Triaje") continue;
        for (const obs of Array.isArray(encounter.obs) ? encounter.obs : []) {
            if (obs?.voided || obs?.concept?.uuid !== "5089AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA") continue;
            const raw = typeof obs.value === "number" ? String(obs.value) : text(obs.value);
            if (!/^[0-9]+(?:[.,][0-9]+)?$/.test(raw)) continue;
            const weight = Number(raw.replace(",", "."));
            if (Number.isFinite(weight) && weight > 0) values.add(weight);
        }
    }
    if (values.size !== 1) return "";
    const [kg] = values;
    return Number.isInteger(kg) ? kg.toFixed(1) : String(kg);
}

// The timestamp of a visit is an instant. Civil dates (such as a birthdate)
// use the recorded calendar day, never the timezone of the printing machine.
const lima = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Lima", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

function recordedDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d{1,9})?)?(Z|[+-](?:0\d|1[0-4]):?[0-5]\d))?$/.exec(text(value));
    if (!match) return null;
    const [, year, month, day, hour] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() + 1 !== Number(month)
        || date.getUTCDate() !== Number(day)) return null;
    return { year, month, day, hour };
}

function attentionDate(visit) {
    // Admission is not discharge. Leave unclassified and inpatient dates for manual review.
    if (!careType(visit?.visitType)) return null;
    const value = text(visit?.startDatetime);
    const calendar = recordedDate(value);
    if (!calendar || !calendar.hour) return calendar;
    const instant = new Date(value);
    if (!Number.isFinite(instant.getTime())) return null;
    return Object.fromEntries(lima.formatToParts(instant).map(part => [part.type, part.value]));
}

function birthdate(visit) {
    const person = visit?.patient?.person;
    return person?.birthdateEstimated === false ? recordedDate(person.birthdate) : null;
}

const calendarField = (codeName, read, row, startColumn) => ({
    codeName, fieldType: "Table",
    mappings: ["day", "month", "year"].map((key, i) => ({
        row, column: startColumn + i, target: "payload", replaceText: true,
        extraProcessing: visit => read(visit)?.[key] || ""
    }))
});

// The older template places these fields under IPRESS. The installed form
// uses Visit Data. Build fresh cells each time because the renderer mutates them.
function attentionFields() {
    return [
        calendarField("Visit Date", attentionDate, 2, 1),
        {
            codeName: "Visit Time", fieldType: "Box",
            mappings: [{
                target: "payload",
                extraProcessing: visit => {
                    const parts = attentionDate(visit);
                    return parts?.hour && parts?.minute ? parts.hour + ":" + parts.minute : "";
                }
            }]
        }
    ];
}

// Structured fields from one ambulatory note. Do not use free text, another
// encounter's type, or an unlinked certainty to fill a diagnosis on the paper.
function outpatientNote(visit) {
    if (visit?.visitType?.uuid !== "b1f0e8a1-9c5d-4f0e-8892-81f3140fbc09" || !Array.isArray(visit.encounters)) return null;
    const notes = visit.encounters.filter(item => !item?.voided &&
        item?.encounterType?.uuid === "d7151f82-c1f3-4152-a605-2f9ea7414a79");
    return notes.length === 1 ? notes[0] : null;
}

function serviceCode(visit) {
    const value = text(outpatientNote(visit)?.serviceCode);
    return /^[0-9]{3}$/.test(value) ? value : "";
}

function outpatientDiagnoses(visit) {
    const rows = outpatientNote(visit)?.diagnoses;
    if (!Array.isArray(rows) || rows.length > 5) return [];
    const codes = new Set();
    for (const row of rows) {
        const code = text(row?.code);
        if (row?.voided || !/^[A-Z][0-9]{2}[A-Z0-9]{1,3}$/.test(code)
            || !text(row?.description) || codes.has(code)) return [];
        codes.add(code);
    }
    return rows;
}

// Both the stored form and the bundled 1.0 have five lines, with separate
// admission (P/D/R) and discharge (D/R) cells. The note has no discharge data.
function diagnosisCells() {
    const header = ["P", "D", "R", "CIE-10 INGRESO", "D", "R", "CIE-10 EGRESO"];
    const headings = header.map((value, i) => ({ target: null, value, row: 1, column: i + 3, replaceText: true }));
    const data = Array.from({ length: 5 }, (_, index) => {
        const fields = [
            item => text(item?.description),
            ...["P", "D", "R"].map(type => item => item?.type === type ? "X" : ""),
            item => text(item?.code)
        ];
        return fields.map((select, i) => ({
            row: index + 2, column: i + 2, replaceText: true, wrapText: i === 0, target: "payload",
            extraProcessing: visit => select(outpatientDiagnoses(visit)[index])
        }));
    });
    return [...headings, ...data.flat()];
}

// The six-column historical template has one DX INGRESO cell for the
// letter instead of three separate cells. Only a new rendering uses this map.
function olderDiagnosisCells() {
    return Array.from({ length: 5 }, (_, index) => ["description", "type", "code"].map((key, i) => ({
        row: index + 2, column: i + 2, replaceText: true, wrapText: i === 0, target: "payload",
        extraProcessing: visit => {
            const field = text(outpatientDiagnoses(visit)[index]?.[key]);
            return key === "type" && !["P", "D", "R"].includes(field) ? "" : field;
        }
    }))).flat();
}

// The physical form supplies the three-part identifier. Do not print sample
// numbers embedded in a previously installed schema over either side of the paper.
const paperNumber = (codeName, row) => ({
    codeName,
    fieldType: "Table",
    mappings: [1, 2, 3].map(column => ({ target: null, replaceText: true, column, row, value: "" }))
});

// The renderer writes valueToPut. Each visit needs its own mapping, including concurrent previews.
module.exports = () => ({
    duplex: true,
    pages: [
        {
            pageNumber: 1,
            // Sections Mapping
            sections: [
                {
                    codeName: "IPRESS Data",
                    // Fields Mapping
                    fields: [
                        paperNumber("FUA Information", 2),
                        ...attentionFields(),
                        // The same pair of cells has different identifiers in the two templates.
                        facilityTable("IPRESS provider"),
                        facilityTable("TEMO FIELD FOR TAKING MEASURES"),
                        {
                            codeName: "Visit Location Type",
                            fieldType: "Table",
                            mappings: careMarks([["outpatient", "referral", "emergency"], ["extramural"]])
                        },
                        {
                            codeName: "Visit Type",
                            fieldType: "Table",
                            mappings: careMarks([["outpatient"], ["referral"], ["emergency"]])
                        }
                    ]
                },
                {
                    codeName: "Patient Data",
                    // Fields Mapping
                    fields: [
                        calendarField("BIRTHDATE", birthdate, 1, 2),
                        {
                            // Patient Identifiers
                            codeName: "Patient Identifiers",
                            fieldType: "Table",
                            mappings: [
                                {
                                    // FUA section 1.3.a, code 2 identifies a DNI.
                                    target: "payload.patient.identifiers",
                                    column: 1,
                                    row: 2,
                                    valueType: "String",
                                    //value: ["startDatetime"],
                                    extraProcessing: value => patientIdentifier(value, "DNI") ? "2" : ""
                                },
                                {
                                    // Nº DOCUMENTO DE IDENTIDAD
                                    target: "payload.patient.identifiers",
                                    column: 2,
                                    row: 2,
                                    valueType: "String",
                                    //value: ["startDatetime"],
                                    extraProcessing: value => patientIdentifier(value, "DNI")
                                }
                            ]
                        },
                        {
                            // Healthcare Coverage
                            codeName: "Healthcare Coverage",
                            fieldType: "Table",
                            mappings: [
                                {
                                    target: "payload",
                                    column: 1,
                                    row: 2,
                                    valueType: "String",
                                    extraProcessing: visit => sisCoverage(visit)?.region || ""
                                },
                                {
                                    target: "payload",
                                    column: 2,
                                    row: 2,
                                    valueType: "String",
                                    extraProcessing: visit => sisCoverage(visit)?.number || ""
                                }
                            ]
                        },
                        nameField("Paternal Lastname", "familyName"),
                        nameField("Maternal Lastname", "familyName2"),
                        nameField("Firstname", "givenName"),
                        nameField("Other names", "middleName"),
                        {
                            // Patient Gender
                            codeName: "Patient Gender",
                            fieldType: "Table",
                            mappings: [
                                {
                                    // Masculino
                                    target: "payload.patient.person.gender",
                                    column: 2,
                                    row: 1,
                                    extraProcessing: (value) => {
                                        if(value === "M") 
                                            return "X";
                                        else 
                                            return "";
                                    }    
                                },
                                {
                                    // Femenino
                                    target: "payload.patient.person.gender",
                                    column: 2,
                                    row: 2,
                                    extraProcessing: (value) => {
                                        if(value === "F") 
                                            return "X";
                                        else 
                                            return "";
                                    }    
                                }
                            ]
                        },
                        {
                            // Nro de Historia CLinica
                            codeName: "CLINIC HISTORY NUMBER",
                            fieldType: "Box",
                            mappings: [
                                {
                                    target: "payload.patient.identifiers",
                                    extraProcessing: value => patientIdentifier(value, "N° Historia Clínica")
                                }
                            ]
                        },
                    ]
                },
                {
                    codeName: "Visit Data",
                    fields: [...attentionFields(), {
                        codeName: "ATTENTION CODE",
                        fieldType: "Box",
                        mappings: [{ target: "payload", extraProcessing: serviceCode }]
                    }]
                },
                {
                    codeName: "Diagnostics data",
                    fields: [{
                        codeName: "Diagnostics Table",
                        fieldType: "Table",
                        mappings: diagnosisCells()
                    }, {
                        codeName: "Basic Triage",
                        fieldType: "Table",
                        mappings: olderDiagnosisCells()
                    }]
                },
                {
                    codeName: "Triages Data",
                    // Triages Data
                    fields: [
                        {
                            codeName: "Basic Triage",
                            fieldType: "Table",
                            mappings: [
                                {
                                    // Peso Value
                                    target: "payload.encounters",
                                    column: 2,
                                    row: 1,
                                    valueType: "String",
                                    extraProcessing: triageWeight
                                }
                            ]
                        }
                    ]

                }
            ]
        },
        {
            pageNumber: 2,
            sections: [{
                codeName: "Medications",
                fields: [paperNumber("attention format", 1)]
            }]
        }
    ]
});
