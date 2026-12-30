'use strict';

try {
    if (typeof process.loadEnvFile === 'function') process.loadEnvFile();
} catch {}

const { Client } = require('pg');
const cds = require('@sap/cds');
const { hashPassword } = require('../srv/handlers/auth-helper');
const { toMinor, fromMinor, getIndianFiscalYear } = require('../srv/lib/financial-engine');
const { calculateGst, calculateTds, buildTaxSnapshot } = require('../srv/lib/tax-engine');

async function main() {
    if (process.env.NODE_ENV === 'production' || process.env.CDS_ENV === 'production') {
        throw new Error('SAFETY ABORT: Do not run wipe-and-seed in production.');
    }
    const confirmed = process.argv.includes('--confirm-wipe') || process.env.CONFIRM_WIPE === 'YES';
    if (!confirmed) {
        throw new Error('SAFETY ABORT: Explicit confirmation required. Pass --confirm-wipe or set CONFIRM_WIPE=YES to wipe and seed.');
    }
    const adminPass = process.env.SEED_ADMIN_PASS;
    const userPass = process.env.SEED_USER_PASS;
    if (!adminPass || !userPass) {
        throw new Error('SAFETY ABORT: SEED_ADMIN_PASS and SEED_USER_PASS environment variables are required.');
    }

    const fs = require('node:fs');
    const sslCa = process.env.PG_SSL_CA_PATH
        ? fs.readFileSync(process.env.PG_SSL_CA_PATH, 'utf8')
        : (process.env.PG_SSL_CA || undefined);

    const client = new Client({
        host: process.env.CDS_REQUIRES_DB_CREDENTIALS_HOST,
        port: Number(process.env.CDS_REQUIRES_DB_CREDENTIALS_PORT || 5432),
        database: process.env.CDS_REQUIRES_DB_CREDENTIALS_DATABASE,
        user: process.env.CDS_REQUIRES_DB_CREDENTIALS_USER,
        password: process.env.CDS_REQUIRES_DB_CREDENTIALS_PASSWORD,
        ssl: { rejectUnauthorized: true, ...(sslCa ? { ca: sslCa } : {}) }
    });
    await client.connect();
    console.log('[fresh-seed] Connected to Supabase PostgreSQL.');

    // 1. Wipe all non-CodeList tables in reverse-FK order (preserves CodeLists & sap_common_*)
    const wipeTables = [
        'sap_changelog_changes',
        'cds_outbox_messages',
        'contractmanagement_attachments',
        'contractmanagement_notes',
        'contractmanagement_contractexpiryreminders',
        'contractmanagement_contractversions',
        'contractmanagement_statushistory',
        'contractmanagement_payments',
        'contractmanagement_timesheets',
        'contractmanagement_timesheetheaders',
        'contractmanagement_vendorinvoiceitems',
        'contractmanagement_vendorinvoices',
        'contractmanagement_customerinvoiceitems',
        'contractmanagement_customerinvoices',
        'contractmanagement_vendorpoitems',
        'contractmanagement_vendorpos',
        'contractmanagement_customerpoitems',
        'contractmanagement_customerpos',
        'contractmanagement_vendorcontractitems',
        'contractmanagement_vendorcontracts',
        'contractmanagement_customercontractitems',
        'contractmanagement_customercontracts',
        'contractmanagement_projectassignments',
        'contractmanagement_projects',
        'contractmanagement_users',
        'contractmanagement_consultants',
        'contractmanagement_businesspartners',
        'contractmanagement_exchangerates',
        'contractmanagement_tdssections',
        'contractmanagement_taxrules',
        'contractmanagement_hsnsaccodes',
        'contractmanagement_taxcodes',
        'contractmanagement_numberranges'
    ];
    for (const tbl of wipeTables) {
        await client.query(`DELETE FROM ${tbl}`);
    }
    await client.end();
    console.log('[fresh-seed] Wiped all existing data cleanly (CodeLists preserved).');

    // 2. Connect via CAP CQL for clean typed inserts
    process.env.CDS_ENV = 'supabase';
    const csn = await cds.load(['db', 'srv']);
    cds.model = csn;
    await cds.connect.to('db');
    const e = cds.reflect(csn).entities('contractmanagement');
    const nowIso = new Date().toISOString();

    // 3. Configurable TaxCodes, HSN/SAC, TaxRules, TdsSections, ExchangeRates
    const tc18 = { ID: cds.utils.uuid(), code: 'GST_18', name: 'GST 18%', taxability: 'TAXABLE', description: 'Standard 18% GST for IT & Consulting Services', isActive: true };
    const tc12 = { ID: cds.utils.uuid(), code: 'GST_12', name: 'GST 12%', taxability: 'TAXABLE', description: 'Standard 12% GST slab', isActive: true };
    const tc5 = { ID: cds.utils.uuid(), code: 'GST_5', name: 'GST 5%', taxability: 'TAXABLE', description: 'Reduced 5% GST slab', isActive: true };
    const tcExempt = { ID: cds.utils.uuid(), code: 'EXEMPT', name: 'Exempt Supply', taxability: 'EXEMPT', description: 'GST Exempt Services', isActive: true };
    const tcNil = { ID: cds.utils.uuid(), code: 'NIL_RATED', name: 'Nil Rated', taxability: 'NIL_RATED', description: '0% Nil Rated Supply', isActive: true };
    const tcNonGst = { ID: cds.utils.uuid(), code: 'NON_GST', name: 'Non-GST Supply', taxability: 'NON_GST', description: 'Outside GST scope', isActive: true };
    await INSERT.into(e.TaxCodes).entries([tc18, tc12, tc5, tcExempt, tcNil, tcNonGst]);

    await INSERT.into(e.HsnSacCodes).entries([
        { ID: cds.utils.uuid(), code: '998313', codeType: 'SAC', description: 'Information technology consulting and support services', defaultTaxCode_ID: tc18.ID, isActive: true },
        { ID: cds.utils.uuid(), code: '998314', codeType: 'SAC', description: 'Information technology design and development services', defaultTaxCode_ID: tc18.ID, isActive: true },
        { ID: cds.utils.uuid(), code: '998311', codeType: 'SAC', description: 'Management consulting and management services', defaultTaxCode_ID: tc18.ID, isActive: true }
    ]);

    const r18IntraHist = { ID: cds.utils.uuid(), taxCode_ID: tc18.ID, supplyType: 'INTRA_STATE', cgstRate: 6, sgstRate: 6, igstRate: 0, utgstRate: 0, cessRate: 0, effectiveFrom: '2024-01-01', effectiveTo: '2025-03-31', isActive: true, notes: 'Historical intra-state slab' };
    const r18Intra = { ID: cds.utils.uuid(), taxCode_ID: tc18.ID, supplyType: 'INTRA_STATE', cgstRate: 9, sgstRate: 9, igstRate: 0, utgstRate: 0, cessRate: 0, effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true, notes: 'Current intra-state 18%' };
    const r18Inter = { ID: cds.utils.uuid(), taxCode_ID: tc18.ID, supplyType: 'INTER_STATE', cgstRate: 0, sgstRate: 0, igstRate: 18, utgstRate: 0, cessRate: 0, effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true, notes: 'Current inter-state 18%' };
    const r12Inter = { ID: cds.utils.uuid(), taxCode_ID: tc12.ID, supplyType: 'INTER_STATE', cgstRate: 0, sgstRate: 0, igstRate: 12, utgstRate: 0, cessRate: 0, effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true, notes: 'Current inter-state 12%' };
    const r5Intra = { ID: cds.utils.uuid(), taxCode_ID: tc5.ID, supplyType: 'INTRA_STATE', cgstRate: 2.5, sgstRate: 2.5, igstRate: 0, utgstRate: 0, cessRate: 0, effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true, notes: 'Current intra-state 5%' };
    await INSERT.into(e.TaxRules).entries([r18IntraHist, r18Intra, r18Inter, r12Inter, r5Intra]);

    const tds194J = { ID: cds.utils.uuid(), sectionCode: '194J', description: 'Fees for Professional or Technical Services', entityType: 'ALL', rate: 10, noPanRate: 20, singleThreshold: 30000, annualThreshold: 30000, effectiveFrom: '2025-04-01', isActive: true };
    const tds194CInd = { ID: cds.utils.uuid(), sectionCode: '194C', description: 'Payments to Contractors (Individual/HUF)', entityType: 'INDIVIDUAL', rate: 1, noPanRate: 20, singleThreshold: 30000, annualThreshold: 100000, effectiveFrom: '2025-04-01', isActive: true };
    const tds194CCo = { ID: cds.utils.uuid(), sectionCode: '194C', description: 'Payments to Contractors (Company/Firm)', entityType: 'COMPANY', rate: 2, noPanRate: 20, singleThreshold: 30000, annualThreshold: 100000, effectiveFrom: '2025-04-01', isActive: true };
    await INSERT.into(e.TdsSections).entries([tds194J, tds194CInd, tds194CCo]);

    await INSERT.into(e.ExchangeRates).entries([
        { ID: cds.utils.uuid(), fromCurrency_code: 'USD', toCurrency_code: 'INR', rate: 84.50, effectiveDate: '2026-04-01', source: 'RBI Reference' },
        { ID: cds.utils.uuid(), fromCurrency_code: 'EUR', toCurrency_code: 'INR', rate: 91.20, effectiveDate: '2026-04-01', source: 'RBI Reference' }
    ]);

    // 4. 5 Realistic Customers + 5 Realistic Vendors
    const customers = [
        { ID: cds.utils.uuid(), bpNumber: 'CUST101', name: 'Infosys Edge Solutions Pvt Ltd', legalName: 'Infosys Edge Solutions Private Limited', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'ap@infosysedge.in', phone: '+91 80 4112 9001', gstin: '29AABCI1234A1Z5', pan: 'AABCI1234A', gstRegistrationType: 'REGULAR', stateCode: '29', billingAddress: 'Electronic City Phase 1, Bengaluru, Karnataka 560100' },
        { ID: cds.utils.uuid(), bpNumber: 'CUST102', name: 'Mahindra Industrial Systems Ltd', legalName: 'Mahindra Industrial Systems Limited', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'finance@mahindraind.in', phone: '+91 20 6601 4400', gstin: '27AABCM2345B1Z6', pan: 'AABCM2345B', gstRegistrationType: 'REGULAR', stateCode: '27', billingAddress: 'Chakan MIDC Phase II, Pune, Maharashtra 410501' },
        { ID: cds.utils.uuid(), bpNumber: 'CUST103', name: 'TVS Precision Components Pvt Ltd', legalName: 'TVS Precision Components Private Limited', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'accounts@tvsprecision.in', phone: '+91 44 2833 7700', gstin: '33AABCT3456C1Z7', pan: 'AABCT3456C', gstRegistrationType: 'REGULAR', stateCode: '33', billingAddress: 'Ambattur Industrial Estate, Chennai, Tamil Nadu 600058' },
        { ID: cds.utils.uuid(), bpNumber: 'CUST104', name: 'Capital Retail Ventures', legalName: 'Capital Retail Ventures LLP', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'billing@capitalretail.in', phone: '+91 11 4502 8800', gstin: null, pan: null, gstRegistrationType: 'UNREGISTERED', stateCode: '07', billingAddress: 'Connaught Place, New Delhi 110001' },
        { ID: cds.utils.uuid(), bpNumber: 'CUST105', name: 'Zydus BioLabs Pvt Ltd', legalName: 'Zydus BioLabs Private Limited', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'vendorpay@zydusbiolabs.in', phone: '+91 79 2686 9100', gstin: '24AABCZ5678E1Z9', pan: 'AABCZ5678E', gstRegistrationType: 'REGULAR', stateCode: '24', billingAddress: 'SG Highway, Ahmedabad, Gujarat 380015' }
    ];
    const vendors = [
        { ID: cds.utils.uuid(), bpNumber: 'VEND101', name: 'Deccan Cloud Staffing LLP', legalName: 'Deccan Cloud Staffing LLP', roleType_code: 'VENDOR', status_code: 'ACTIVE', email: 'ar@deccancloud.in', phone: '+91 821 241 5500', gstin: '29AABCD1111V1Z1', pan: 'AABCD1111V', gstRegistrationType: 'REGULAR', stateCode: '29', billingAddress: 'Hebbal Industrial Area, Mysuru, Karnataka 570016', isTdsApplicable: true, defaultTdsSection: '194J', tdsEntityType: 'COMPANY' },
        { ID: cds.utils.uuid(), bpNumber: 'VEND102', name: 'Sahyadri Engineering Services Pvt Ltd', legalName: 'Sahyadri Engineering Services Private Limited', roleType_code: 'VENDOR', status_code: 'ACTIVE', email: 'billing@sahyadrieng.in', phone: '+91 22 4005 6200', gstin: '27AABCS2222W1Z2', pan: 'AABCS2222W', gstRegistrationType: 'REGULAR', stateCode: '27', billingAddress: 'Andheri East, Mumbai, Maharashtra 400069', isTdsApplicable: true, defaultTdsSection: '194C', tdsEntityType: 'COMPANY' },
        { ID: cds.utils.uuid(), bpNumber: 'VEND103', name: 'Ramesh Kulkarni Associates', legalName: 'Ramesh Kulkarni', roleType_code: 'VENDOR', status_code: 'ACTIVE', email: 'ramesh@kulkarniassoc.in', phone: '+91 40 2311 4900', gstin: '36AABPK3333X1Z3', pan: 'AABPK3333X', gstRegistrationType: 'REGULAR', stateCode: '36', billingAddress: 'HITEC City, Hyderabad, Telangana 500081', isTdsApplicable: true, defaultTdsSection: '194C', tdsEntityType: 'INDIVIDUAL' },
        { ID: cds.utils.uuid(), bpNumber: 'VEND104', name: 'NorthStar Tech Freelancers', legalName: 'NorthStar Tech Freelancers', roleType_code: 'VENDOR', status_code: 'ACTIVE', email: 'accounts@northstartech.in', phone: '+91 120 421 3300', gstin: null, pan: null, gstRegistrationType: 'UNREGISTERED', stateCode: '09', billingAddress: 'Sector 62, Noida, Uttar Pradesh 201309', isTdsApplicable: true, defaultTdsSection: '194J', tdsEntityType: 'INDIVIDUAL' },
        { ID: cds.utils.uuid(), bpNumber: 'VEND105', name: 'Kaveri Digital Consulting Pvt Ltd', legalName: 'Kaveri Digital Consulting Private Limited', roleType_code: 'VENDOR', status_code: 'ACTIVE', email: 'finance@kaveridigital.in', phone: '+91 836 225 7800', gstin: '29AABCK5555Z1Z5', pan: 'AABCK5555Z', gstRegistrationType: 'REGULAR', stateCode: '29', billingAddress: 'Vidyanagar, Hubli, Karnataka 580021', isTdsApplicable: true, defaultTdsSection: '194J', tdsEntityType: 'COMPANY', tdsLowerCertNo: 'LDC/2026-27/KA/0419', tdsLowerCertRate: 2, tdsLowerCertValidTo: '2027-03-31' }
    ];
    await INSERT.into(e.BusinessPartners).entries([...customers, ...vendors]);
    console.log('[fresh-seed] Inserted 10 Business Partners.');

    // 5. 15 Realistic Consultants
    const consPeople = [
        ['Arjun', 'Mehta', 'Principal SAP Architect', 2800, 4800, 'ACTIVE', 'INTERNAL'],
        ['Priya', 'Nair', 'Lead ABAP & CAP Developer', 2200, 3800, 'ACTIVE', 'INTERNAL'],
        ['Rohan', 'Kulkarni', 'Senior UI5 Fiori Consultant', 1900, 3400, 'ACTIVE', 'EXTERNAL_VENDOR'],
        ['Sneha', 'Deshmukh', 'GST & Finance Functional Lead', 2400, 4200, 'ACTIVE', 'INTERNAL'],
        ['Karthik', 'Subramanian', 'Cloud Integration Specialist', 2100, 3600, 'ACTIVE', 'INTERNAL'],
        ['Ananya', 'Iyer', 'SAP BTP Solutions Architect', 2600, 4500, 'ACTIVE', 'EXTERNAL_VENDOR'],
        ['Siddharth', 'Joshi', 'QA Automation Lead', 1600, 2900, 'ACTIVE', 'INTERNAL'],
        ['Meera', 'Krishnan', 'Data Migration Consultant', 1800, 3200, 'ACTIVE', 'INTERNAL'],
        ['Vikramjit', 'Singh', 'DevOps & Security Engineer', 2000, 3500, 'ACTIVE', 'EXTERNAL_VENDOR'],
        ['Neha', 'Kapoor', 'Business Analyst', 1500, 2700, 'ACTIVE', 'INTERNAL'],
        ['Aditya', 'Verma', 'Backend Node.js Engineer', 1700, 3000, 'ACTIVE', 'INTERNAL'],
        ['Divya', 'Menon', 'SAP MM/SD Consultant', 2000, 3500, 'ACTIVE', 'EXTERNAL_VENDOR'],
        ['Pranav', 'Patil', 'Junior Fiori Developer', 1100, 2100, 'BENCH', 'INTERNAL'],
        ['Pooja', 'Hegde', 'SAP Basis Administrator', 1850, 3250, 'INACTIVE', 'INTERNAL'],
        ['Nikhil', 'Rao', 'Analytics & Reporting Lead', 2050, 3550, 'INACTIVE', 'EXTERNAL_VENDOR']
    ];
    const consultants = consPeople.map((p, i) => ({
        ID: cds.utils.uuid(),
        employeeId: `EMP${String(i + 1).padStart(4, '0')}`,
        firstName: p[0],
        lastName: p[1],
        fullName: `${p[0]} ${p[1]}`,
        email: `${p[0].toLowerCase()}.${p[1].toLowerCase()}@enterprise-consulting.in`,
        billingType: 'HOURLY',
        designation: p[2],
        buyRate: p[3],
        sellRate: p[4],
        status_code: p[5],
        source_code: p[6],
        vendor_ID: p[6] === 'EXTERNAL_VENDOR' ? vendors[i % vendors.length].ID : null,
        currency_code: 'INR',
        country_code: 'IN',
        pan: `AABPE${String(1001 + i)}F`
    }));
    await INSERT.into(e.Consultants).entries(consultants);

    // 6. Realistic Users (recreates admin_enterprise + realistic named Consultant & Partner users)
    const adminHash = hashPassword(adminPass);
    const userHash = hashPassword(userPass);
    await INSERT.into(e.Users).entries([
        { ID: cds.utils.uuid(), username: 'admin_enterprise', password: adminHash, email: 'admin@contractmgmt.enterprise', firstName: 'Sandeep', lastName: 'Admin', userType_code: 'ADMIN', isApproved: true, isDisabled: false },
        { ID: cds.utils.uuid(), username: 'arjun.mehta', password: userHash, email: consultants[0].email, firstName: 'Arjun', lastName: 'Mehta', userType_code: 'CONSULTANT', consultant_ID: consultants[0].ID, isApproved: true, isDisabled: false },
        { ID: cds.utils.uuid(), username: 'priya.nair', password: userHash, email: consultants[1].email, firstName: 'Priya', lastName: 'Nair', userType_code: 'CONSULTANT', consultant_ID: consultants[1].ID, isApproved: true, isDisabled: false },
        { ID: cds.utils.uuid(), username: 'infosys.partner', password: userHash, email: customers[0].email, firstName: 'Rakesh', lastName: 'Sharma', companyName: customers[0].name, userType_code: 'PARTNER', businessPartner_ID: customers[0].ID, isApproved: true, isDisabled: false },
        { ID: cds.utils.uuid(), username: 'deccan.vendor', password: userHash, email: vendors[0].email, firstName: 'Suresh', lastName: 'Babu', companyName: vendors[0].name, userType_code: 'PARTNER', businessPartner_ID: vendors[0].ID, isApproved: true, isDisabled: false }
    ]);
    console.log('[fresh-seed] Inserted 15 Consultants & 5 realistic Users (including admin_enterprise).');

    // 7. 10 Realistic Projects + ProjectAssignments
    const projDefs = [
        ['PRJ20260001', 'ERP S/4HANA Core Migration', customers[0], 'ACTIVE'],
        ['PRJ20260002', 'Smart Factory IoT Telemetry', customers[1], 'ACTIVE'],
        ['PRJ20260003', 'Supply Chain Control Tower', customers[2], 'ACTIVE'],
        ['PRJ20260004', 'GST E-Invoicing Automation', customers[3], 'ACTIVE'],
        ['PRJ20260005', 'Cloud FinOps Modernization', customers[4], 'ACTIVE'],
        ['PRJ20260006', 'Vendor Portal Rollout', customers[0], 'COMPLETED'],
        ['PRJ20260007', 'MES Integration Phase 2', customers[1], 'COMPLETED'],
        ['PRJ20260008', 'Quality Analytics Lakehouse', customers[2], 'ON_HOLD'],
        ['PRJ20260009', 'Retail POS Modernization', customers[3], 'PLANNING'],
        ['PRJ20260010', 'B2B EDI Gateway Upgrade', customers[4], 'ACTIVE']
    ];
    const projects = projDefs.map(p => ({
        ID: cds.utils.uuid(), projectCode: p[0], name: p[1], customer_ID: p[2].ID,
        startDate: '2026-01-01', endDate: '2026-12-31', status_code: p[3]
    }));
    await INSERT.into(e.Projects).entries(projects);

    const assignments = [];
    for (let i = 0; i < 12; i++) {
        assignments.push({
            ID: cds.utils.uuid(), consultant_ID: consultants[i].ID, project_ID: projects[i % 8].ID,
            startDate: '2026-01-01', endDate: '2026-12-31',
            customSellRate: consultants[i].sellRate, customBuyRate: consultants[i].buyRate, currency_code: 'INR'
        });
    }
    await INSERT.into(e.ProjectAssignments).entries(assignments);

    // 8. 10 Contracts + Items
    const ccDefs = [
        ['CC20260001', 'Infosys Edge Master SAP Architecture MSA', customers[0], projects[0], 'ACTIVE', 2500000, '2026-01-01', '2027-03-31', 'TIME_MATERIAL'],
        ['CC20260002', 'Mahindra IoT Telemetry Implementation', customers[1], projects[1], 'ACTIVE', 1800000, '2026-01-01', '2026-05-15', 'FIXED_PRICE'],
        ['CC20260003', 'TVS Supply Chain Analytics SOW', customers[2], projects[2], 'DRAFT', 1200000, '2026-04-01', '2026-12-31', 'TIME_MATERIAL'],
        ['CC20260004', 'Capital Retail GST Automation Rollout', customers[3], projects[3], 'SUBMITTED', 900000, '2026-04-01', '2026-12-31', 'MILESTONE'],
        ['CC20260005', 'Zydus BioLabs Legacy Migration', customers[4], projects[4], 'TERMINATED', 750000, '2025-01-01', '2025-12-31', 'FIXED_PRICE']
    ];
    const cContracts = ccDefs.map(d => ({
        ID: cds.utils.uuid(), contractNumber: d[0], description: d[1], customer_ID: d[2].ID, project_ID: d[3].ID,
        startDate: d[6], endDate: d[7], totalValue: d[5], currency_code: 'INR', status_code: d[4]
    }));
    const ccItems = cContracts.map((c, idx) => ({
        ID: cds.utils.uuid(), contract_ID: c.ID, itemNumber: '10',
        description: `${ccDefs[idx][1]} — Services`, billingModel: ccDefs[idx][8], targetValue: c.totalValue, currency_code: 'INR'
    }));
    await INSERT.into(e.CustomerContracts).entries(cContracts);
    await INSERT.into(e.CustomerContractItems).entries(ccItems);
    await INSERT.into(e.ContractVersions).entries({
        ID: cds.utils.uuid(), contractType: 'CUSTOMER', contractId: cContracts[0].ID, versionNumber: 1,
        snapshotJson: JSON.stringify(cContracts[0]), reason: 'Annual scope expansion approved', changedBy: 'admin_enterprise', changedAt: nowIso
    });

    const vcDefs = [
        ['VC20260001', 'Deccan Cloud Staffing Subcontract', vendors[0], projects[0], 'ACTIVE', 1500000, '2026-01-01', '2027-03-31'],
        ['VC20260002', 'Sahyadri Engineering Subcontract', vendors[1], projects[1], 'ACTIVE', 1000000, '2026-01-01', '2027-03-31'],
        ['VC20260003', 'Kulkarni Associates Advisory MSA', vendors[2], projects[2], 'EXPIRED', 500000, '2025-01-01', '2025-12-31'],
        ['VC20260004', 'NorthStar Specialist Staffing', vendors[3], projects[3], 'ACTIVE', 600000, '2026-01-01', '2027-03-31'],
        ['VC20260005', 'Kaveri Digital Consulting SOW', vendors[4], projects[4], 'DRAFT', 450000, '2026-04-01', '2027-03-31']
    ];
    const vContracts = vcDefs.map(d => ({
        ID: cds.utils.uuid(), contractNumber: d[0], description: d[1], vendor_ID: d[2].ID, project_ID: d[3].ID,
        startDate: d[6], endDate: d[7], valueLimit: d[5], currency_code: 'INR', status_code: d[4]
    }));
    const vcItems = vContracts.map((v, idx) => ({
        ID: cds.utils.uuid(), contract_ID: v.ID, itemNumber: '10',
        description: `${vcDefs[idx][1]} — Delivery`, targetValue: v.valueLimit, currency_code: 'INR'
    }));
    await INSERT.into(e.VendorContracts).entries(vContracts);
    await INSERT.into(e.VendorContractItems).entries(vcItems);

    // 9. 10 POs + Items
    const poStatuses = ['APPROVED', 'APPROVED', 'DRAFT', 'CLOSED', 'APPROVED'];
    const cPOs = [];
    const cPOItems = [];
    for (let i = 0; i < 5; i++) {
        const cc = cContracts[i < 2 ? i : 0];
        const cci = ccItems[i < 2 ? i : 0];
        const poId = cds.utils.uuid();
        cPOs.push({ ID: poId, poNumber: `CPO-2026-0${i + 1}`, date: '2026-01-15', status_code: poStatuses[i], customerContract_ID: cc.ID });
        cPOItems.push({ ID: cds.utils.uuid(), po_ID: poId, itemNumber: '10', allocatedAmount: 450000, currency_code: 'INR', contractItem_ID: cci.ID });
    }
    await INSERT.into(e.CustomerPOs).entries(cPOs);
    await INSERT.into(e.CustomerPOItems).entries(cPOItems);

    const vPOs = [];
    const vPOItems = [];
    for (let i = 0; i < 5; i++) {
        const vc = vContracts[i === 2 ? 0 : i];
        const vci = vcItems[i === 2 ? 0 : i];
        const poId = cds.utils.uuid();
        vPOs.push({ ID: poId, poNumber: `VPO2026000${i + 1}`, date: '2026-01-20', status_code: poStatuses[i], vendorContract_ID: vc.ID });
        vPOItems.push({ ID: cds.utils.uuid(), po_ID: poId, itemNumber: '10', orderedAmount: 600000, currency_code: 'INR', poType_code: 'TIME_MATERIAL', project_ID: projects[i].ID, vendorContractItem_ID: vci.ID });
    }
    await INSERT.into(e.VendorPOs).entries(vPOs);
    await INSERT.into(e.VendorPOItems).entries(vPOItems);
    console.log('[fresh-seed] Inserted 10 Projects, 10 Contracts, and 10 POs.');

    // 10. 50 Timesheets across 10 TimesheetHeaders
    const tsStatuses = ['APPROVED', 'APPROVED', 'APPROVED', 'APPROVED', 'SUBMITTED', 'SUBMITTED', 'DRAFT', 'DRAFT', 'REJECTED', 'APPROVED'];
    const tsHeaders = [];
    const tsRows = [];
    for (let h = 0; h < 10; h++) {
        const hdrId = cds.utils.uuid();
        const cons = consultants[h % 5];
        tsHeaders.push({ ID: hdrId, timesheetNumber: `TS2026${String(h + 1).padStart(4, '0')}`, consultant_ID: cons.ID, billingType: 'HOURLY', status_code: tsStatuses[h] });
        for (let d = 1; d <= 5; d++) {
            tsRows.push({
                ID: cds.utils.uuid(), header_ID: hdrId, consultant_ID: cons.ID, project_ID: projects[h % 5].ID,
                date: `2026-04-${String(Math.min(28, h * 2 + d)).padStart(2, '0')}`,
                hoursWorked: 8, taskDetails: `${projects[h % 5].name} — Sprint delivery & review`, status_code: tsStatuses[h]
            });
        }
    }
    await INSERT.into(e.TimesheetHeaders).entries(tsHeaders);
    await INSERT.into(e.Timesheets).entries(tsRows);

    // 11. 20 Customer Invoices (covering all GST & lifecycle scenarios) + Payments
    const custInvSpecs = [
        { num: 'IVC20260001', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '50000.00', rule: r18Intra, status: 'PAID', paid: '59000.00', docType: 'INVOICE', date: '2026-04-10', due: '2026-05-10' },
        { num: 'IVC20260002', cust: customers[1], cc: cContracts[1], cci: ccItems[1], po: cPOs[1], poi: cPOItems[1], base: '60000.00', rule: r18Inter, status: 'PARTIALLY_PAID', paid: '35000.00', docType: 'INVOICE', date: '2026-04-12', due: '2026-05-12' },
        { num: 'IVC20260003', cust: customers[2], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '40000.00', rule: r12Inter, status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-15', due: '2026-05-15' },
        { num: 'IVC20260004', cust: customers[3], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '25000.00', rule: r18Inter, status: 'OVERDUE', paid: '0.00', docType: 'INVOICE', date: '2026-01-10', due: '2026-02-10' },
        { num: 'IVC20260005', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '20000.00', rule: r5Intra, status: 'DRAFT', paid: '0.00', docType: 'INVOICE', date: '2026-04-20', due: '2026-05-20' },
        { num: 'IVC20260006', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '15000.00', taxability: 'EXEMPT', status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-22', due: '2026-05-22' },
        { num: 'IVC20260007', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '12000.00', taxability: 'NIL_RATED', status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-23', due: '2026-05-23' },
        { num: 'IVC20260008', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '10000.00', taxability: 'NON_GST', status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-24', due: '2026-05-24' },
        { num: 'IVC20260009', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '30000.00', rule: r18Intra, rcm: true, status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-25', due: '2026-05-25' },
        { num: 'IVC20260010', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '11800.00', rule: r18Intra, inclusive: true, status: 'PAID', paid: '11800.00', docType: 'INVOICE', date: '2026-04-26', due: '2026-05-26' },
        { num: 'IVC20260011', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '10000.48', rule: r5Intra, roundOff: true, status: 'SENT', paid: '0.00', docType: 'INVOICE', date: '2026-04-27', due: '2026-05-27' },
        { num: 'IVC20260012', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '40000.00', rule: r18IntraHist, status: 'PAID', paid: '44800.00', docType: 'INVOICE', date: '2025-03-15', due: '2025-04-15' },
        { num: 'IVC20260013', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '8000.00', rule: r18Intra, status: 'CANCELLED', paid: '0.00', docType: 'INVOICE', date: '2026-04-01', due: '2026-05-01' },
        { num: 'IVC20260014', cust: customers[0], cc: cContracts[0], cci: ccItems[0], po: cPOs[0], poi: cPOItems[0], base: '5000.00', rule: r18Intra, status: 'SENT', paid: '0.00', docType: 'CREDIT_NOTE', origRef: 0, date: '2026-04-28', due: '2026-05-28' },
        { num: 'IVC20260015', cust: customers[1], cc: cContracts[1], cci: ccItems[1], po: cPOs[1], poi: cPOItems[1], base: '5000.00', rule: r18Inter, status: 'SENT', paid: '0.00', docType: 'DEBIT_NOTE', origRef: 1, date: '2026-04-29', due: '2026-05-29' }
    ];
    for (let k = 16; k <= 20; k++) {
        const c = customers[k % customers.length];
        custInvSpecs.push({
            num: `IVC202600${k}`, cust: c, cc: cContracts[1], cci: ccItems[1], po: cPOs[1], poi: cPOItems[1],
            base: '15000.00', rule: c.stateCode === '29' ? r18Intra : r18Inter,
            status: k % 2 === 0 ? 'PAID' : 'PARTIALLY_PAID', paid: k % 2 === 0 ? '17700.00' : '8850.00',
            docType: 'INVOICE', date: '2026-05-01', due: '2026-06-01'
        });
    }

    const custInvoices = [];
    const custItems = [];
    const payments = [];
    for (const sp of custInvSpecs) {
        const gst = calculateGst({
            amount: sp.base, taxability: sp.taxability || 'TAXABLE', rule: sp.rule || null,
            isTaxInclusive: Boolean(sp.inclusive), isReverseCharge: Boolean(sp.rcm),
            documentType: sp.docType, applyWholeUnitRoundOff: Boolean(sp.roundOff)
        });
        const totalMinor = toMinor(gst.totalAmount);
        const paidMinor = toMinor(sp.paid);
        const invId = cds.utils.uuid();
        custInvoices.push({
            ID: invId, invoiceNumber: sp.num, documentType: sp.docType,
            originalInvoice_ID: sp.origRef !== undefined ? custInvoices[sp.origRef].ID : null,
            customer_ID: sp.cust.ID, project_ID: projects[0].ID, customerContract_ID: sp.cc.ID, customerPO_ID: sp.po.ID,
            billingPeriodStart: sp.date, billingPeriodEnd: sp.date,
            subtotalAmount: gst.taxableAmount, taxableAmount: gst.taxableAmount, taxAmount: gst.invoiceTaxAddedAmount,
            cgstAmount: gst.cgstAmount, sgstAmount: gst.sgstAmount, igstAmount: gst.igstAmount, utgstAmount: gst.utgstAmount, cessAmount: gst.cessAmount,
            roundOffAmount: gst.roundOffAmount, totalAmount: gst.totalAmount, paidAmount: sp.paid, outstandingAmount: fromMinor(totalMinor - paidMinor),
            paidAt: sp.status === 'PAID' ? nowIso : null, currency_code: 'INR', dueDate: sp.due,
            supplierStateCode: '29', placeOfSupplyStateCode: sp.cust.stateCode, supplyType: gst.supplyType || 'INTRA_STATE',
            isReverseCharge: Boolean(sp.rcm), isTaxInclusive: Boolean(sp.inclusive), fiscalYear: getIndianFiscalYear(sp.date),
            partyLegalName: sp.cust.legalName, partyGstin: sp.cust.gstin, partyPan: sp.cust.pan, partyAddress: sp.cust.billingAddress,
            taxSnapshotJson: buildTaxSnapshot({ rule: sp.rule, gstResult: gst, hsnSacCode: '998313', supplierStateCode: '29', placeOfSupplyStateCode: sp.cust.stateCode }),
            status_code: sp.status
        });
        custItems.push({
            ID: cds.utils.uuid(), invoice_ID: invId, itemNumber: '10', description: `${sp.cust.name} — Consulting Services`,
            hsnSacCode: '998313', taxability: gst.taxability, quantity: 1, rate: gst.taxableAmount, taxableAmount: gst.taxableAmount, amount: gst.taxableAmount,
            cgstRate: gst.cgstRate, cgstAmount: gst.cgstAmount, sgstRate: gst.sgstRate, sgstAmount: gst.sgstAmount,
            igstRate: gst.igstRate, igstAmount: gst.igstAmount, lineTotal: gst.totalAmount,
            project_ID: projects[0].ID, customerContractItem_ID: sp.cci.ID, customerPOItem_ID: sp.poi.ID
        });
        if (paidMinor > 0n) {
            payments.push({
                ID: cds.utils.uuid(), invoiceType: 'CUSTOMER', invoiceId: invId, paymentDate: sp.date,
                amount: sp.paid, tdsAmount: '0.00', netAmount: sp.paid, currency_code: 'INR',
                method: 'NEFT', referenceNo: `UTR-${sp.num}`, status: 'POSTED', reason: `Receipt for ${sp.num}`
            });
        }
    }
    await INSERT.into(e.CustomerInvoices).entries(custInvoices);
    await INSERT.into(e.CustomerInvoiceItems).entries(custItems);

    // 12. 15 Realistic Vendor Invoices + Payments (including TDS scenarios)
    const vendInvSpecs = [
        { num: 'VIN20260001', vend: vendors[0], vc: vContracts[0], po: vPOs[0], poi: vPOItems[0], base: '50000.00', rule: r18Intra, tdsSec: tds194J, status: 'PAID' },
        { num: 'VIN20260002', vend: vendors[1], vc: vContracts[1], po: vPOs[1], poi: vPOItems[1], base: '40000.00', rule: r18Inter, tdsSec: tds194CCo, status: 'PARTIALLY_PAID' },
        { num: 'VIN20260003', vend: vendors[2], vc: vContracts[0], po: vPOs[0], poi: vPOItems[0], base: '40000.00', rule: r18Inter, tdsSec: tds194CInd, status: 'APPROVED' },
        { num: 'VIN20260004', vend: vendors[3], vc: vContracts[3], po: vPOs[3], poi: vPOItems[3], base: '50000.00', rule: r18Inter, tdsSec: tds194J, status: 'APPROVED' },
        { num: 'VIN20260005', vend: vendors[4], vc: vContracts[0], po: vPOs[0], poi: vPOItems[0], base: '50000.00', rule: r18Intra, tdsSec: tds194J, status: 'PAID' }
    ];
    for (let k = 6; k <= 15; k++) {
        const v = vendors[k % vendors.length];
        const idx = k % 2 === 0 ? 1 : 0;
        vendInvSpecs.push({
            num: `VIN202600${String(k).padStart(2, '0')}`,
            vend: v, vc: vContracts[idx], po: vPOs[idx], poi: vPOItems[idx],
            base: k % 4 === 0 ? '20000.00' : '35000.00',
            rule: v.stateCode === '29' ? r18Intra : r18Inter,
            tdsSec: v.defaultTdsSection === '194C' ? tds194CCo : tds194J,
            status: k % 3 === 0 ? 'PAID' : (k % 3 === 1 ? 'RECEIVED' : 'APPROVED')
        });
    }

    const vendInvoices = [];
    const vendItems = [];
    for (const sp of vendInvSpecs) {
        const gst = calculateGst({ amount: sp.base, rule: sp.rule });
        const tds = calculateTds({ vendor: sp.vend, tdsSection: sp.tdsSec, baseAmount: sp.base, grossPayableAmount: gst.totalAmount, invoiceDate: '2026-05-01' });
        const totalMinor = toMinor(gst.totalAmount);
        const tdsMinor = toMinor(tds.tdsAmount);
        let paidMinor = 0n;
        if (sp.status === 'PAID') paidMinor = totalMinor;
        else if (sp.status === 'PARTIALLY_PAID') paidMinor = toMinor('20000.00') + tdsMinor;

        const viId = cds.utils.uuid();
        vendInvoices.push({
            ID: viId, vendorInvoiceRef: `BILL-${sp.vend.bpNumber}-${sp.num.slice(-4)}`, invoiceNumber: sp.num, documentType: 'INVOICE',
            vendor_ID: sp.vend.ID, vendorContract_ID: sp.vc.ID, vendorPO_ID: sp.po.ID,
            subtotalAmount: gst.taxableAmount, taxableAmount: gst.taxableAmount, taxAmount: gst.totalTaxAmount,
            cgstAmount: gst.cgstAmount, sgstAmount: gst.sgstAmount, igstAmount: gst.igstAmount, totalAmount: gst.totalAmount,
            tdsSection: tds.sectionCode, tdsRate: tds.rate, tdsAmount: tds.tdsAmount, netPayableAmount: tds.netPayableAmount,
            paidAmount: fromMinor(paidMinor), outstandingAmount: fromMinor(totalMinor - paidMinor), paidAt: sp.status === 'PAID' ? nowIso : null,
            currency_code: 'INR', receivedDate: '2026-05-01', dueDate: '2026-05-31',
            supplierStateCode: sp.vend.stateCode, placeOfSupplyStateCode: '29', supplyType: sp.vend.stateCode === '29' ? 'INTRA_STATE' : 'INTER_STATE',
            fiscalYear: '2026-27', partyLegalName: sp.vend.legalName, partyGstin: sp.vend.gstin, partyPan: sp.vend.pan, partyAddress: sp.vend.billingAddress,
            taxSnapshotJson: buildTaxSnapshot({ rule: sp.rule, gstResult: gst, tdsResult: tds, hsnSacCode: '998313', supplierStateCode: sp.vend.stateCode, placeOfSupplyStateCode: '29' }),
            status_code: sp.status
        });
        vendItems.push({
            ID: cds.utils.uuid(), invoice_ID: viId, itemNumber: '10', description: `${sp.vend.name} — Engineering Delivery`,
            hsnSacCode: '998313', taxability: 'TAXABLE', quantity: 1, rate: gst.taxableAmount, taxableAmount: gst.taxableAmount, amount: gst.taxableAmount,
            cgstRate: gst.cgstRate, cgstAmount: gst.cgstAmount, sgstRate: gst.sgstRate, sgstAmount: gst.sgstAmount,
            igstRate: gst.igstRate, igstAmount: gst.igstAmount, lineTotal: gst.totalAmount, vendorPOItem_ID: sp.poi.ID
        });
        if (paidMinor > 0n) {
            payments.push({
                ID: cds.utils.uuid(), invoiceType: 'VENDOR', invoiceId: viId, paymentDate: '2026-05-10',
                amount: fromMinor(paidMinor), tdsAmount: fromMinor(tdsMinor), netAmount: fromMinor(paidMinor - tdsMinor),
                currency_code: 'INR', method: 'NEFT', referenceNo: `UTR-${sp.num}`, status: 'POSTED', reason: `Vendor settlement for ${sp.num}`
            });
        }
    }
    await INSERT.into(e.VendorInvoices).entries(vendInvoices);
    await INSERT.into(e.VendorInvoiceItems).entries(vendItems);

    // Add a realistic bounced cheque + reversal pair on IVC20260002
    const bounceOrigId = cds.utils.uuid();
    payments.push(
        {
            ID: bounceOrigId, invoiceType: 'CUSTOMER', invoiceId: custInvoices[1].ID, paymentDate: '2026-04-14',
            amount: '5000.00', tdsAmount: '0.00', netAmount: '5000.00', currency_code: 'INR',
            method: 'CHEQUE', referenceNo: 'CHQ-409218', status: 'REVERSED', reason: 'Cheque clearing returned'
        },
        {
            ID: cds.utils.uuid(), invoiceType: 'CUSTOMER', invoiceId: custInvoices[1].ID, paymentDate: '2026-04-15',
            amount: '-5000.00', tdsAmount: '0.00', netAmount: '-5000.00', currency_code: 'INR',
            method: 'CHEQUE', referenceNo: 'CHQ-409218', status: 'POSTED', reversalOf_ID: bounceOrigId, reason: 'Reversal of returned cheque CHQ-409218'
        }
    );
    await INSERT.into(e.Payments).entries(payments);

    console.log(`[fresh-seed] Inserted 50 Timesheets, 20 CustomerInvoices, 15 VendorInvoices, ${payments.length} Payments.`);
    console.log('[fresh-seed] COMPLETE!');
}

main().then(() => process.exit(0)).catch(err => {
    console.error('[fresh-seed] FAILED:', err);
    process.exit(1);
});
