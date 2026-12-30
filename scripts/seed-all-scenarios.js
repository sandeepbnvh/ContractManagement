'use strict';

const BASE = process.env.SEED_BASE_URL || 'http://localhost:4004';
const ADMIN_USER = process.env.SEED_ADMIN_USER || 'admin_enterprise';
const ADMIN_PASS = process.env.SEED_ADMIN_PASS;
const USER_PASS = process.env.SEED_USER_PASS;

async function api(method, path, body, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
        throw new Error(`${method} ${path} failed (${res.status}): ${JSON.stringify(data)}`);
    }
    return data;
}

function srvNameFor(endpoint) {
    if (endpoint.includes('/master-data/')) return 'MasterDataService';
    if (endpoint.includes('/contracts/')) return 'ContractingService';
    if (endpoint.includes('/billing/')) return 'BillingService';
    if (endpoint.includes('/auth/')) return 'AuthService';
    return null;
}

async function createActive(endpoint, body, token) {
    const svc = srvNameFor(endpoint);
    const created = await api('POST', endpoint, body, token);
    if (created && created.IsActiveEntity === false && svc) {
        return api('POST', `${endpoint}(ID=${created.ID},IsActiveEntity=false)/${svc}.draftActivate`, {}, token);
    }
    return created;
}

async function ensureRecord(endpoint, filterField, filterVal, body, token) {
    const q = encodeURIComponent(`${filterField} eq '${filterVal}'`);
    const existing = await api('GET', `${endpoint}?$filter=${q}&$top=1`, undefined, token);
    if (existing?.value?.length) {
        return { record: existing.value[0], created: false };
    }
    const record = await createActive(endpoint, body, token);
    return { record, created: true };
}

async function ensureChildViaDraft(rootEndpoint, rootId, childNav, matchField, matchVal, body, token) {
    const svc = srvNameFor(rootEndpoint);
    const existing = await api('GET', `${rootEndpoint}(ID=${rootId},IsActiveEntity=true)/${childNav}`, undefined, token);
    const found = (existing?.value || []).find(r => String(r[matchField] || '') === String(matchVal));
    if (found) return { record: found, created: false };

    await api('POST', `${rootEndpoint}(ID=${rootId},IsActiveEntity=true)/${svc}.draftEdit`, { PreserveChanges: true }, token);
    try {
        const record = await api('POST', `${rootEndpoint}(ID=${rootId},IsActiveEntity=false)/${childNav}`, body, token);
        await api('POST', `${rootEndpoint}(ID=${rootId},IsActiveEntity=false)/${svc}.draftActivate`, {}, token);
        return { record, created: true };
    } catch (err) {
        await api('DELETE', `${rootEndpoint}(ID=${rootId},IsActiveEntity=false)`, undefined, token).catch(() => {});
        throw err;
    }
}

