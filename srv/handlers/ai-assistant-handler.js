const cds = require('@sap/cds');

function registerAiAssistantHandlers(srv) {
    const {
        Projects, Consultants, CustomerContracts, VendorContracts,
        CustomerPOs, VendorPOs, CustomerInvoices, VendorInvoices, Timesheets
    } = cds.entities('contractmanagement');

    srv.on('askAssistant', async (req) => {
        const prompt = (req.data?.prompt || '').trim();
        if (!prompt) {
            return req.error(400, 'Prompt is required.');
        }

        const isAdmin = req.user.is('Admin');
        const isPartner = req.user.is('Partner');
        const isConsultant = req.user.is('Consultant');
        const bpId = req.user.attr?.businessPartnerId;
        const consultantId = req.user.attr?.consultantId;

        const custScope = !isAdmin && isPartner && bpId ? { customer_ID: bpId } : null;
        const vendScope = !isAdmin && isPartner && bpId ? { vendor_ID: bpId } : null;
        const consScope = !isAdmin && isConsultant && consultantId ? { consultant_ID: consultantId } : null;

        const [
            custContracts,
            vendContracts,
            custInvoices,
            vendInvoices,
            projects,
            consultants,
            unbilledApprovedTs
        ] = await Promise.all([
            SELECT.from(CustomerContracts).where(custScope || {}),
            SELECT.from(VendorContracts).where(vendScope || {}),
            SELECT.from(CustomerInvoices).where(custScope || {}),
            SELECT.from(VendorInvoices).where(vendScope || {}),
            SELECT.from(Projects),
            SELECT.from(Consultants).where(
                !isAdmin && isConsultant && consultantId ? { ID: consultantId }
                    : !isAdmin && isPartner && bpId ? { vendor_ID: bpId }
                    : {}
            ),
            SELECT.from(Timesheets).where({
                ...(consScope || {}),
                status_code: 'APPROVED',
                customerInvoiceItem_ID: null
            })
        ]);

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
            projectsCount: projects.length,
            consultantsCount: consultants.length,
            customerContracts: { count: custContracts.length, totalValue: totalCustVal },
            vendorContracts: { count: vendContracts.length, totalLimit: totalVendLimit },
            customerInvoicesTotal: totalAR,
            vendorInvoicesTotal: totalAP,
            unbilledApprovedTimesheets: { count: unbilledApprovedTs.length, hours: unbilledHours },
            expiringWithin90Days: expiringContracts.map(c => ({
                contractNumber: c.contractNumber,
                endDate: c.endDate,
                status: c.status_code
            }))
        };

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
                                content: 'You are ContractIQ Assistant, an enterprise contract management AI. Answer concisely and clearly using ONLY the provided live context.'
                            },
                            {
                                role: 'user',
                                content: `Live Context:\n${JSON.stringify(contextSnapshot, null, 2)}\n\nQuestion: ${prompt}`
                            }
                        ],
                        temperature: 0.2
                    })
                });
                if (aiRes.ok) {
                    const data = await aiRes.json();
                    const answer = data.choices?.[0]?.message?.content;
                    if (answer) {
                        return {
                            answer,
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
                            answer,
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
