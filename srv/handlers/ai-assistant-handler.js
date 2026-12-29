const cds = require('@sap/cds');
const { GoogleGenAI } = require('@google/genai');
const {
    validateInputGuardrails,
    sanitizeOutputGuardrails,
    GUARDRAIL_SYSTEM_RULES
} = require('./ai-guardrails');

function registerAiAssistantHandlers(srv) {
    const {
        BusinessPartners, Projects, Consultants, ProjectAssignments,
        CustomerContracts, VendorContracts, CustomerPOs, VendorPOs,
        CustomerInvoices, VendorInvoices, TimesheetHeaders, Timesheets, Notes
    } = cds.entities('contractmanagement');

    srv.on('askAssistant', async (req) => {
        const prompt = (req.data?.prompt || '').trim();
        const guard = validateInputGuardrails(prompt, req.user?.id);
        if (!guard.allowed) {
            if (guard.blocked) {
                return {
                    answer: guard.reason,
                    mode: 'guardrail-blocked',
                    highlights: []
                };
            }
            return req.error(guard.code || 400, guard.reason);
        }

        const isAdmin = req.user.is('Admin');
        const isPartner = req.user.is('Partner');
        const isConsultant = req.user.is('Consultant');
        const bpId = req.user.attr?.businessPartnerId;
        const consultantId = req.user.attr?.consultantId;

        const hasScope = isAdmin || (isConsultant && Boolean(consultantId)) || (isPartner && Boolean(bpId));
        if (!hasScope) {
            return {
                answer: 'Your account does not have an assigned profile scope yet. Please contact your Administrator.',
                mode: 'scoped-empty',
                highlights: []
            };
        }

        const allowFinancials = isAdmin || (isPartner && Boolean(bpId));
        const custScope = isAdmin ? {} : { customer_ID: bpId };
        const vendScope = isAdmin ? {} : { vendor_ID: bpId };
        const consScope = isAdmin ? {} : (isConsultant ? { consultant_ID: consultantId } : { consultant_ID: '__NO_ACCESS__' });

        const [
            custContracts,
            vendContracts,
            allCustPOs,
            allVendPOs,
            custInvoices,
            vendInvoices,
            allProjects,
            consultants,
            assignments,
            businessPartners,
            timesheetHeaders,
            allTimesheets,
            allNotes
        ] = await Promise.all([
            allowFinancials ? SELECT.from(CustomerContracts).where(custScope) : Promise.resolve([]),
            allowFinancials ? SELECT.from(VendorContracts).where(vendScope) : Promise.resolve([]),
            allowFinancials ? SELECT.from(CustomerPOs) : Promise.resolve([]),
            allowFinancials ? SELECT.from(VendorPOs) : Promise.resolve([]),
            allowFinancials ? SELECT.from(CustomerInvoices).where(custScope) : Promise.resolve([]),
            allowFinancials ? SELECT.from(VendorInvoices).where(vendScope) : Promise.resolve([]),
            SELECT.from(Projects),
            SELECT.from(Consultants).where(
                isAdmin ? {}
                    : isConsultant ? { ID: consultantId }
                    : { vendor_ID: bpId }
            ),
            isAdmin || isConsultant ? SELECT.from(ProjectAssignments).where(consScope) : Promise.resolve([]),
            allowFinancials ? SELECT.from(BusinessPartners).where(isAdmin ? {} : { ID: bpId }) : Promise.resolve([]),
            isAdmin || isConsultant ? SELECT.from(TimesheetHeaders).where(consScope) : Promise.resolve([]),
            isAdmin || isConsultant ? SELECT.from(Timesheets).where(consScope) : Promise.resolve([]),
            SELECT.from(Notes)
        ]);

        // Strict ABAC scoping for non-Admin roles across related entities
        const allowedCCIds = new Set(custContracts.map(c => c.ID));
        const allowedVCIds = new Set(vendContracts.map(c => c.ID));
        const allowedPrjIds = new Set([
            ...custContracts.map(c => c.project_ID),
            ...vendContracts.map(c => c.project_ID),
            ...assignments.map(a => a.project_ID),
            ...(isPartner && bpId ? allProjects.filter(p => p.customer_ID === bpId).map(p => p.ID) : [])
        ].filter(Boolean));
        const allowedRefIds = new Set([...allowedCCIds, ...allowedVCIds, ...allowedPrjIds]);

        const projects = isAdmin ? allProjects : allProjects.filter(p => allowedPrjIds.has(p.ID));
        const custPOs = isAdmin ? allCustPOs : allCustPOs.filter(p => allowedCCIds.has(p.customerContract_ID));
        const vendPOs = isAdmin ? allVendPOs : allVendPOs.filter(p => allowedVCIds.has(p.vendorContract_ID));
        const notes = isAdmin ? allNotes : allNotes.filter(n => allowedRefIds.has(n.refId));

        const groupByCurrency = (rows, amountKey) => {
            const totals = {};
            for (const r of rows) {
                const cur = r.currency_code || 'UNKNOWN';
                totals[cur] = Math.round(((totals[cur] || 0) + Number(r[amountKey] || 0)) * 100) / 100;
            }
            return totals;
        };

        const unbilledApprovedTs = allTimesheets.filter(
            t => t.status_code === 'APPROVED' && !t.customerInvoiceItem_ID
        );

        // Name lookup maps for cross-entity natural language questions
        const bpName = Object.fromEntries(businessPartners.map(b => [b.ID, b.name]));
        const prjName = Object.fromEntries(projects.map(p => [p.ID, p.name]));
        const conName = Object.fromEntries(consultants.map(c => [c.ID, c.fullName || `${c.firstName || ''} ${c.lastName || ''}`.trim()]));
        const ccNum = Object.fromEntries(custContracts.map(c => [c.ID, c.contractNumber]));
        const vcNum = Object.fromEntries(vendContracts.map(c => [c.ID, c.contractNumber]));

        const custContractsByCurrency = groupByCurrency(custContracts, 'totalValue');
        const vendContractsByCurrency = groupByCurrency(vendContracts, 'valueLimit');
        const custInvoicesByCurrency = groupByCurrency(custInvoices, 'totalAmount');
        const vendInvoicesByCurrency = groupByCurrency(vendInvoices, 'totalAmount');

        const formatByCurrency = (totalsObj) => {
            const entries = Object.entries(totalsObj || {});
            if (entries.length === 0) return 'None';
            return entries
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([cur, amt]) => `${cur} ${Number(amt).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
                .join(' | ');
        };

        const computeSpreadByCurrency = (arMap, apMap) => {
            const curs = [...new Set([...Object.keys(arMap), ...Object.keys(apMap)])].sort();
            const spread = {};
            for (const c of curs) {
                spread[c] = Math.round(((arMap[c] || 0) - (apMap[c] || 0)) * 100) / 100;
            }
            return spread;
        };

        const unbilledHours = unbilledApprovedTs.reduce((s, t) => s + Number(t.hoursWorked || 0), 0);

        const today = new Date().toISOString().slice(0, 10);
        const in90Days = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
        const expiringContracts = [
            ...custContracts.filter(c => c.endDate && c.endDate >= today && c.endDate <= in90Days),
            ...vendContracts.filter(c => c.endDate && c.endDate >= today && c.endDate <= in90Days)
        ];

        const contextSnapshot = {
            user: { id: req.user.id, roles: Object.keys(req.user.roles || {}) },
            summary: {
                projectsCount: projects.length,
                consultantsCount: consultants.length,
                assignmentsCount: assignments.length,
                businessPartnersCount: businessPartners.length,
                customerContractsCount: custContracts.length,
                customerContractsByCurrency: custContractsByCurrency,
                vendorContractsCount: vendContracts.length,
                vendorContractsByCurrency: vendContractsByCurrency,
                customerPOsCount: custPOs.length,
                vendorPOsCount: vendPOs.length,
                customerInvoicesByCurrency: custInvoicesByCurrency,
                vendorInvoicesByCurrency: vendInvoicesByCurrency,
                netSpreadByCurrency: computeSpreadByCurrency(custInvoicesByCurrency, vendInvoicesByCurrency),
                timesheetHeadersCount: timesheetHeaders.length,
                timesheetEntriesCount: allTimesheets.length,
                unbilledApprovedTimesheets: { count: unbilledApprovedTs.length, hours: unbilledHours },
                notesCount: notes.length
            },
            // Non-sensitive live records (bank/tax/password excluded)
            consultants: consultants.slice(0, 100).map(c => ({
                employeeId: c.employeeId,
                fullName: c.fullName || `${c.firstName || ''} ${c.lastName || ''}`.trim(),
                designation: c.designation,
                source: c.source_code,
                vendor: bpName[c.vendor_ID] || null,
                billingType: c.billingType,
                status: c.status_code,
                ...(isConsultant ? {} : { buyRate: c.buyRate, sellRate: c.sellRate }),
                currency: c.currency_code
            })),
            projects: projects.slice(0, 100).map(p => ({
                projectCode: p.projectCode,
                name: p.name,
                customer: bpName[p.customer_ID] || null,
                status: p.status_code,
                startDate: p.startDate,
                endDate: p.endDate
            })),
            projectAssignments: assignments.slice(0, 100).map(a => ({
                consultant: conName[a.consultant_ID] || a.consultant_ID,
                project: prjName[a.project_ID] || a.project_ID,
                startDate: a.startDate,
                endDate: a.endDate,
                ...(isConsultant ? {} : { customSellRate: a.customSellRate, customBuyRate: a.customBuyRate }),
                currency: a.currency_code
            })),
            businessPartners: businessPartners.slice(0, 100).map(b => ({
                bpNumber: b.bpNumber,
                name: b.name,
                role: b.roleType_code,
                status: b.status_code
            })),
            customerContracts: custContracts.slice(0, 100).map(c => ({
                contractNumber: c.contractNumber,
                description: c.description,
                customer: bpName[c.customer_ID] || null,
                project: prjName[c.project_ID] || null,
                status: c.status_code,
                totalValue: c.totalValue,
                currency: c.currency_code,
                startDate: c.startDate,
                endDate: c.endDate
            })),
            vendorContracts: vendContracts.slice(0, 100).map(c => ({
                contractNumber: c.contractNumber,
                description: c.description,
                vendor: bpName[c.vendor_ID] || null,
                project: prjName[c.project_ID] || null,
                status: c.status_code,
                valueLimit: c.valueLimit,
                currency: c.currency_code,
                startDate: c.startDate,
                endDate: c.endDate
            })),
            customerPOs: custPOs.slice(0, 100).map(p => ({
                poNumber: p.poNumber,
                date: p.date,
                status: p.status_code,
                customerContract: ccNum[p.customerContract_ID] || null
            })),
            vendorPOs: vendPOs.slice(0, 100).map(p => ({
                poNumber: p.poNumber,
                date: p.date,
                status: p.status_code,
                vendorContract: vcNum[p.vendorContract_ID] || null
            })),
            customerInvoices: custInvoices.slice(0, 100).map(i => ({
                invoiceNumber: i.invoiceNumber,
                customer: bpName[i.customer_ID] || null,
                project: prjName[i.project_ID] || null,
                customerContract: ccNum[i.customerContract_ID] || null,
                status: i.status_code,
                totalAmount: i.totalAmount,
                currency: i.currency_code,
                dueDate: i.dueDate
            })),
            vendorInvoices: vendInvoices.slice(0, 100).map(i => ({
                invoiceNumber: i.invoiceNumber,
                vendorInvoiceRef: i.vendorInvoiceRef,
                vendor: bpName[i.vendor_ID] || null,
                vendorContract: vcNum[i.vendorContract_ID] || null,
                status: i.status_code,
                totalAmount: i.totalAmount,
                currency: i.currency_code,
                dueDate: i.dueDate
            })),
            timesheetHeaders: timesheetHeaders.slice(0, 100).map(t => ({
                timesheetNumber: t.timesheetNumber,
                consultant: conName[t.consultant_ID] || null,
                billingType: t.billingType,
                week: t.week,
                status: t.status_code
            })),
            timesheets: allTimesheets.slice(0, 100).map(t => ({
                consultant: conName[t.consultant_ID] || null,
                project: prjName[t.project_ID] || null,
                date: t.date,
                hoursWorked: t.hoursWorked,
                status: t.status_code,
                billed: Boolean(t.customerInvoiceItem_ID),
                taskDetails: t.taskDetails
            })),
            notes: notes.slice(0, 50).map(n => ({
                refType: n.refType,
                title: n.title,
                content: n.content,
                author: n.author
            })),
            expiringWithin90Days: expiringContracts.map(c => ({
                contractNumber: c.contractNumber,
                endDate: c.endDate,
                status: c.status_code
            }))
        };

        // Sanitize multi-turn conversation history (last 10 turns)
        const historyTurns = (Array.isArray(req.data?.history) ? req.data.history : [])
            .slice(-10)
            .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
            .map(m => ({ role: m.role, content: m.content.trim().slice(0, 4000) }));

        const buildHighlights = () => [
            { label: 'Customer Contracts', value: formatByCurrency(custContractsByCurrency) },
            { label: 'Vendor Limits', value: formatByCurrency(vendContractsByCurrency) },
            { label: 'Unbilled Approved Hours', value: `${unbilledHours.toFixed(1)} hrs` },
            { label: 'Expiring ≤ 90d', value: `${expiringContracts.length}` }
        ];

        // Use Google Gemini (free tier supported) / OpenAI-compatible / Anthropic if configured
        const geminiKey = process.env.GEMINI_API_KEY;
        const openAiKey = process.env.OPENAI_API_KEY;
        const anthropicKey = process.env.ANTHROPIC_API_KEY;

        // Prefer official @google/genai SDK when GEMINI_API_KEY is configured
        if (geminiKey) {
            const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
            const mode = `gemini (${model})`;
            try {
                const ai = new GoogleGenAI({ apiKey: geminiKey });
                const systemInstruction = `You are ContractIQ Assistant, an expert enterprise Contract Management AI. Answer ANY question related to contract management, vendors, customers, projects, consultant staffing/assignments, purchase orders, timesheets, billing, AR/AP invoices, margins, renewals, risk, compliance, and governance.\n\n${GUARDRAIL_SYSTEM_RULES}\n\nLive Context:\n${JSON.stringify(contextSnapshot)}`;
                const contents = [
                    ...historyTurns.map(t => ({
                        role: t.role === 'assistant' ? 'model' : 'user',
                        parts: [{ text: t.content }]
                    })),
                    { role: 'user', parts: [{ text: prompt }] }
                ];
                const response = await ai.models.generateContent({
                    model,
                    contents,
                    config: { systemInstruction, temperature: 0.2 }
                });
                const answer = response?.text;
                if (answer) {
                    return {
                        answer: sanitizeOutputGuardrails(answer),
                        mode,
                        highlights: buildHighlights()
                    };
                }
            } catch {
                // Fall back to deterministic CAP CQL intelligence below
            }
        } else if (openAiKey) {
            const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
            const apiKey = openAiKey;
            const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
            const mode = `cap-llm-openai (${model})`;

            try {
                const aiRes = await fetch(`${baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${apiKey}`
                    },
                    body: JSON.stringify({
                        model,
                        messages: [
                            {
                                role: 'system',
                                content: `You are ContractIQ Assistant, an expert enterprise Contract Management AI. Answer ANY question related to contract management, vendors, customers, projects, consultant staffing/assignments, purchase orders, timesheets, billing, AR/AP invoices, margins, renewals, risk, compliance, and governance.\n\n${GUARDRAIL_SYSTEM_RULES}\n\nLive Context:\n${JSON.stringify(contextSnapshot)}`
                            },
                            ...historyTurns,
                            { role: 'user', content: prompt }
                        ],
                        temperature: 0.2
                    })
                });
                if (aiRes.ok) {
                    const data = await aiRes.json();
                    const answer = data.choices?.[0]?.message?.content;
                    if (answer) {
                        return {
                            answer: sanitizeOutputGuardrails(answer),
                            mode,
                            highlights: buildHighlights()
                        };
                    }
                }
            } catch {
                // Fall back to deterministic CAP CQL intelligence below
            }
        } else if (anthropicKey) {
            try {
                const aiRes = await fetch('https://api.anthropic.com/v1/messages', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-api-key': anthropicKey,
                        'anthropic-version': '2023-06-01'
                    },
                    body: JSON.stringify({
                        model: process.env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-latest',
                        max_tokens: 512,
                        system: 'You are the SAP CAP Native AI Contract Management Copilot. Answer concisely using ONLY the provided live CAP OData context.',
                        messages: [
                            {
                                role: 'user',
                                content: `Live CAP Context:\n${JSON.stringify(contextSnapshot, null, 2)}\n\nQuestion: ${prompt}`
                            }
                        ]
                    })
                });
                if (aiRes.ok) {
                    const data = await aiRes.json();
                    const answer = data.content?.[0]?.text;
                    if (answer) {
                        return {
                            answer: sanitizeOutputGuardrails(answer),
                            mode: 'cap-llm-anthropic',
                            highlights: buildHighlights()
                        };
                    }
                }
            } catch {
                // Fall back to deterministic CAP CQL intelligence below
            }
        }

        // Deterministic CAP CQL Analytics Mode (works with zero external API keys)
        const q = prompt.toLowerCase();
        const lines = [];

        if (q.includes('expir') || q.includes('renew') || q.includes('risk')) {
            lines.push(`**Contract Expiration & Risk Summary (Next 90 Days)**`);
            if (expiringContracts.length === 0) {
                lines.push(`No contracts are scheduled to expire within the next 90 days.`);
            } else {
                lines.push(`Found **${expiringContracts.length}** contract(s) expiring within 90 days:`);
                for (const c of expiringContracts.slice(0, 5)) {
                    lines.push(`- ${c.contractNumber || c.ID} (Ends: ${c.endDate}, Status: ${c.status_code})`);
                }
            }
        } else if (q.includes('timesheet') || q.includes('unbilled') || q.includes('hour')) {
            lines.push(`**Timesheet & Billing Readiness**`);
            lines.push(`- Unbilled **APPROVED** timesheet entries: **${unbilledApprovedTs.length}** (**${unbilledHours.toFixed(2)} hrs**) ready for Customer Invoice generation.`);
            lines.push(`- Active Consultants visible in your scope: **${consultants.length}**.`);
        } else if (q.includes('invoice') || q.includes('ar') || q.includes('ap') || q.includes('revenue') || q.includes('margin')) {
            const spreadByCurrency = computeSpreadByCurrency(custInvoicesByCurrency, vendInvoicesByCurrency);
            lines.push(`**Accounts Receivable vs. Accounts Payable Summary**`);
            lines.push(`- Customer Invoices (AR): **${formatByCurrency(custInvoicesByCurrency)}** (${custInvoices.length} invoices)`);
            lines.push(`- Vendor Invoices (AP): **${formatByCurrency(vendInvoicesByCurrency)}** (${vendInvoices.length} invoices)`);
            lines.push(`- Net Invoiced Spread (by currency): **${formatByCurrency(spreadByCurrency)}**`);
        } else {
            lines.push(`**Live ContractManagement Executive Snapshot**`);
            lines.push(`- **${projects.length}** Projects | **${consultants.length}** Consultants`);
            lines.push(`- **${custContracts.length}** Customer Contracts (**${formatByCurrency(custContractsByCurrency)}**) vs. **${vendContracts.length}** Vendor Contracts (**${formatByCurrency(vendContractsByCurrency)}** cap)`);
            lines.push(`- **${unbilledApprovedTs.length}** unbilled approved timesheets (**${unbilledHours.toFixed(1)} hrs**) | **${expiringContracts.length}** contracts expiring within 90 days.`);
        }

        return {
            answer: lines.join('\n'),
            mode: 'cap-cql-live (MCP enabled)',
            highlights: buildHighlights()
        };
    });
}

module.exports = { registerAiAssistantHandlers };
