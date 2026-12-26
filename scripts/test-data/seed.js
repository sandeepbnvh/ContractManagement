'use strict';

const cds = require('@sap/cds');
const { hashPassword } = require('../../srv/handlers/auth-helper');
const { toMinor, fromMinor, mulDecimal, getIndianFiscalYear } = require('../../srv/lib/financial-engine');
const { calculateGst, calculateTds, buildTaxSnapshot } = require('../../srv/lib/tax-engine');
const {
    PREFIX,
    connectTestDb,
    loadManifest,
    saveManifest,
    trackId
} = require('./lib/env-guard');

const TEST_PASS = process.env.TESTERP_PASSWORD || 'TestErp@2026!';

async function upsertOnce(entity, where, data, manifest, trackName) {
    const existing = await SELECT.one.from(entity).where(where);
    if (existing) {
        trackId(manifest, trackName, existing.ID);
        return existing;
    }
    await INSERT.into(entity).entries(data);
    trackId(manifest, trackName, data.ID);
    return data;
}

async function runSeed() {
    const { entities } = await connectTestDb();
    const manifest = loadManifest();
    const nowIso = new Date().toISOString();

    // 1. TaxCodes, HSN/SAC, TaxRules, TdsSections, ExchangeRates
    const tc18 = await upsertOnce(entities.TaxCodes, { code: `${PREFIX}-GST18` }, {
        ID: cds.utils.uuid(), code: `${PREFIX}-GST18`, name: 'Test GST 18%', taxability: 'TAXABLE', description: 'Configurable 18% GST test slab', isActive: true
    }, manifest, 'TaxCodes');
    const tc12 = await upsertOnce(entities.TaxCodes, { code: `${PREFIX}-GST12` }, {
        ID: cds.utils.uuid(), code: `${PREFIX}-GST12`, name: 'Test GST 12%', taxability: 'TAXABLE', description: 'Configurable 12% GST test slab', isActive: true
    }, manifest, 'TaxCodes');
    const tc5 = await upsertOnce(entities.TaxCodes, { code: `${PREFIX}-GST5` }, {
        ID: cds.utils.uuid(), code: `${PREFIX}-GST5`, name: 'Test GST 5%', taxability: 'TAXABLE', description: 'Configurable 5% GST test slab', isActive: true
    }, manifest, 'TaxCodes');
    const tcExempt = await upsertOnce(entities.TaxCodes, { code: `${PREFIX}-EXEMPT` }, {
        ID: cds.utils.uuid(), code: `${PREFIX}-EXEMPT`, name: 'Test Exempt', taxability: 'EXEMPT', description: 'Exempt supply', isActive: true
    }, manifest, 'TaxCodes');
    const tcNil = await upsertOnce(entities.TaxCodes, { code: `${PREFIX}-NIL` }, {
        ID: cds.utils.uuid(), code: `${PREFIX}-NIL`, name: 'Test Nil Rated', taxability: 'NIL_RATED', description: 'Nil-rated supply', isActive: true
    }, manifest, 'TaxCodes');
    const tcNonGst = await upsertOnce(entities.TaxCodes, { code: `${PREFIX}-NONGST` }, {
        ID: cds.utils.uuid(), code: `${PREFIX}-NONGST`, name: 'Test Non-GST', taxability: 'NON_GST', description: 'Non-GST supply', isActive: true
    }, manifest, 'TaxCodes');

    await upsertOnce(entities.HsnSacCodes, { code: '998313-T' }, {
        ID: cds.utils.uuid(), code: '998313-T', codeType: 'SAC', description: 'IT consulting services (Test)', defaultTaxCode_ID: tc18.ID, isActive: true
    }, manifest, 'HsnSacCodes');
    await upsertOnce(entities.HsnSacCodes, { code: '998314-T' }, {
        ID: cds.utils.uuid(), code: '998314-T', codeType: 'SAC', description: 'IT design & development services (Test)', defaultTaxCode_ID: tc18.ID, isActive: true
    }, manifest, 'HsnSacCodes');

    const r18IntraHist = await upsertOnce(entities.TaxRules, { taxCode_ID: tc18.ID, supplyType: 'INTRA_STATE', effectiveFrom: '2024-01-01' }, {
        ID: cds.utils.uuid(), taxCode_ID: tc18.ID, supplyType: 'INTRA_STATE', cgstRate: 6, sgstRate: 6, igstRate: 0, utgstRate: 0, cessRate: 0,
        effectiveFrom: '2024-01-01', effectiveTo: '2025-03-31', isActive: true, notes: 'Historical test rate'
    }, manifest, 'TaxRules');
    const r18Intra = await upsertOnce(entities.TaxRules, { taxCode_ID: tc18.ID, supplyType: 'INTRA_STATE', effectiveFrom: '2025-04-01' }, {
        ID: cds.utils.uuid(), taxCode_ID: tc18.ID, supplyType: 'INTRA_STATE', cgstRate: 9, sgstRate: 9, igstRate: 0, utgstRate: 0, cessRate: 0,
        effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true, notes: 'Current intra-state 18%'
    }, manifest, 'TaxRules');
    const r18Inter = await upsertOnce(entities.TaxRules, { taxCode_ID: tc18.ID, supplyType: 'INTER_STATE', effectiveFrom: '2025-04-01' }, {
        ID: cds.utils.uuid(), taxCode_ID: tc18.ID, supplyType: 'INTER_STATE', cgstRate: 0, sgstRate: 0, igstRate: 18, utgstRate: 0, cessRate: 0,
        effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true, notes: 'Current inter-state 18%'
    }, manifest, 'TaxRules');
    const r12Inter = await upsertOnce(entities.TaxRules, { taxCode_ID: tc12.ID, supplyType: 'INTER_STATE', effectiveFrom: '2025-04-01' }, {
        ID: cds.utils.uuid(), taxCode_ID: tc12.ID, supplyType: 'INTER_STATE', cgstRate: 0, sgstRate: 0, igstRate: 12, utgstRate: 0, cessRate: 0,
        effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true, notes: 'Current inter-state 12%'
    }, manifest, 'TaxRules');
    const r5Intra = await upsertOnce(entities.TaxRules, { taxCode_ID: tc5.ID, supplyType: 'INTRA_STATE', effectiveFrom: '2025-04-01' }, {
        ID: cds.utils.uuid(), taxCode_ID: tc5.ID, supplyType: 'INTRA_STATE', cgstRate: 2.5, sgstRate: 2.5, igstRate: 0, utgstRate: 0, cessRate: 0,
        effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true, notes: 'Current intra-state 5%'
    }, manifest, 'TaxRules');

    const tds194J = await upsertOnce(entities.TdsSections, { sectionCode: '194J-T', entityType: 'ALL' }, {
        ID: cds.utils.uuid(), sectionCode: '194J-T', description: 'Professional / Technical Services (Test)', entityType: 'ALL',
        rate: 10, noPanRate: 20, singleThreshold: 30000, annualThreshold: 30000, effectiveFrom: '2025-04-01', isActive: true
    }, manifest, 'TdsSections');
    const tds194CInd = await upsertOnce(entities.TdsSections, { sectionCode: '194C-T', entityType: 'INDIVIDUAL' }, {
        ID: cds.utils.uuid(), sectionCode: '194C-T', description: 'Contractor Individual (Test)', entityType: 'INDIVIDUAL',
        rate: 1, noPanRate: 20, singleThreshold: 30000, annualThreshold: 100000, effectiveFrom: '2025-04-01', isActive: true
    }, manifest, 'TdsSections');
    const tds194CCo = await upsertOnce(entities.TdsSections, { sectionCode: '194C-T', entityType: 'COMPANY' }, {
        ID: cds.utils.uuid(), sectionCode: '194C-T', description: 'Contractor Company (Test)', entityType: 'COMPANY',
        rate: 2, noPanRate: 20, singleThreshold: 30000, annualThreshold: 100000, effectiveFrom: '2025-04-01', isActive: true
    }, manifest, 'TdsSections');

    await upsertOnce(entities.ExchangeRates, { fromCurrency_code: 'USD', toCurrency_code: 'INR', effectiveDate: '2026-04-01' }, {
        ID: cds.utils.uuid(), fromCurrency_code: 'USD', toCurrency_code: 'INR', rate: 84.50, effectiveDate: '2026-04-01', source: `${PREFIX}-FX`
    }, manifest, 'ExchangeRates');

    // 2. 5 Customers + 5 Vendors (fictional GSTIN/PAN only)
    const customerSpecs = [
        { bpNumber: `${PREFIX}-CUST-01`, name: `${PREFIX} Bengaluru Tech Systems`, stateCode: '29', gstin: '29TESTA0001A1Z5', pan: 'TESTA0001A', reg: 'REGULAR', addr: 'Bengaluru, Karnataka' },
        { bpNumber: `${PREFIX}-CUST-02`, name: `${PREFIX} Mumbai Manufacturing Ltd`, stateCode: '27', gstin: '27TESTB0002B1Z6', pan: 'TESTB0002B', reg: 'REGULAR', addr: 'Mumbai, Maharashtra' },
        { bpNumber: `${PREFIX}-CUST-03`, name: `${PREFIX} Chennai Auto Works`, stateCode: '33', gstin: '33TESTC0003C1Z7', pan: 'TESTC0003C', reg: 'REGULAR', addr: 'Chennai, Tamil Nadu' },
        { bpNumber: `${PREFIX}-CUST-04`, name: `${PREFIX} Delhi Retail Unreg`, stateCode: '07', gstin: null, pan: null, reg: 'UNREGISTERED', addr: 'New Delhi, Delhi' },
        { bpNumber: `${PREFIX}-CUST-05`, name: `${PREFIX} Ahmedabad Pharma Co`, stateCode: '24', gstin: '24TESTE0005E1Z9', pan: 'TESTE0005E', reg: 'REGULAR', addr: 'Ahmedabad, Gujarat' }
    ];
    const customers = [];
    for (const s of customerSpecs) {
        customers.push(await upsertOnce(entities.BusinessPartners, { bpNumber: s.bpNumber }, {
            ID: cds.utils.uuid(), bpNumber: s.bpNumber, name: s.name, legalName: `${s.name} Pvt Ltd`,
            roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: `${s.bpNumber.toLowerCase()}@example.test`,
            gstin: s.gstin, pan: s.pan, gstRegistrationType: s.reg, stateCode: s.stateCode, billingAddress: s.addr
        }, manifest, 'BusinessPartners'));
    }

    const vendorSpecs = [
        { bpNumber: `${PREFIX}-VEND-01`, name: `${PREFIX} Mysuru Staffing (194J)`, stateCode: '29', gstin: '29TESTV0001V1Z1', pan: 'TESTV0001V', reg: 'REGULAR', addr: 'Mysuru, Karnataka', tds: true, sec: '194J-T', etype: 'COMPANY' },
        { bpNumber: `${PREFIX}-VEND-02`, name: `${PREFIX} Pune Infra Co (194C Co)`, stateCode: '27', gstin: '27TESTW0002W1Z2', pan: 'TESTW0002W', reg: 'REGULAR', addr: 'Pune, Maharashtra', tds: true, sec: '194C-T', etype: 'COMPANY' },
        { bpNumber: `${PREFIX}-VEND-03`, name: `${PREFIX} Hyderabad Solo (194C Ind)`, stateCode: '36', gstin: '36TESTX0003X1Z3', pan: 'TESTX0003X', reg: 'REGULAR', addr: 'Hyderabad, Telangana', tds: true, sec: '194C-T', etype: 'INDIVIDUAL' },
        { bpNumber: `${PREFIX}-VEND-04`, name: `${PREFIX} Noida NoPAN Vendor`, stateCode: '09', gstin: null, pan: null, reg: 'UNREGISTERED', addr: 'Noida, Uttar Pradesh', tds: true, sec: '194J-T', etype: 'INDIVIDUAL' },
        { bpNumber: `${PREFIX}-VEND-05`, name: `${PREFIX} Hubli Cert Vendor`, stateCode: '29', gstin: '29TESTZ0005Z1Z5', pan: 'TESTZ0005Z', reg: 'REGULAR', addr: 'Hubli, Karnataka', tds: true, sec: '194J-T', etype: 'COMPANY', certNo: 'LDC-TEST-2026', certRate: 2, certTo: '2027-03-31' }
    ];
    const vendors = [];
    for (const s of vendorSpecs) {
        vendors.push(await upsertOnce(entities.BusinessPartners, { bpNumber: s.bpNumber }, {
            ID: cds.utils.uuid(), bpNumber: s.bpNumber, name: s.name, legalName: s.name,
            roleType_code: 'VENDOR', status_code: 'ACTIVE', email: `${s.bpNumber.toLowerCase()}@example.test`,
            gstin: s.gstin, pan: s.pan, gstRegistrationType: s.reg, stateCode: s.stateCode, billingAddress: s.addr,
            isTdsApplicable: s.tds, defaultTdsSection: s.sec, tdsEntityType: s.etype,
            tdsLowerCertNo: s.certNo || null, tdsLowerCertRate: s.certRate || null, tdsLowerCertValidTo: s.certTo || null
        }, manifest, 'BusinessPartners'));
    }

    // 3. 15 Consultants
    const consultants = [];
    for (let i = 1; i <= 15; i++) {
        const empId = `${PREFIX}-EMP-${String(i).padStart(2, '0')}`;
        const status = i >= 14 ? 'INACTIVE' : (i === 13 ? 'BENCH' : 'ACTIVE');
        const isExt = i % 3 === 0;
        consultants.push(await upsertOnce(entities.Consultants, { employeeId: empId }, {
            ID: cds.utils.uuid(),
            employeeId: empId,
            firstName: 'TestCons',
            lastName: `#${String(i).padStart(2, '0')}`,
            fullName: `TestCons #${String(i).padStart(2, '0')} (${PREFIX})`,
            email: `${empId.toLowerCase()}@example.test`,
            billingType: 'HOURLY',
            designation: i <= 5 ? 'Principal Architect' : i <= 10 ? 'Senior Developer' : 'QA Analyst',
            source_code: isExt ? 'EXTERNAL_VENDOR' : 'INTERNAL',
            vendor_ID: isExt ? vendors[i % vendors.length].ID : null,
            status_code: status,
            buyRate: 1200 + i * 50,
            sellRate: 2200 + i * 100,
            currency_code: 'INR',
            country_code: 'IN',
            pan: `TESTP${String(1000 + i)}A`
        }, manifest, 'Consultants'));
    }

    // 4. 4 Isolated Test Users (zero overlap with existing 3 Supabase users)
    const pwHash = hashPassword(TEST_PASS);
    await upsertOnce(entities.Users, { username: `${PREFIX}-ADMIN` }, {
        ID: cds.utils.uuid(), username: `${PREFIX}-ADMIN`, password: pwHash,
        email: 'testerp-2026-admin@example.test', firstName: 'Test', lastName: 'Admin',
        userType_code: 'ADMIN', isApproved: true, isDisabled: false
    }, manifest, 'Users');
    await upsertOnce(entities.Users, { username: `${PREFIX}-CONSULTANT` }, {
        ID: cds.utils.uuid(), username: `${PREFIX}-CONSULTANT`, password: pwHash,
        email: 'testerp-2026-consultant@example.test', firstName: 'Test', lastName: 'Consultant',
        userType_code: 'CONSULTANT', consultant_ID: consultants[0].ID, isApproved: true, isDisabled: false
    }, manifest, 'Users');
    await upsertOnce(entities.Users, { username: `${PREFIX}-CUSTOMER` }, {
        ID: cds.utils.uuid(), username: `${PREFIX}-CUSTOMER`, password: pwHash,
        email: 'testerp-2026-customer@example.test', firstName: 'Test', lastName: 'Customer',
        userType_code: 'PARTNER', businessPartner_ID: customers[0].ID, isApproved: true, isDisabled: false
    }, manifest, 'Users');
    await upsertOnce(entities.Users, { username: `${PREFIX}-VENDOR` }, {
        ID: cds.utils.uuid(), username: `${PREFIX}-VENDOR`, password: pwHash,
        email: 'testerp-2026-vendor@example.test', firstName: 'Test', lastName: 'Vendor',
        userType_code: 'PARTNER', businessPartner_ID: vendors[0].ID, isApproved: true, isDisabled: false
    }, manifest, 'Users');

    // 5. 10 Projects + ProjectAssignments
    const projStatuses = ['ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE', 'COMPLETED', 'COMPLETED', 'ON_HOLD', 'PLANNING', 'ACTIVE'];
    const projects = [];
    for (let i = 1; i <= 10; i++) {
        const code = `${PREFIX}-PRJ-${String(i).padStart(2, '0')}`;
        projects.push(await upsertOnce(entities.Projects, { projectCode: code }, {
            ID: cds.utils.uuid(),
            projectCode: code,
            name: `${PREFIX} Project ${i} (${projStatuses[i - 1]})`,
            customer_ID: customers[(i - 1) % customers.length].ID,
            startDate: '2026-01-01',
            endDate: '2026-12-31',
            status_code: projStatuses[i - 1]
        }, manifest, 'Projects'));
    }

    for (let i = 0; i < 10; i++) {
        const cons = consultants[i];
        const prj = projects[i % 8]; // leave last 2 projects / consultants partially unallocated
        const existingA = await SELECT.one.from(entities.ProjectAssignments).where({ consultant_ID: cons.ID, project_ID: prj.ID });
        if (!existingA) {
            const aid = cds.utils.uuid();
            await INSERT.into(entities.ProjectAssignments).entries({
                ID: aid, consultant_ID: cons.ID, project_ID: prj.ID,
                startDate: '2026-01-01', endDate: '2026-12-31',
                customSellRate: cons.sellRate, customBuyRate: cons.buyRate, currency_code: 'INR'
            });
            trackId(manifest, 'ProjectAssignments', aid);
        } else {
            trackId(manifest, 'ProjectAssignments', existingA.ID);
        }
    }

    // 6. 10 Contracts (5 Customer, 5 Vendor) + Items
    const ccDefs = [
        { num: `${PREFIX}-CC-01`, cust: customers[0], prj: projects[0], status: 'ACTIVE', val: 1000000, start: '2026-01-01', end: '2027-03-31', model: 'TIME_MATERIAL' },
        { num: `${PREFIX}-CC-02`, cust: customers[1], prj: projects[1], status: 'ACTIVE', val: 800000, start: '2026-01-01', end: '2026-05-15', model: 'FIXED_PRICE' }, // expiring soon
        { num: `${PREFIX}-CC-03`, cust: customers[2], prj: projects[2], status: 'DRAFT', val: 500000, start: '2026-04-01', end: '2026-12-31', model: 'TIME_MATERIAL' },
        { num: `${PREFIX}-CC-04`, cust: customers[3], prj: projects[3], status: 'SUBMITTED', val: 600000, start: '2026-04-01', end: '2026-12-31', model: 'MILESTONE' },
        { num: `${PREFIX}-CC-05`, cust: customers[4], prj: projects[4], status: 'TERMINATED', val: 400000, start: '2025-01-01', end: '2025-12-31', model: 'FIXED_PRICE' }
    ];
    const custContracts = [];
    const custContractItems = [];
    for (const d of ccDefs) {
        const cc = await upsertOnce(entities.CustomerContracts, { contractNumber: d.num }, {
            ID: cds.utils.uuid(), contractNumber: d.num, description: `${d.num} Frame Agreement`,
            customer_ID: d.cust.ID, project_ID: d.prj.ID, startDate: d.start, endDate: d.end,
            totalValue: d.val, currency_code: 'INR', status_code: d.status
        }, manifest, 'CustomerContracts');
        custContracts.push(cc);
        const cci = await upsertOnce(entities.CustomerContractItems, { contract_ID: cc.ID, itemNumber: '10' }, {
            ID: cds.utils.uuid(), contract_ID: cc.ID, itemNumber: '10',
            description: `${d.num} Primary Line`, billingModel: d.model, targetValue: d.val, currency_code: 'INR'
        }, manifest, 'CustomerContractItems');
        custContractItems.push(cci);
    }
    // Add an amendment version snapshot on CC-01
    await upsertOnce(entities.ContractVersions, { contractType: 'CUSTOMER', contractId: custContracts[0].ID, versionNumber: 1 }, {
        ID: cds.utils.uuid(), contractType: 'CUSTOMER', contractId: custContracts[0].ID, versionNumber: 1,
        snapshotJson: JSON.stringify(custContracts[0]), reason: `${PREFIX} Initial baseline amendment`, changedBy: `${PREFIX}-ADMIN`, changedAt: nowIso
    }, manifest, 'ContractVersions');

    const vcDefs = [
        { num: `${PREFIX}-VC-01`, vend: vendors[0], prj: projects[0], status: 'ACTIVE', val: 1000000, start: '2026-01-01', end: '2027-03-31' },
        { num: `${PREFIX}-VC-02`, vend: vendors[1], prj: projects[1], status: 'ACTIVE', val: 500000, start: '2026-01-01', end: '2027-03-31' },
        { num: `${PREFIX}-VC-03`, vend: vendors[2], prj: projects[2], status: 'EXPIRED', val: 300000, start: '2025-01-01', end: '2025-12-31' },
        { num: `${PREFIX}-VC-04`, vend: vendors[3], prj: projects[3], status: 'ACTIVE', val: 400000, start: '2026-01-01', end: '2027-03-31' },
        { num: `${PREFIX}-VC-05`, vend: vendors[4], prj: projects[4], status: 'DRAFT', val: 350000, start: '2026-04-01', end: '2027-03-31' }
    ];
    const vendContracts = [];
    const vendContractItems = [];
    for (const d of vcDefs) {
        const vc = await upsertOnce(entities.VendorContracts, { contractNumber: d.num }, {
            ID: cds.utils.uuid(), contractNumber: d.num, description: `${d.num} Subcontract`,
            vendor_ID: d.vend.ID, project_ID: d.prj.ID, startDate: d.start, endDate: d.end,
            valueLimit: d.val, currency_code: 'INR', status_code: d.status
        }, manifest, 'VendorContracts');
        vendContracts.push(vc);
        const vci = await upsertOnce(entities.VendorContractItems, { contract_ID: vc.ID, itemNumber: '10' }, {
            ID: cds.utils.uuid(), contract_ID: vc.ID, itemNumber: '10',
            description: `${d.num} Resource Supply`, targetValue: d.val, currency_code: 'INR'
        }, manifest, 'VendorContractItems');
        vendContractItems.push(vci);
    }

    // 7. 10 POs (5 Customer, 5 Vendor)
    const custPOs = [];
    const custPOItems = [];
    const poStatuses5 = ['APPROVED', 'APPROVED', 'DRAFT', 'CLOSED', 'APPROVED'];
    for (let i = 0; i < 5; i++) {
        const cc = custContracts[i < 2 ? i : 0];
        const cci = custContractItems[i < 2 ? i : 0];
        const poNum = `${PREFIX}-CPO-0${i + 1}`;
        const po = await upsertOnce(entities.CustomerPOs, { customerContract_ID: cc.ID, poNumber: poNum }, {
            ID: cds.utils.uuid(), poNumber: poNum, date: '2026-01-15', status_code: poStatuses5[i], customerContract_ID: cc.ID
        }, manifest, 'CustomerPOs');
        custPOs.push(po);
        const poi = await upsertOnce(entities.CustomerPOItems, { po_ID: po.ID, itemNumber: '10' }, {
            ID: cds.utils.uuid(), po_ID: po.ID, itemNumber: '10', allocatedAmount: 150000, currency_code: 'INR', contractItem_ID: cci.ID
        }, manifest, 'CustomerPOItems');
        custPOItems.push(poi);
    }

    const vendPOs = [];
    const vendPOItems = [];
    for (let i = 0; i < 5; i++) {
        const vc = vendContracts[i === 2 ? 0 : i];
        const vci = vendContractItems[i === 2 ? 0 : i];
        const poNum = `${PREFIX}-VPO-0${i + 1}`;
        const po = await upsertOnce(entities.VendorPOs, { poNumber: poNum }, {
            ID: cds.utils.uuid(), poNumber: poNum, date: '2026-01-20', status_code: poStatuses5[i], vendorContract_ID: vc.ID
        }, manifest, 'VendorPOs');
        vendPOs.push(po);
        const poi = await upsertOnce(entities.VendorPOItems, { po_ID: po.ID, itemNumber: '10' }, {
            ID: cds.utils.uuid(), po_ID: po.ID, itemNumber: '10', orderedAmount: 600000, currency_code: 'INR',
            poType_code: 'TIME_MATERIAL', project_ID: projects[i].ID, vendorContractItem_ID: vci.ID
        }, manifest, 'VendorPOItems');
        vendPOItems.push(poi);
    }

    // 8. 50 Timesheets across 10 TimesheetHeaders (batch-friendly)
    const tsHeaderStatuses = ['APPROVED', 'APPROVED', 'APPROVED', 'APPROVED', 'SUBMITTED', 'SUBMITTED', 'DRAFT', 'DRAFT', 'REJECTED', 'APPROVED'];
    const tsToInsert = [];
    for (let h = 0; h < 10; h++) {
        const tsNum = `${PREFIX}-TS-${String(h + 1).padStart(3, '0')}`;
        const cons = consultants[h % 5];
        const hdr = await upsertOnce(entities.TimesheetHeaders, { timesheetNumber: tsNum }, {
            ID: cds.utils.uuid(), timesheetNumber: tsNum, consultant_ID: cons.ID, billingType: 'HOURLY', status_code: tsHeaderStatuses[h]
        }, manifest, 'TimesheetHeaders');
        const existingForHdr = await SELECT.from(entities.Timesheets).columns('ID', 'date').where({ header_ID: hdr.ID });
        const existingDates = new Set(existingForHdr.map(r => String(r.date).slice(0, 10)));
        for (const r of existingForHdr) trackId(manifest, 'Timesheets', r.ID);
        for (let d = 1; d <= 5; d++) {
            const dt = `2026-04-${String(Math.min(28, h * 2 + d)).padStart(2, '0')}`;
            if (!existingDates.has(dt)) {
                const tid = cds.utils.uuid();
                tsToInsert.push({
                    ID: tid, header_ID: hdr.ID, consultant_ID: cons.ID, project_ID: projects[h % 5].ID,
                    date: dt, hoursWorked: 8, taskDetails: `${PREFIX} Delivery work H${h + 1}-D${d}`, status_code: tsHeaderStatuses[h]
                });
                trackId(manifest, 'Timesheets', tid);
            }
        }
    }
    if (tsToInsert.length > 0) {
        await INSERT.into(entities.Timesheets).entries(tsToInsert);
    }
    console.log(`[test-data:seed] Timesheets synced (+${tsToInsert.length} inserted).`);

    // 9. 20 Customer Invoices (covering all GST & lifecycle scenarios) + Payments
    const custInvSpecs = [
        // 1: KA -> KA Intra-state 18% PAID
        { num: `${PREFIX}-CINV-01`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '10000.00', rule: r18Intra, status: 'PAID', paid: '11800.00', docType: 'INVOICE', date: '2026-04-10', due: '2026-05-10' },
        // 2: KA -> MH Inter-state 18% PARTIALLY_PAID
        { num: `${PREFIX}-CINV-02`, cust: customers[1], cc: custContracts[1], cci: custContractItems[1], po: custPOs[1], poi: custPOItems[1], base: '10000.00', rule: r18Inter, status: 'PARTIALLY_PAID', paid: '5000.00', docType: 'INVOICE', date: '2026-04-12', due: '2026-05-12' },
        // 3: KA -> TN Inter-state 12% SENT
        { num: `${PREFIX}-CINV-03`, cust: customers[2], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '10000.00', rule: r12Inter, status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-15', due: '2026-05-15' },
        // 4: KA -> DL Unregistered B2C 18% OVERDUE
        { num: `${PREFIX}-CINV-04`, cust: customers[3], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '8000.00', rule: r18Inter, status: 'OVERDUE', paid: '0.00', docType: 'INVOICE', date: '2026-01-10', due: '2026-02-10' },
        // 5: KA -> KA 5% GST DRAFT
        { num: `${PREFIX}-CINV-05`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '5000.00', rule: r5Intra, status: 'DRAFT', paid: '0.00', docType: 'INVOICE', date: '2026-04-20', due: '2026-05-20' },
        // 6: Exempt supply
        { num: `${PREFIX}-CINV-06`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '5000.00', taxability: 'EXEMPT', status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-22', due: '2026-05-22' },
        // 7: Nil-rated supply
        { num: `${PREFIX}-CINV-07`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '4000.00', taxability: 'NIL_RATED', status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-23', due: '2026-05-23' },
        // 8: Non-GST supply
        { num: `${PREFIX}-CINV-08`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '3000.00', taxability: 'NON_GST', status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-24', due: '2026-05-24' },
        // 9: Reverse Charge (RCM)
        { num: `${PREFIX}-CINV-09`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '10000.00', rule: r18Intra, rcm: true, status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-25', due: '2026-05-25' },
        // 10: Tax-Inclusive pricing
        { num: `${PREFIX}-CINV-10`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '1180.00', rule: r18Intra, inclusive: true, status: 'PAID', paid: '1180.00', docType: 'INVOICE', date: '2026-04-26', due: '2026-05-26' },
        // 11: Rounding whole-unit
        { num: `${PREFIX}-CINV-11`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '1000.48', rule: r5Intra, roundOff: true, status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-27', due: '2026-05-27' },
        // 12: Historical effective-dated rule (2025-03-15 -> 12%)
        { num: `${PREFIX}-CINV-12`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '10000.00', rule: r18IntraHist, status: 'PAID', paid: '11200.00', docType: 'INVOICE', date: '2025-03-15', due: '2025-04-15' },
        // 13: CANCELLED invoice
        { num: `${PREFIX}-CINV-13`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '2000.00', rule: r18Intra, status: 'CANCELLED', paid: '0.00', docType: 'INVOICE', date: '2026-04-01', due: '2026-05-01' },
        // 14: CREDIT_NOTE against CINV-01
        { num: `${PREFIX}-CINV-14`, cust: customers[0], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0], base: '2000.00', rule: r18Intra, status: 'SENT', paid: '0.00', docType: 'CREDIT_NOTE', origRef: 0, date: '2026-04-28', due: '2026-05-28' },
        // 15: DEBIT_NOTE against CINV-02
        { num: `${PREFIX}-CINV-15`, cust: customers[1], cc: custContracts[1], cci: custContractItems[1], po: custPOs[1], poi: custPOItems[1], base: '2000.00', rule: r18Inter, status: 'SENT', paid: '0.00', docType: 'DEBIT_NOTE', origRef: 1, date: '2026-04-29', due: '2026-05-29' }
    ];
    // Pad to 20 CustomerInvoices
    for (let k = 16; k <= 20; k++) {
        custInvSpecs.push({
            num: `${PREFIX}-CINV-${k}`, cust: customers[k % customers.length], cc: custContracts[0], cci: custContractItems[0], po: custPOs[0], poi: custPOItems[0],
            base: '5000.00', rule: customers[k % customers.length].stateCode === '29' ? r18Intra : r18Inter,
            status: k % 2 === 0 ? 'PAID' : 'PARTIALLY_PAID', paid: k % 2 === 0 ? '5900.00' : '2950.00',
            docType: 'INVOICE', date: '2026-05-01', due: '2026-06-01'
        });
    }

    console.log('[test-data:seed] Seeding 20 CustomerInvoices...');
    const createdCustInvoices = [];
    for (const sp of custInvSpecs) {
        const gst = calculateGst({
            amount: sp.base,
            taxability: sp.taxability || 'TAXABLE',
            rule: sp.rule || null,
            isTaxInclusive: Boolean(sp.inclusive),
            isReverseCharge: Boolean(sp.rcm),
            documentType: sp.docType,
            applyWholeUnitRoundOff: Boolean(sp.roundOff)
        });
        const totalMinor = toMinor(gst.totalAmount);
        const paidMinor = toMinor(sp.paid);
        const outMinor = totalMinor - paidMinor;

        const inv = await upsertOnce(entities.CustomerInvoices, { invoiceNumber: sp.num }, {
            ID: cds.utils.uuid(),
            invoiceNumber: sp.num,
            documentType: sp.docType,
            originalInvoice_ID: sp.origRef !== undefined ? createdCustInvoices[sp.origRef].ID : null,
            customer_ID: sp.cust.ID,
            project_ID: projects[0].ID,
            customerContract_ID: sp.cc.ID,
            customerPO_ID: sp.po.ID,
            billingPeriodStart: sp.date,
            billingPeriodEnd: sp.date,
            subtotalAmount: gst.taxableAmount,
            taxableAmount: gst.taxableAmount,
            taxAmount: gst.invoiceTaxAddedAmount,
            cgstAmount: gst.cgstAmount,
            sgstAmount: gst.sgstAmount,
            igstAmount: gst.igstAmount,
            utgstAmount: gst.utgstAmount,
            cessAmount: gst.cessAmount,
            roundOffAmount: gst.roundOffAmount,
            totalAmount: gst.totalAmount,
            paidAmount: sp.paid,
            outstandingAmount: fromMinor(outMinor),
            paidAt: sp.status === 'PAID' ? nowIso : null,
            currency_code: 'INR',
            dueDate: sp.due,
            supplierStateCode: '29',
            placeOfSupplyStateCode: sp.cust.stateCode,
            supplyType: gst.supplyType || 'INTRA_STATE',
            isReverseCharge: Boolean(sp.rcm),
            isTaxInclusive: Boolean(sp.inclusive),
            fiscalYear: getIndianFiscalYear(sp.date),
            partyLegalName: sp.cust.legalName,
            partyGstin: sp.cust.gstin,
            partyPan: sp.cust.pan,
            partyAddress: sp.cust.billingAddress,
            taxSnapshotJson: buildTaxSnapshot({ rule: sp.rule, gstResult: gst, hsnSacCode: '998313-T', supplierStateCode: '29', placeOfSupplyStateCode: sp.cust.stateCode }),
            status_code: sp.status
        }, manifest, 'CustomerInvoices');
        createdCustInvoices.push(inv);

        await upsertOnce(entities.CustomerInvoiceItems, { invoice_ID: inv.ID, itemNumber: '10' }, {
            ID: cds.utils.uuid(), invoice_ID: inv.ID, itemNumber: '10',
            description: `${sp.num} Line Item`, hsnSacCode: '998313-T', taxability: gst.taxability,
            quantity: 1, rate: gst.taxableAmount, taxableAmount: gst.taxableAmount, amount: gst.taxableAmount,
            cgstRate: gst.cgstRate, cgstAmount: gst.cgstAmount, sgstRate: gst.sgstRate, sgstAmount: gst.sgstAmount,
            igstRate: gst.igstRate, igstAmount: gst.igstAmount, lineTotal: gst.totalAmount,
            project_ID: projects[0].ID, customerContractItem_ID: sp.cci.ID, customerPOItem_ID: sp.poi.ID
        }, manifest, 'CustomerInvoiceItems');

        if (paidMinor > 0n) {
            const existingPay = await SELECT.one.from(entities.Payments).where({ invoiceType: 'CUSTOMER', invoiceId: inv.ID });
            if (!existingPay) {
                const pid = cds.utils.uuid();
                await INSERT.into(entities.Payments).entries({
                    ID: pid, invoiceType: 'CUSTOMER', invoiceId: inv.ID, paymentDate: sp.date,
                    amount: sp.paid, tdsAmount: '0.00', netAmount: sp.paid, currency_code: 'INR',
                    method: 'NEFT', referenceNo: `${sp.num}-UTR`, status: 'POSTED', reason: `${PREFIX} Receipt`
                });
                trackId(manifest, 'Payments', pid);
            } else {
                trackId(manifest, 'Payments', existingPay.ID);
            }
        }
    }

    // 10. 15 Vendor Invoices (covering GST + TDS 194J, 194C, noPan, lowerCert, partial/full/reversal)
    const vendInvSpecs = [
        { num: `${PREFIX}-VINV-01`, vend: vendors[0], vc: vendContracts[0], po: vendPOs[0], poi: vendPOItems[0], base: '50000.00', rule: r18Intra, tdsSec: tds194J, status: 'PAID' },
        { num: `${PREFIX}-VINV-02`, vend: vendors[1], vc: vendContracts[1], po: vendPOs[1], poi: vendPOItems[1], base: '40000.00', rule: r18Inter, tdsSec: tds194CCo, status: 'PARTIALLY_PAID' },
        { num: `${PREFIX}-VINV-03`, vend: vendors[2], vc: vendContracts[0], po: vendPOs[0], poi: vendPOItems[0], base: '40000.00', rule: r18Inter, tdsSec: tds194CInd, status: 'APPROVED' },
        { num: `${PREFIX}-VINV-04`, vend: vendors[3], vc: vendContracts[3], po: vendPOs[3], poi: vendPOItems[3], base: '50000.00', rule: r18Inter, tdsSec: tds194J, status: 'APPROVED' }, // no PAN -> 20%
        { num: `${PREFIX}-VINV-05`, vend: vendors[4], vc: vendContracts[0], po: vendPOs[0], poi: vendPOItems[0], base: '50000.00', rule: r18Intra, tdsSec: tds194J, status: 'PAID' } // lower cert -> 2%
    ];
    for (let k = 6; k <= 15; k++) {
        const v = vendors[k % vendors.length];
        vendInvSpecs.push({
            num: `${PREFIX}-VINV-${String(k).padStart(2, '0')}`,
            vend: v, vc: vendContracts[0], po: vendPOs[0], poi: vendPOItems[0],
            base: k % 4 === 0 ? '20000.00' : '35000.00', // k%4===0 tests below 30000 single threshold!
            rule: v.stateCode === '29' ? r18Intra : r18Inter,
            tdsSec: v.defaultTdsSection === '194C-T' ? tds194CCo : tds194J,
            status: k % 3 === 0 ? 'PAID' : (k % 3 === 1 ? 'RECEIVED' : 'APPROVED')
        });
    }

    console.log('[test-data:seed] Seeding 15 VendorInvoices...');
    for (let idx = 0; idx < vendInvSpecs.length; idx++) {
        const sp = vendInvSpecs[idx];
        const gst = calculateGst({ amount: sp.base, rule: sp.rule });
        const tds = calculateTds({
            vendor: sp.vend, tdsSection: sp.tdsSec, baseAmount: sp.base,
            grossPayableAmount: gst.totalAmount, invoiceDate: '2026-05-01'
        });
        const totalMinor = toMinor(gst.totalAmount);
        const tdsMinor = toMinor(tds.tdsAmount);
        let paidMinor = 0n;
        if (sp.status === 'PAID') paidMinor = totalMinor;
        else if (sp.status === 'PARTIALLY_PAID') paidMinor = toMinor('20000.00') + tdsMinor;

        const vi = await upsertOnce(entities.VendorInvoices, { invoiceNumber: sp.num }, {
            ID: cds.utils.uuid(),
            vendorInvoiceRef: `${sp.num}-EXT`,
            invoiceNumber: sp.num,
            documentType: 'INVOICE',
            vendor_ID: sp.vend.ID,
            vendorContract_ID: sp.vc.ID,
            vendorPO_ID: sp.po.ID,
            subtotalAmount: gst.taxableAmount,
            taxableAmount: gst.taxableAmount,
            taxAmount: gst.totalTaxAmount,
            cgstAmount: gst.cgstAmount,
            sgstAmount: gst.sgstAmount,
            igstAmount: gst.igstAmount,
            totalAmount: gst.totalAmount,
            tdsSection: tds.sectionCode,
            tdsRate: tds.rate,
            tdsAmount: tds.tdsAmount,
            netPayableAmount: tds.netPayableAmount,
            paidAmount: fromMinor(paidMinor),
            outstandingAmount: fromMinor(totalMinor - paidMinor),
            paidAt: sp.status === 'PAID' ? nowIso : null,
            currency_code: 'INR',
            receivedDate: '2026-05-01',
            dueDate: '2026-05-31',
            supplierStateCode: sp.vend.stateCode,
            placeOfSupplyStateCode: '29',
            supplyType: sp.vend.stateCode === '29' ? 'INTRA_STATE' : 'INTER_STATE',
            fiscalYear: '2026-27',
            partyLegalName: sp.vend.legalName,
            partyGstin: sp.vend.gstin,
            partyPan: sp.vend.pan,
            partyAddress: sp.vend.billingAddress,
            taxSnapshotJson: buildTaxSnapshot({ rule: sp.rule, gstResult: gst, tdsResult: tds, hsnSacCode: '998313-T', supplierStateCode: sp.vend.stateCode, placeOfSupplyStateCode: '29' }),
            status_code: sp.status
        }, manifest, 'VendorInvoices');

        await upsertOnce(entities.VendorInvoiceItems, { invoice_ID: vi.ID, itemNumber: '10' }, {
            ID: cds.utils.uuid(), invoice_ID: vi.ID, itemNumber: '10',
            description: `${sp.num} Subcontract Line`, hsnSacCode: '998313-T', taxability: 'TAXABLE',
            quantity: 1, rate: gst.taxableAmount, taxableAmount: gst.taxableAmount, amount: gst.taxableAmount,
            cgstRate: gst.cgstRate, cgstAmount: gst.cgstAmount, sgstRate: gst.sgstRate, sgstAmount: gst.sgstAmount,
            igstRate: gst.igstRate, igstAmount: gst.igstAmount, lineTotal: gst.totalAmount, vendorPOItem_ID: sp.poi.ID
        }, manifest, 'VendorInvoiceItems');

        if (paidMinor > 0n) {
            const existingPay = await SELECT.one.from(entities.Payments).where({ invoiceType: 'VENDOR', invoiceId: vi.ID });
            if (!existingPay) {
                const pid = cds.utils.uuid();
                const netPaid = paidMinor - tdsMinor;
                await INSERT.into(entities.Payments).entries({
                    ID: pid, invoiceType: 'VENDOR', invoiceId: vi.ID, paymentDate: '2026-05-10',
                    amount: fromMinor(paidMinor), tdsAmount: fromMinor(tdsMinor), netAmount: fromMinor(netPaid),
                    currency_code: 'INR', method: 'NEFT', referenceNo: `${sp.num}-UTR`, status: 'POSTED', reason: `${PREFIX} Vendor settlement`
                });
                trackId(manifest, 'Payments', pid);
            } else {
                trackId(manifest, 'Payments', existingPay.ID);
            }
        }
    }

    // Add a REVERSED + Reversing Payment pair on CINV-02 to ensure reversal ledger data exists
    const cinv2 = createdCustInvoices[1];
    if (cinv2) {
        const origRev = await SELECT.one.from(entities.Payments).where({ referenceNo: `${PREFIX}-REV-ORIG` });
        if (!origRev) {
            const origId = cds.utils.uuid();
            const revId = cds.utils.uuid();
            await INSERT.into(entities.Payments).entries([
                {
                    ID: origId, invoiceType: 'CUSTOMER', invoiceId: cinv2.ID, paymentDate: '2026-04-14',
                    amount: '1000.00', tdsAmount: '0.00', netAmount: '1000.00', currency_code: 'INR',
                    method: 'CHEQUE', referenceNo: `${PREFIX}-REV-ORIG`, status: 'REVERSED', reason: 'Cheque bounce test'
                },
                {
                    ID: revId, invoiceType: 'CUSTOMER', invoiceId: cinv2.ID, paymentDate: '2026-04-15',
                    amount: '-1000.00', tdsAmount: '0.00', netAmount: '-1000.00', currency_code: 'INR',
                    method: 'CHEQUE', referenceNo: `${PREFIX}-REV-ORIG`, status: 'POSTED', reversalOf_ID: origId, reason: 'Reversal of bounced cheque'
                }
            ]);
            trackId(manifest, 'Payments', origId);
            trackId(manifest, 'Payments', revId);
        }
    }

    saveManifest(manifest);
    console.log(`[test-data:seed] Seeded ${PREFIX} dataset successfully! Manifest saved.`);
}

if (require.main === module) {
    runSeed()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error('[test-data:seed] FAILED:', err);
            process.exit(1);
        });
}

module.exports = { runSeed, TEST_PASS };
