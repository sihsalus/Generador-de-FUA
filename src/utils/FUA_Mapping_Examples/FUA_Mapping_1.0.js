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
                        {
                            // Visit Date
                            codeName: "Visit Date",
                            fieldType: "Table",
                            mappings: [
                                {
                                    // DIA
                                    target: "payload.startDatetime",
                                    column: 1,
                                    row: 2,
                                    valueType: "String",
                                    value: ["startDatetime"],
                                    extraProcessing: (value) => ( text(value).substring(8, 10) || '' )
                                },
                                {
                                    // MES
                                    target: "payload.startDatetime",
                                    column: 2,
                                    row: 2,
                                    valueType: "String",
                                    value: ["startDatetime"],
                                    extraProcessing: (value) => ( text(value).substring(5, 7) || '' )
                                },
                                {
                                    target: "payload.startDatetime",
                                    // AÑO
                                    column: 3,
                                    row: 2,
                                    valueType: "String",
                                    value: ["startDatetime"],
                                    extraProcessing: (value) => ( text(value).substring(0, 4) || '' )
                                },
                            ]
                        },
                        {
                            // Visit Time
                            codeName: "Visit Time",
                            fieldType: "Box",
                            mappings: [
                                {
                                    // Hora
                                    target: "payload.startDatetime",
                                    valueType: "String",
                                    value: ["startDatetime"],
                                    extraProcessing: (value) => (text(value).substring(11, 16) || '')
                                }
                            ]
                        },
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