async function main() {
    if (process.env.NODE_ENV === 'production' || process.env.CDS_ENV === 'production') {
        throw new Error('SAFETY ABORT: Do not run scenario seeder in production.');
    }
    if (!ADMIN_PASS || !USER_PASS) {
        throw new Error('SAFETY ABORT: SEED_ADMIN_PASS and SEED_USER_PASS environment variables are required.');
    }
    console.log(`Seeding 10-scenario enterprise dataset to ${BASE}...`);

    try {
        await api('POST', '/odata/v4/auth/register', {
            username: ADMIN_USER,
            password: ADMIN_PASS,
            email: 'admin@contractmgmt.enterprise',
            userType: 'ADMIN'
        });
    } catch {
        // Already registered
    }

    const { token } = await api('POST', '/odata/v4/auth/login', {
        username: ADMIN_USER,
        password: ADMIN_PASS
    });

    const stats = { created: 0, skipped: 0 };
    const track = (r) => { r.created ? stats.created++ : stats.skipped++; return r.record; };

    // 1. 10 Business Partners (5 CUSTOMER, 4 VENDOR, 1 BOTH)
    const bpDefs = [
        { bpNumber: 'BP-C001', name: 'Acme Global Technologies',    legalName: 'Acme Global Technologies Inc.',   roleType_code: 'CUSTOMER', status_code: 'ACTIVE',   email: 'ap@acme-global.example',       phone: '+1-415-555-0101', website: 'https://acme-global.example' },
        { bpNumber: 'BP-C002', name: 'Northstar FinTech Corp',      legalName: 'Northstar FinTech Corporation',   roleType_code: 'CUSTOMER', status_code: 'ACTIVE',   email: 'finance@northstar.example',    phone: '+1-212-555-0102', website: 'https://northstar.example' },
        { bpNumber: 'BP-C003', name: 'Helios Healthcare Systems',   legalName: 'Helios Healthcare Systems LLC',   roleType_code: 'CUSTOMER', status_code: 'ACTIVE',   email: 'billing@helios.example',       phone: '+1-617-555-0103', website: 'https://helios.example' },
        { bpNumber: 'BP-C004', name: 'Pacific Retail Holdings',     legalName: 'Pacific Retail Holdings Ltd.',    roleType_code: 'CUSTOMER', status_code: 'INACTIVE', email: 'procurement@pacific.example',  phone: '+1-206-555-0104', website: 'https://pacific.example' },
        { bpNumber: 'BP-C005', name: 'EuroRail Mobility GmbH',      legalName: 'EuroRail Mobility GmbH',          roleType_code: 'CUSTOMER', status_code: 'ACTIVE',   email: 'accounts@eurorail.example',    phone: '+49-30-555-0105', website: 'https://eurorail.example' },
        { bpNumber: 'BP-V001', name: 'Apex Cloud Staffing LLC',     legalName: 'Apex Cloud Staffing LLC',         roleType_code: 'VENDOR',   status_code: 'ACTIVE',   email: 'invoices@apexcloud.example',   phone: '+1-512-555-0201', website: 'https://apexcloud.example' },
        { bpNumber: 'BP-V002', name: 'Vector Engineering Partners', legalName: 'Vector Engineering Partners LLP', roleType_code: 'VENDOR',   status_code: 'ACTIVE',   email: 'ar@vectoreng.example',         phone: '+44-20-555-0202', website: 'https://vectoreng.example' },
        { bpNumber: 'BP-V003', name: 'Kestrel Cyber Advisory',      legalName: 'Kestrel Cyber Advisory Inc.',     roleType_code: 'VENDOR',   status_code: 'ACTIVE',   email: 'billing@kestrel.example',      phone: '+1-312-555-0203', website: 'https://kestrel.example' },
        { bpNumber: 'BP-V004', name: 'Orion Legacy Consulting',     legalName: 'Orion Legacy Consulting Pvt Ltd', roleType_code: 'VENDOR',   status_code: 'BLOCKED',  email: 'ops@orionlegacy.example',      phone: '+91-80-555-0204', website: 'https://orionlegacy.example' },
        { bpNumber: 'BP-B001', name: 'Meridian Digital Group',      legalName: 'Meridian Digital Group PLC',      roleType_code: 'BOTH',     status_code: 'ACTIVE',   email: 'partners@meridian.example',    phone: '+44-20-555-0301', website: 'https://meridian.example' }
    ];
    const bps = [];
    for (const d of bpDefs) {
        bps.push(track(await ensureRecord('/odata/v4/master-data/BusinessPartners', 'bpNumber', d.bpNumber, d, token)));
    }
    const [acme, northstar, helios, pacific, eurorail, apex, vector, kestrel, , meridian] = bps;
    console.log(`1/10 Business Partners ready (${bps.length})`);

    // 2. 10 Projects (ACTIVE, PLANNING, ON_HOLD, COMPLETED, CANCELLED)
    const prjDefs = [
        { projectCode: 'PRJ-001', name: 'S/4HANA Finance Transformation',    description: 'Core FI/CO ledger rollout',       customer_ID: acme.ID,      startDate: '2026-01-15', endDate: '2026-12-31', status_code: 'ACTIVE' },
        { projectCode: 'PRJ-002', name: 'Enterprise Data Lakehouse',         description: 'Cloud analytics platform',        customer_ID: northstar.ID, startDate: '2026-02-01', endDate: '2026-11-30', status_code: 'ACTIVE' },
        { projectCode: 'PRJ-003', name: 'Patient Portal Modernization',      description: 'HIPAA-compliant web portal',      customer_ID: helios.ID,    startDate: '2026-03-01', endDate: '2026-12-15', status_code: 'ACTIVE' },
        { projectCode: 'PRJ-004', name: 'Global Ticketing Migration',        description: 'SAP BTP rail booking APIs',       customer_ID: eurorail.ID,  startDate: '2026-04-01', endDate: '2027-03-31', status_code: 'ACTIVE' },
        { projectCode: 'PRJ-005', name: 'Omnichannel Supply Visibility',     description: 'Real-time WMS integration',       customer_ID: meridian.ID,  startDate: '2026-05-01', endDate: '2027-02-28', status_code: 'ACTIVE' },
        { projectCode: 'PRJ-006', name: 'AI Contract Analytics Rollout',     description: 'Contract intelligence pilot',     customer_ID: acme.ID,      startDate: '2027-01-10', endDate: '2027-09-30', status_code: 'PLANNING' },
        { projectCode: 'PRJ-007', name: 'Treasury Risk Automation',          description: 'FX hedge engine',                 customer_ID: northstar.ID, startDate: '2027-02-01', endDate: '2027-10-31', status_code: 'PLANNING' },
        { projectCode: 'PRJ-008', name: 'Clinical Claims Audit Phase 2',     description: 'Paused pending policy signoff',   customer_ID: helios.ID,    startDate: '2026-02-15', endDate: '2026-10-31', status_code: 'ON_HOLD' },
        { projectCode: 'PRJ-009', name: 'Zero-Trust Security Assessment',    description: 'Completed ISO 27001 readiness',   customer_ID: meridian.ID,  startDate: '2025-06-01', endDate: '2025-12-20', status_code: 'COMPLETED' },
        { projectCode: 'PRJ-010', name: 'Legacy POS Consolidation',          description: 'Cancelled after M&A decision',    customer_ID: pacific.ID,   startDate: '2025-09-01', endDate: '2026-03-31', status_code: 'CANCELLED' }
    ];
    const prjs = [];
    for (const d of prjDefs) {
        prjs.push(track(await ensureRecord('/odata/v4/master-data/Projects', 'projectCode', d.projectCode, d, token)));
    }
    console.log(`2/10 Projects ready (${prjs.length})`);

    // 3. 10 Consultants (5 INTERNAL, 5 EXTERNAL_VENDOR; multi-currency & status)
    const consDefs = [
        { employeeId: 'EMP-1001', firstName: 'Maya',   lastName: 'Patel',    fullName: 'Maya Patel',    email: 'maya.patel@enterprise.example',    designation: 'Principal SAP Architect',   billingType: 'HOURLY',  source_code: 'INTERNAL',        status_code: 'ACTIVE',   buyRate: 105, sellRate: 175, currency_code: 'USD', country_code: 'US' },
        { employeeId: 'EMP-1002', firstName: 'Noah',   lastName: 'Williams', fullName: 'Noah Williams', email: 'noah.williams@enterprise.example', designation: 'Lead BTP Developer',        billingType: 'WEEKLY',  source_code: 'INTERNAL',        status_code: 'ACTIVE',   buyRate: 95,  sellRate: 160, currency_code: 'USD', country_code: 'US' },
        { employeeId: 'EMP-1003', firstName: 'Elena',  lastName: 'Richter',  fullName: 'Elena Richter', email: 'elena.richter@enterprise.example', designation: 'FI/CO Functional Lead',     billingType: 'MONTHLY', source_code: 'INTERNAL',        status_code: 'ACTIVE',   buyRate: 90,  sellRate: 155, currency_code: 'EUR', country_code: 'DE' },
        { employeeId: 'EMP-1004', firstName: 'Arjun',  lastName: 'Menon',    fullName: 'Arjun Menon',   email: 'arjun.menon@enterprise.example',   designation: 'Integration Specialist',    billingType: 'HOURLY',  source_code: 'INTERNAL',        status_code: 'BENCH',    buyRate: 55,  sellRate: 95,  currency_code: 'INR', country_code: 'IN' },
        { employeeId: 'EMP-1005', firstName: 'Daniel', lastName: 'Kim',      fullName: 'Daniel Kim',    email: 'daniel.kim@enterprise.example',    designation: 'QA Automation Lead',        billingType: 'HOURLY',  source_code: 'INTERNAL',        status_code: 'INACTIVE', buyRate: 70,  sellRate: 120, currency_code: 'USD', country_code: 'US' },
        { employeeId: 'EMP-2001', firstName: 'Liam',   lastName: 'Chen',     fullName: 'Liam Chen',     email: 'liam.chen@apexcloud.example',      designation: 'Cloud Data Engineer',       billingType: 'HOURLY',  source_code: 'EXTERNAL_VENDOR', status_code: 'ACTIVE',   vendor_ID: apex.ID,     buyRate: 110, sellRate: 165, currency_code: 'USD', country_code: 'US' },
        { employeeId: 'EMP-2002', firstName: 'Sofia',  lastName: 'Alvarez',  fullName: 'Sofia Alvarez', email: 'sofia.alvarez@vectoreng.example',  designation: 'Security Architect',        billingType: 'MONTHLY', source_code: 'EXTERNAL_VENDOR', status_code: 'ACTIVE',   vendor_ID: vector.ID,   buyRate: 115, sellRate: 180, currency_code: 'GBP', country_code: 'GB' },
        { employeeId: 'EMP-2003', firstName: 'Lucas',  lastName: 'Meyer',    fullName: 'Lucas Meyer',   email: 'lucas.meyer@vectoreng.example',    designation: 'Fiori UX Lead',             billingType: 'WEEKLY',  source_code: 'EXTERNAL_VENDOR', status_code: 'ACTIVE',   vendor_ID: vector.ID,   buyRate: 100, sellRate: 150, currency_code: 'EUR', country_code: 'DE' },
        { employeeId: 'EMP-2004', firstName: 'Priya',  lastName: 'Nair',     fullName: 'Priya Nair',    email: 'priya.nair@kestrel.example',       designation: 'IAM Compliance Consultant', billingType: 'HOURLY',  source_code: 'EXTERNAL_VENDOR', status_code: 'ON_LEAVE', vendor_ID: kestrel.ID,  buyRate: 108, sellRate: 162, currency_code: 'USD', country_code: 'US' },
        { employeeId: 'EMP-2005', firstName: 'Owen',   lastName: 'Brooks',   fullName: 'Owen Brooks',   email: 'owen.brooks@meridian.example',     designation: 'DevSecOps Engineer',        billingType: 'HOURLY',  source_code: 'EXTERNAL_VENDOR', status_code: 'ACTIVE',   vendor_ID: meridian.ID, buyRate: 98,  sellRate: 148, currency_code: 'GBP', country_code: 'GB' }
    ];
    const cons = [];
    for (const d of consDefs) {
        cons.push(track(await ensureRecord('/odata/v4/master-data/Consultants', 'employeeId', d.employeeId, d, token)));
    }
    console.log(`3/10 Consultants ready (${cons.length})`);

    // 4. 10 Project Assignments (via draftEdit -> POST -> draftActivate on Consultant root)
    const assignDefs = [
        [0, 0, '2026-01-15', '2026-12-31', 180, 105, 'USD'],
        [1, 0, '2026-02-01', '2026-12-31', 165, 95,  'USD'],
        [2, 3, '2026-04-01', '2027-03-31', 155, 90,  'EUR'],
        [5, 1, '2026-02-01', '2026-11-30', 170, 110, 'USD'],
        [6, 8, '2025-06-01', '2025-12-20', 185, 115, 'GBP'],
        [6, 2, '2026-03-01', '2026-12-15', 180, 115, 'GBP'],
        [7, 3, '2026-04-15', '2027-01-31', 152, 100, 'EUR'],
        [8, 7, '2026-02-15', '2026-10-31', 162, 108, 'USD'],
        [9, 4, '2026-05-01', '2027-02-28', 150, 98,  'GBP'],
        [0, 5, '2027-01-10', '2027-09-30', 190, 110, 'USD']
    ];
    for (const [ci, pi, sd, ed, sell, buy, cur] of assignDefs) {
        track(await ensureChildViaDraft(
            '/odata/v4/master-data/Consultants', cons[ci].ID, 'assignments',
            'project_ID', prjs[pi].ID,
            { project_ID: prjs[pi].ID, startDate: sd, endDate: ed, customSellRate: sell, customBuyRate: buy, currency_code: cur },
            token
        ));
    }
    console.log(`4/10 Project Assignments ready (${assignDefs.length})`);

    // 5. 10 Customer Contracts + Items + Customer POs + PO Items
    const ccStatuses = ['ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE', 'DRAFT', 'DRAFT', 'EXPIRED', 'TERMINATED'];
    const billingModels = ['TIME_MATERIAL', 'FIXED_PRICE', 'MILESTONE'];
    const ccItems = [];
    const cpos = [];
    const cpoItems = [];
    const ccs = [];
    for (let i = 0; i < 10; i++) {
        const num = `CC-2026-${String(i + 1).padStart(3, '0')}`;
        const prj = prjs[i];
        const cur = i === 3 ? 'EUR' : (i === 4 || i === 8 ? 'GBP' : 'USD');
        const total = 150000 + i * 25000;
        const cc = track(await ensureRecord('/odata/v4/contracts/CustomerContracts', 'contractNumber', num, {
            contractNumber: num,
            description: `${prj.name} Master Agreement`,
            customer_ID: prj.customer_ID,
            project_ID: prj.ID,
            startDate: prj.startDate,
            endDate: prj.endDate,
            totalValue: total,
            currency_code: cur,
            status_code: ccStatuses[i]
        }, token));
        ccs.push(cc);

        const item = track(await ensureChildViaDraft(
            '/odata/v4/contracts/CustomerContracts', cc.ID, 'items',
            'itemNumber', '10',
            { itemNumber: '10', description: `Phase 1 Delivery - ${prj.projectCode}`, billingModel: billingModels[i % 3], targetValue: total, currency_code: cur },
            token
        ));
        ccItems.push(item);

        const poNum = `CPO-2026-${String(i + 1).padStart(3, '0')}`;
        const poStatus = i < 7 ? 'APPROVED' : (i < 9 ? 'DRAFT' : 'CLOSED');
        const cpo = track(await ensureChildViaDraft(
            '/odata/v4/contracts/CustomerContracts', cc.ID, 'customerPOs',
            'poNumber', poNum,
            { poNumber: poNum, date: prj.startDate, status_code: poStatus },
            token
        ));
        cpos.push(cpo);
        cpoItems.push(null); // keep index alignment; PO items created below if needed
    }
    // Add CustomerPOItems inside each CustomerPO via contract draft root
    for (let i = 0; i < 10; i++) {
        const cc = ccs[i];
        const cpo = cpos[i];
        const existingPoItems = await api('GET', `/odata/v4/contracts/CustomerPOs(ID=${cpo.ID},IsActiveEntity=true)/items`, undefined, token);
        const found = (existingPoItems?.value || []).find(r => r.itemNumber === '10');
        if (found) {
            cpoItems[i] = found;
            stats.skipped++;
            continue;
        }
        await api('POST', `/odata/v4/contracts/CustomerContracts(ID=${cc.ID},IsActiveEntity=true)/ContractingService.draftEdit`, { PreserveChanges: true }, token);
        try {
            const poi = await api('POST', `/odata/v4/contracts/CustomerPOs(ID=${cpo.ID},IsActiveEntity=false)/items`, {
                itemNumber: '10',
                allocatedAmount: Number(cc.totalValue),
                currency_code: cc.currency_code,
                contractItem_ID: ccItems[i].ID
            }, token);
            await api('POST', `/odata/v4/contracts/CustomerContracts(ID=${cc.ID},IsActiveEntity=false)/ContractingService.draftActivate`, {}, token);
            cpoItems[i] = poi;
            stats.created++;
        } catch (err) {
            await api('DELETE', `/odata/v4/contracts/CustomerContracts(ID=${cc.ID},IsActiveEntity=false)`, undefined, token).catch(() => {});
            throw err;
        }
    }
    console.log(`5/10 Customer Contracts, Items, POs & PO Items ready (10 each)`);

    // 6. 10 Vendor Contracts + Items + Vendor POs + PO Items
    const activeVendors = [apex, vector, kestrel, meridian];
    const vcs = [];
    const vcItems = [];
    const vpos = [];
    const vpoItems = [];
    for (let i = 0; i < 10; i++) {
        const num = `VC-2026-${String(i + 1).padStart(3, '0')}`;
        const vendor = activeVendors[i % activeVendors.length];
        const prj = prjs[i];
        const cur = i % 3 === 1 ? 'EUR' : (i % 3 === 2 ? 'GBP' : 'USD');
        const limit = 80000 + i * 12000;
        const vc = track(await ensureRecord('/odata/v4/contracts/VendorContracts', 'contractNumber', num, {
            contractNumber: num,
            description: `${vendor.name} Staffing Frame - ${prj.projectCode}`,
            vendor_ID: vendor.ID,
            project_ID: prj.ID,
            startDate: prj.startDate,
            endDate: prj.endDate,
            valueLimit: limit,
            currency_code: cur,
            status_code: ccStatuses[i]
        }, token));
        vcs.push(vc);

        const item = track(await ensureChildViaDraft(
            '/odata/v4/contracts/VendorContracts', vc.ID, 'items',
            'itemNumber', '10',
            { itemNumber: '10', description: `Subcontractor Services - ${prj.projectCode}`, targetValue: limit, currency_code: cur },
            token
        ));
        vcItems.push(item);

        const poNum = `VPO-2026-${String(i + 1).padStart(3, '0')}`;
        const poStatus = i < 7 ? 'APPROVED' : (i < 9 ? 'DRAFT' : 'CLOSED');
        const vpo = track(await ensureChildViaDraft(
            '/odata/v4/contracts/VendorContracts', vc.ID, 'vendorPOs',
            'poNumber', poNum,
            { poNumber: poNum, date: prj.startDate, status_code: poStatus },
            token
        ));
        vpos.push(vpo);

        const existingVpoItems = await api('GET', `/odata/v4/contracts/VendorPOs(ID=${vpo.ID},IsActiveEntity=true)/items`, undefined, token);
        const found = (existingVpoItems?.value || []).find(r => r.itemNumber === '10');
        if (found) {
            vpoItems.push(found);
            stats.skipped++;
            continue;
        }
        await api('POST', `/odata/v4/contracts/VendorContracts(ID=${vc.ID},IsActiveEntity=true)/ContractingService.draftEdit`, { PreserveChanges: true }, token);
        try {
            const vpoi = await api('POST', `/odata/v4/contracts/VendorPOs(ID=${vpo.ID},IsActiveEntity=false)/items`, {
                itemNumber: '10',
                orderedAmount: limit,
                currency_code: cur,
                poType_code: billingModels[i % 3],
                project_ID: prj.ID,
                vendorContractItem_ID: item.ID
            }, token);
            await api('POST', `/odata/v4/contracts/VendorContracts(ID=${vc.ID},IsActiveEntity=false)/ContractingService.draftActivate`, {}, token);
            vpoItems.push(vpoi);
            stats.created++;
        } catch (err) {
            await api('DELETE', `/odata/v4/contracts/VendorContracts(ID=${vc.ID},IsActiveEntity=false)`, undefined, token).catch(() => {});
            throw err;
        }
    }
    console.log(`6/10 Vendor Contracts, Items, POs & PO Items ready (10 each)`);

    // 7. 10 Timesheet Headers + Entries (ONLY assigned consultant/project pairs on ACTIVE Customer Contracts: pi < 6)
    const activeAssigns = assignDefs.filter(([, pi]) => pi < 6);
    const tsTypes = ['HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY'];
    const tsStatuses = ['APPROVED', 'APPROVED', 'APPROVED', 'APPROVED', 'SUBMITTED', 'SUBMITTED', 'SUBMITTED', 'DRAFT', 'DRAFT', 'REJECTED'];
    for (let i = 0; i < 10; i++) {
        const num = `TS-2026-${String(i + 1).padStart(3, '0')}`;
        const [ci, pi, sd] = activeAssigns[i % activeAssigns.length];
        const con = cons[ci];
        const prj = prjs[pi];
        const base = new Date(sd + 'T00:00:00Z');
        base.setUTCDate(base.getUTCDate() + Math.floor(i / activeAssigns.length) * 7);
        const dateStr = base.toISOString().slice(0, 10);
        const hdr = track(await ensureRecord('/odata/v4/billing/TimesheetHeaders', 'timesheetNumber', num, {
            timesheetNumber: num,
            consultant_ID: con.ID,
            billingType: tsTypes[i % 4],
            month: dateStr.slice(0, 7) + '-01',
            week: dateStr,
            status_code: tsStatuses[i]
        }, token));

        track(await ensureChildViaDraft(
            '/odata/v4/billing/TimesheetHeaders', hdr.ID, 'items',
            'taskDetails', `Sprint delivery tasks for ${prj.projectCode} (${num})`,
            {
                consultant_ID: con.ID,
                project_ID: prj.ID,
                date: dateStr,
                hoursWorked: 8 + (i % 5) * 4,
                description: `${tsTypes[i % 4]} logged effort`,
                taskDetails: `Sprint delivery tasks for ${prj.projectCode} (${num})`,
                status_code: tsStatuses[i],
                type_code: tsTypes[i % 4]
            },
            token
        ));
    }
    console.log(`7/10 Timesheet Headers & Entries ready (10 each)`);

    // 8. 10 Customer Invoices (AR) + Items (strictly within PO headroom)
    const ciStatuses = ['PAID', 'PAID', 'PAID', 'PAID', 'SENT', 'SENT', 'SENT', 'DRAFT', 'DRAFT', 'OVERDUE'];
    const cis = [];
    for (let i = 0; i < 10; i++) {
        const num = `IVC-2026-${String(i + 1).padStart(3, '0')}`;
        const cc = ccs[i];
        const amount = 18000 + i * 2500; // safely below totalValue (150k+)
        const ci = track(await ensureRecord('/odata/v4/billing/CustomerInvoices', 'invoiceNumber', num, {
            invoiceNumber: num,
            customer_ID: cc.customer_ID,
            project_ID: cc.project_ID,
            customerContract_ID: cc.ID,
            customerPO_ID: cpos[i].ID,
            billingPeriodStart: '2026-10-01',
            billingPeriodEnd: '2026-10-31',
            totalAmount: amount,
            taxAmount: Math.round(amount * 0.08 * 100) / 100,
            currency_code: cc.currency_code,
            dueDate: '2026-12-15',
            status_code: ciStatuses[i]
        }, token));
        cis.push(ci);

        track(await ensureChildViaDraft(
            '/odata/v4/billing/CustomerInvoices', ci.ID, 'items',
            'itemNumber', '10',
            {
                itemNumber: '10',
                description: `Consulting Services - ${cc.contractNumber}`,
                quantity: 100,
                rate: amount / 100,
                amount,
                project_ID: cc.project_ID,
                customerContractItem_ID: ccItems[i].ID,
                customerPOItem_ID: cpoItems[i].ID
            },
            token
        ));
    }
    console.log(`8/10 Customer Invoices & Items ready (10 each)`);

    // 9. 10 Vendor Invoices (AP) + Items
    const viStatuses = ['PAID', 'PAID', 'PAID', 'PAID', 'APPROVED', 'APPROVED', 'APPROVED', 'RECEIVED', 'RECEIVED', 'RECEIVED'];
    for (let i = 0; i < 10; i++) {
        const num = `VIN-2026-${String(i + 1).padStart(3, '0')}`;
        const vc = vcs[i];
        const amount = 10000 + i * 1500; // safely below valueLimit (80k+)
        const vi = track(await ensureRecord('/odata/v4/billing/VendorInvoices', 'invoiceNumber', num, {
            invoiceNumber: num,
            vendorInvoiceRef: `VREF-${String(i + 1).padStart(4, '0')}`,
            vendor_ID: vc.vendor_ID,
            vendorContract_ID: vc.ID,
            vendorPO_ID: vpos[i].ID,
            totalAmount: amount,
            taxAmount: Math.round(amount * 0.05 * 100) / 100,
            currency_code: vc.currency_code,
            receivedDate: '2026-11-05',
            dueDate: '2026-12-20',
            status_code: viStatuses[i]
        }, token));

        track(await ensureChildViaDraft(
            '/odata/v4/billing/VendorInvoices', vi.ID, 'items',
            'itemNumber', '10',
            {
                itemNumber: '10',
                description: `Subcontractor Billing - ${vc.contractNumber}`,
                amount,
                vendorPOItem_ID: vpoItems[i].ID
            },
            token
        ));
    }
    console.log(`9/10 Vendor Invoices & Items ready (10 each)`);

    // 10. Users (RBAC/ABAC) + 10 Collaboration Notes
    const roleUsers = [
        { username: 'consultant_maya', password: USER_PASS, email: 'maya.patel@enterprise.example', userType: 'CONSULTANT' },
        { username: 'partner_acme',    password: USER_PASS, email: 'ap@acme-global.example',        userType: 'PARTNER', businessPartnerId: acme.ID },
        { username: 'vendor_apex',     password: USER_PASS, email: 'invoices@apexcloud.example',    userType: 'PARTNER', businessPartnerId: apex.ID }
    ];
    for (const u of roleUsers) {
        try {
            await api('POST', '/odata/v4/auth/register', u);
            stats.created++;
        } catch {
            stats.skipped++;
        }
    }

    for (let i = 0; i < 10; i++) {
        const ref = i < 5 ? { refId: ccs[i].ID, refType: 'CustomerContracts' } : { refId: prjs[i].ID, refType: 'Projects' };
        const title = `Governance Note #${i + 1}`;
        const existing = await api('GET', `/odata/v4/collaboration/Notes?$filter=${encodeURIComponent(`refId eq ${ref.refId} and title eq '${title}'`)}&$top=1`, undefined, token);
        if (existing?.value?.length) {
            stats.skipped++;
            continue;
        }
        await api('POST', '/odata/v4/collaboration/Notes', {
            ...ref,
            title,
            content: `Kickoff & milestone review completed for scenario #${i + 1}. All compliance checks verified.`,
            author: ADMIN_USER
        }, token);
        stats.created++;
    }
    console.log(`10/10 Role Users & Collaboration Notes ready.`);
    console.log(`\nDONE! Created: ${stats.created}, Skipped (already existed): ${stats.skipped}`);
}

main().catch((err) => {
    console.error('SEED FAILED:', err.message);
    process.exit(1);
});
