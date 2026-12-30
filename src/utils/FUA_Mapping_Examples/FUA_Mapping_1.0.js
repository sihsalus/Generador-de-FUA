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

// The renderer writes valueToPut. Each visit needs its own mapping, including concurrent previews.
module.exports = () => ({
    pages: [
        {
            pageNumber: 1,
            // Sections Mapping
            sections: [
                {
                    codeName: "IPRESS Data",
                    // Fields Mapping
                    fields: [                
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
                                    extraProcessing: (value) => ( value?.substring(8, 10) || '' )                             
                                },
                                {
                                    // MES
                                    target: "payload.startDatetime",
                                    column: 2,
                                    row: 2,
                                    valueType: "String",
                                    value: ["startDatetime"],
                                    extraProcessing: (value) => ( value?.substring(5, 7) || '' )                             
                                },
                                {
                                    target: "payload.startDatetime",
                                    // AÑO
                                    column: 3,
                                    row: 2,
                                    valueType: "String",
                                    value: ["startDatetime"],
                                    extraProcessing: (value) => ( value?.substring(0, 4) || '' )                             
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
                                    extraProcessing: (value) => (value?.substring(11, 16) || '')
                                }
                            ]
                        },
                        {
                            // IPRESS Info
                            codeName: "IPRESS provider",
                            fieldType: "Table",
                            mappings: [
                                {
                                    // RENAES CODE
                                    target: null,
                                    column: 1,
                                    row: 2,
                                    valueType: "String",
                                    value: "00000066"       
                                },
                                {
                                    // MES
                                    target: null,
                                    column: 2,
                                    row: 2,
                                    valueType: "String",
                                    value: "HOSPITAL II-1 SANTA CLOTILDE",
                                    extraProcessing: (value) => ( value?.substring(5, 7) || '' )                             
                                }
                            ]
                        },
                        {
                            // Provider Type
                            codeName: "Provider Type",
                            fieldType: "Field",
                            fields: [
                                {
                                    // Provider Type
                                    codeName: "Provider Type",
                                    fieldType: "Table",
                                    mappings: [
                                        {
                                            target: null,
                                            column: 2,
                                            row: 1,
                                            valueType: "String",
                                            value: "X"
                                        }
                                    ]             
                                },
                                {
                                    // CODIGO DE LA OFERTA FLEXIBLE
                                    codeName: "Oferta Flexible Code",
                                    fieldType: "Box",
                                    mappings: [
                                        {
                                            target: null,
                                            valueType: "String",
                                            value: "###"
                                        }
                                    ]             
                                }
                            ]
                        },
                        {
                            // TODO: cambiar con la locacion dinamica de location type
                            // Visit Location Type
                            codeName: "Visit Location Type",
                            fieldType: "Table",
                            mappings: [
                                {
                                    // INTRAMURAL
                                    target: null,
                                    column: 2,
                                    row: 1,
                                    valueType: "String",
                                    value: "X"
                                },
                                {
                                    // INTRAMURAL
                                    target: null,
                                    column: 2,
                                    row: 2,
                                    valueType: "String",
                                    value: ""
                                }
                            ]
                        },
                        {
                            // TODO: cambiar con la locacion dinamica de visit type
                            // Visit Type
                            codeName: "Visit Type",
                            fieldType: "Table",
                            mappings: [
                                {
                                    // AMBULATORIA
                                    target: "payload.visitType",
                                    //value: ["startDatetime"],
                                    column: 2,
                                    row: 1,
                                    valueType: "String",
                                    //value: "X",
                                    extraProcessing: (value) => ( value?.name?.startsWith("Atención Ambulatoria") ? "X" : "" )
                                },
                                {
                                    // TODO: Agregar visita por referencia
                                    // REFERENCIA
                                    target: "payload.visitType",
                                    //value: ["startDatetime"],
                                    column: 2,
                                    row: 1,
                                    valueType: "String",
                                    //value: "X",
                                    extraProcessing: (value) => ( value?.name?.startsWith("Referencia") ? "X" : "" )
                                },
                                {
                                    // EMERGENCIA
                                    target: "payload.visitType",
                                    //value: ["startDatetime"],
                                    column: 2,
                                    row: 1,
                                    valueType: "String",
                                    //value: "X",
                                    extraProcessing: (value) => ( value?.name?.startsWith("Emergencia") ? "X" : "" )
                                }
                            ]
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
                                    //value: "???",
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
                                    //value: "???",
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
                                    //value: "???",
                                    extraProcessing: value => patientIdentifier(value, "N° Historia Clínica") || "???"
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
                                    extraProcessing: (value) => {
                                        if (!Array.isArray(value)) return "";

                                        const triage = value.find(
                                            (item) => item?.encounterType?.name === "Triaje"
                                        );

                                        if (!triage) return "";
  
                                        const obsToFind = triage.obs.find(
                                            (o) => o?.concept?.uuid === "5089AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
                                        );

                                        if (!obsToFind || obsToFind.value === undefined || obsToFind.value === null) return "";
                                        
                                        if (isNaN(obsToFind.value)) 
                                            return "";
                                        else
                                            return obsToFind.value.toFixed(1);
                                    }
                                }
                            ]
                        }
                    ]

                }
            ]
        }
    ]
});
