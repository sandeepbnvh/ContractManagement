const cds = require('@sap/cds');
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

        const totalCustVal = custContracts.reduce((s, c) => s + Number(c.totalValue || 0), 0);
        const totalVendLimit = vendContracts.reduce((s, c) => s + Number(c.valueLimit || 0), 0);
        const totalAR = custInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
        const totalAP = vendInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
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
                customerContractsTotalValue: totalCustVal,
                customerContractsByCurrency: groupByCurrency(custContracts, 'totalValue'),
                vendorContractsCount: vendContracts.length,
                vendorContractsTotalLimit: totalVendLimit,
                vendorContractsByCurrency: groupByCurrency(vendContracts, 'valueLimit'),
                customerPOsCount: custPOs.length,
                vendorPOsCount: vendPOs.length,
                customerInvoicesTotal: totalAR,
                customerInvoicesByCurrency: groupByCurrency(custInvoices, 'totalAmount'),
                vendorInvoicesTotal: totalAP,
                vendorInvoicesByCurrency: groupByCurrency(vendInvoices, 'totalAmount'),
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
                buyRate: c.buyRate,
                sellRate: c.sellRate,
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
                customSellRate: a.customSellRate,
                customBuyRate: a.customBuyRate,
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

        // Use Google Gemini (free tier supported) / OpenAI-compatible / Anthropic if configured
        const geminiKey = process.env.GEMINI_API_KEY;
        const openAiKey = process.env.OPENAI_API_KEY;
        const anthropicKey = process.env.ANTHROPIC_API_KEY;

        if (geminiKey || openAiKey) {
            const isGemini = Boolean(geminiKey);
            const baseUrl = (
                isGemini
                    ? (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai')
                    : (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1')
            ).replace(/\/$/, '');
            const apiKey = isGemini ? geminiKey : openAiKey;
            const model = isGemini
                ? (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite')
                : (process.env.OPENAI_MODEL || 'gpt-4o-mini');
            const mode = isGemini ? `gemini (${model})` : `cap-llm-openai (${model})`;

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
                            highlights: [
                                { label: 'Customer Contracts', value: `$${totalCustVal.toLocaleString()}` },
                                { label: 'Vendor Limits', value: `$${totalVendLimit.toLocaleString()}` },
                                { label: 'Unbilled Approved Hours', value: `${unbilledHours.toFixed(1)} hrs` },
                                { label: 'Expiring ≤ 90d', value: `${expiringContracts.length}` }
                            ]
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
                            highlights: [
                                { label: 'Customer Contracts', value: `$${totalCustVal.toLocaleString()}` },
                                { label: 'Vendor Limits', value: `$${totalVendLimit.toLocaleString()}` },
                                { label: 'Unbilled Approved Hours', value: `${unbilledHours.toFixed(1)} hrs` },
                                { label: 'Expiring ≤ 90d', value: `${expiringContracts.length}` }
                            ]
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
            const margin = totalAR - totalAP;
            lines.push(`**Accounts Receivable vs. Accounts Payable Summary**`);
            lines.push(`- Customer Invoices (AR): **$${totalAR.toLocaleString(undefined, { minimumFractionDigits: 2 })}** (${custInvoices.length} invoices)`);
            lines.push(`- Vendor Invoices (AP): **$${totalAP.toLocaleString(undefined, { minimumFractionDigits: 2 })}** (${vendInvoices.length} invoices)`);
            lines.push(`- Net Invoiced Spread: **$${margin.toLocaleString(undefined, { minimumFractionDigits: 2 })}**`);
        } else {
            lines.push(`**Live ContractManagement Executive Snapshot**`);
            lines.push(`- **${projects.length}** Projects | **${consultants.length}** Consultants`);
            lines.push(`- **${custContracts.length}** Customer Contracts (**$${totalCustVal.toLocaleString()}** total value) vs. **${vendContracts.length}** Vendor Contracts (**$${totalVendLimit.toLocaleString()}** cap)`);
            lines.push(`- **${unbilledApprovedTs.length}** unbilled approved timesheets (**${unbilledHours.toFixed(1)} hrs**) | **${expiringContracts.length}** contracts expiring within 90 days.`);
        }

        return {
            answer: lines.join('\n'),
            mode: 'cap-cql-live (MCP enabled)',
            highlights: [
                { label: 'Customer Contracts', value: `$${totalCustVal.toLocaleString()}` },
                { label: 'Vendor Limits', value: `$${totalVendLimit.toLocaleString()}` },
                { label: 'Unbilled Approved Hours', value: `${unbilledHours.toFixed(1)} hrs` },
                { label: 'Expiring ≤ 90d', value: `${expiringContracts.length}` }
            ]
        };
    });
}

module.exports = { registerAiAssistantHandlers };
