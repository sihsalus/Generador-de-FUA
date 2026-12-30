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

const nameField = (codeName, key) => ({
    codeName,
    identity: true,
    fieldType: "Box",
    mappings: [{ target: "payload.patient.person.preferredName." + key, extraProcessing: text }]
});

// The renderer writes valueToPut. Each visit needs its own mapping, including concurrent previews.
const createMapping = missingIdentity => ({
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
                            identity: true,
                            fieldType: "Table",
                            mappings: [
                                {
                                    // TDI
                                    target: "payload.patient.identifiers",
                                    column: 1,
                                    row: 2,
                                    valueType: "String",
                                    //value: ["startDatetime"],
                                    extraProcessing: value => patientIdentifier(value, "DNI") ? "DNI" : missingIdentity
                                },
                                {
                                    // Nº DOCUMENTO DE IDENTIDAD
                                    target: "payload.patient.identifiers",
                                    column: 2,
                                    row: 2,
                                    valueType: "String",
                                    //value: ["startDatetime"],
                                    extraProcessing: value => patientIdentifier(value, "DNI") || missingIdentity
                                }
                            ]
                        },
                        {
                            // Healthcare Coverage
                            codeName: "Healthcare Coverage",
                            fieldType: "Table",
                            mappings: [
                                {
                                    // CODIGO SIS
                                    target: null,
                                    column: 1,
                                    row: 2,
                                    value: "166"
                                },
                                {
                                    // NUMERO SIS
                                    target: "payload.patient.identifiers",
                                    column: 2,
                                    row: 2,
                                    valueType: "String",
                                    //value: ["startDatetime"],
                                    extraProcessing: (value) => {
                                        // Keep legacy coverage mapping separate from the patient's identity.
                                        const dni = Array.isArray(value) && value.find(
                                            identifier => !identifier?.voided && text(identifier?.display).startsWith("DNI =")
                                        );
                                        if (dni) return "7-" + text(dni.display).slice("DNI =".length).trim();
                                        return "???"
                                    }                             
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
                            identity: true,
                            fieldType: "Box",
                            mappings: [
                                {
                                    target: "payload.patient.identifiers",
                                    //value: "???",
                                    extraProcessing: value => patientIdentifier(value, "N° Historia Clínica") || missingIdentity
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

module.exports = ({ identityOnly = false } = {}) => {
    const mapping = createMapping(identityOnly ? "" : "???");
    if (identityOnly) {
        // The archive previously contained only the template. Exclude all other
        // preview defaults, including the legacy coverage and provider fields.
        for (const page of mapping.pages) {
            for (const section of page.sections) {
                section.fields = section.fields.filter(field => field.identity);
            }
        }
    }
    return mapping;
};
