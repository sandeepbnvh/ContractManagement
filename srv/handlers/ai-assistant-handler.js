'use strict';

const cds = require('@sap/cds');
const { GoogleGenAI } = require('@google/genai');
const { marked } = require('marked');
const sanitizeHtml = require('sanitize-html');
const {
    validateInputGuardrails,
    sanitizeOutputGuardrails,
    GUARDRAIL_SYSTEM_RULES
} = require('./ai-guardrails');

const ALLOWED_HTML_TAGS = sanitizeHtml.defaults.allowedTags.concat([
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'pre', 'code'
]);

function renderMarkdownHtml(markdown) {
    if (!markdown) return '';
    const parsed = marked.parse(String(markdown), { gfm: true, breaks: true });
    return sanitizeHtml(parsed, {
        allowedTags: ALLOWED_HTML_TAGS,
        allowedAttributes: {
            a: ['href', 'name', 'target', 'rel'],
            th: ['align'],
            td: ['align']
        }
    });
}

function buildGeminiSystemInstruction(contextSnapshot) {
    return `You are ContractIQ Assistant, an expert enterprise Contract Management AI. Answer ANY question related to contract management, vendors, customers, projects, consultant staffing/assignments, purchase orders, timesheets, billing, AR/AP invoices, margins, renewals, risk, compliance, and governance.
When the user asks for a chart, graph, plot, or visual comparison, ALSO include a fenced \`\`\`chart JSON block using ONLY exact numbers from Live Context in this format (choose chartType from "column", "bar", "pie", "donut", "line" matching what the user asked for):
\`\`\`chart
{"title":"Chart Title","chartType":"column","items":[{"label":"Category A","value":100},{"label":"Category B","value":200}]}
\`\`\`

${GUARDRAIL_SYSTEM_RULES}

Live Context:
${JSON.stringify(contextSnapshot)}`;
}

const VALID_CHART_TYPES = new Set(['column', 'bar', 'pie', 'donut', 'line']);

function detectRequestedChartType(prompt) {
    const q = String(prompt || '').toLowerCase();
    if (/\bpie\b/.test(q)) return 'pie';
    if (/\b(donut|doughnut)\b/.test(q)) return 'donut';
    if (/\bbar\b/.test(q)) return 'bar';
    if (/\b(line|trend)\b/.test(q)) return 'line';
    return null;
}

function buildAutoChart(prompt, contextSnapshot) {
    const q = String(prompt || '').toLowerCase();
    const wantsChart = /\b(chart|graph|visual|plot|diagram|bar|pie|donut|doughnut|line|graphical)\b/.test(q);
    if (!wantsChart) return null;
    const chartType = detectRequestedChartType(q) || 'column';

    if (q.includes('invoice') || q.includes('ar') || q.includes('ap') || q.includes('cash') || q.includes('revenue')) {
        const ar = (contextSnapshot.customerInvoices || []).reduce((s, i) => s + Number(i.totalAmount || 0), 0);
        const ap = (contextSnapshot.vendorInvoices || []).reduce((s, i) => s + Number(i.totalAmount || 0), 0);
        return {
            title: 'Customer AR vs Vendor AP',
            chartType,
            items: [
                { label: 'Customer AR', value: Number(ar.toFixed(2)) },
                { label: 'Vendor AP', value: Number(ap.toFixed(2)) },
                ...(chartType === 'pie' || chartType === 'donut' ? [] : [{ label: 'Net Spread', value: Number((ar - ap).toFixed(2)) }])
            ]
        };
    }

    if (q.includes('timesheet') || q.includes('hour')) {
        const byStatus = {};
        for (const t of (contextSnapshot.recentTimesheets || [])) {
            const k = t.status || 'OTHER';
            byStatus[k] = (byStatus[k] || 0) + Number(t.hoursWorked || 0);
        }
        const items = Object.entries(byStatus).map(([label, value]) => ({ label, value: Number(value.toFixed(2)) }));
        return items.length ? { title: 'Timesheet Hours by Status', chartType, items } : null;
    }

    if (q.includes('project')) {
        const byStatus = {};
        for (const p of (contextSnapshot.projects || [])) {
            const k = p.status || 'OTHER';
            byStatus[k] = (byStatus[k] || 0) + 1;
        }
        const items = Object.entries(byStatus).map(([label, value]) => ({ label, value }));
        return items.length ? { title: 'Projects by Status', chartType, items } : null;
    }

    const byStatus = {};
    for (const c of (contextSnapshot.customerContracts || [])) {
        const k = c.status || 'OTHER';
        byStatus[k] = (byStatus[k] || 0) + Number(c.totalValue || 0);
    }
    const items = Object.entries(byStatus).map(([label, value]) => ({ label, value: Number(value.toFixed(2)) }));
    return items.length ? { title: 'Customer Contracts Value by Status', chartType, items } : null;
}

function extractChartFromAnswer(rawAnswer, prompt, contextSnapshot) {
    const text = String(rawAnswer || '');
    const match = /```chart\s*([\s\S]*?)```/i.exec(text);
    const requestedType = detectRequestedChartType(prompt);
    if (match) {
        try {
            const parsed = JSON.parse(match[1].trim());
            if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
                const cleanAnswer = text.replace(match[0], '').trim();
                const rawType = String(parsed.chartType || '').toLowerCase();
                const chartType = requestedType || (VALID_CHART_TYPES.has(rawType) ? rawType : 'column');
                return {
                    answer: cleanAnswer || `Here is the chart for **${parsed.title || 'your data'}**:`,
                    chart: {
                        title: String(parsed.title || 'Chart'),
                        chartType,
                        items: parsed.items
                            .filter(it => it && it.label !== undefined && Number.isFinite(Number(it.value)))
                            .slice(0, 12)
                            .map(it => ({ label: String(it.label), value: Number(it.value) }))
                    }
                };
            }
        } catch {
            // Fall through to auto chart
        }
    }
    return {
        answer: text,
        chart: buildAutoChart(prompt, contextSnapshot)
    };
}

async function prepareAssistantExecution(rawPrompt, rawHistory, user) {
    const {
        BusinessPartners, Projects, Consultants, ProjectAssignments,
        CustomerContracts, VendorContracts, CustomerPOs, VendorPOs,
        CustomerInvoices, VendorInvoices, TimesheetHeaders, Timesheets, Notes
    } = cds.entities('contractmanagement');

    const prompt = String(rawPrompt || '').trim();
    const guard = validateInputGuardrails(prompt, user?.id);
    if (!guard.allowed) {
        if (guard.blocked) {
            return { earlyResult: { answer: guard.reason, mode: 'guardrail-blocked', highlights: [] } };
        }
        return { error: { code: guard.code || 400, message: guard.reason } };
    }

    const isAdmin = user.is('Admin');
    const isPartner = user.is('Partner');
    const isConsultant = user.is('Consultant');
    const bpId = user.attr?.businessPartnerId;
    const consultantId = user.attr?.consultantId;

    const hasScope = isAdmin || (isConsultant && Boolean(consultantId)) || (isPartner && Boolean(bpId));
    if (!hasScope) {
        return {
            earlyResult: {
                answer: 'Your account does not have an assigned profile scope yet. Please contact your Administrator.',
                mode: 'scoped-empty',
                highlights: []
            }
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

    const allowedProjectIds = new Set(assignments.map(a => a.project_ID).filter(Boolean));
    const projects = isAdmin ? allProjects
        : isConsultant ? allProjects.filter(p => allowedProjectIds.has(p.ID))
        : allProjects.filter(p => p.customer_ID === bpId);

    const custContractIds = new Set(custContracts.map(c => c.ID));
    const vendContractIds = new Set(vendContracts.map(c => c.ID));
    const custPOs = isAdmin ? allCustPOs : allCustPOs.filter(p => custContractIds.has(p.customerContract_ID));
    const vendPOs = isAdmin ? allVendPOs : allVendPOs.filter(p => vendContractIds.has(p.vendorContract_ID));

    const visibleTimesheets = isAdmin ? allTimesheets : (isConsultant ? allTimesheets : []);
    const visibleNotes = isAdmin ? allNotes : allNotes.filter(n => n.author === user.id);

    function sumByCurrency(rows, field) {
        const totals = {};
        for (const row of rows) {
            const cur = row.currency_code || 'UNKNOWN';
            totals[cur] = (totals[cur] || 0) + Number(row[field] || 0);
        }
        return totals;
    }
    function formatByCurrency(totals) {
        const entries = Object.entries(totals);
        if (entries.length === 0) return '0';
        return entries
            .map(([cur, amt]) => `${cur} ${amt.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`)
            .join(' + ');
    }
    function computeSpreadByCurrency(arTotals, apTotals) {
        const currencies = new Set([...Object.keys(arTotals), ...Object.keys(apTotals)]);
        const spread = {};
        for (const cur of currencies) {
            spread[cur] = (arTotals[cur] || 0) - (apTotals[cur] || 0);
        }
        return spread;
    }

    const custContractsByCurrency = sumByCurrency(custContracts, 'totalValue');
    const vendContractsByCurrency = sumByCurrency(vendContracts, 'valueLimit');
    const custInvoicesByCurrency = sumByCurrency(custInvoices, 'totalAmount');
    const vendInvoicesByCurrency = sumByCurrency(vendInvoices, 'totalAmount');

    const unbilledApprovedTs = visibleTimesheets.filter(t => t.status_code === 'APPROVED' && !t.customerInvoiceItem_ID);
    const unbilledHours = unbilledApprovedTs.reduce((s, t) => s + Number(t.hoursWorked || 0), 0);

    const today = new Date();
    const in90Days = new Date(today.getTime() + 90 * 24 * 60 * 60 * 1000);
    const expiringContracts = [...custContracts, ...vendContracts].filter(c => {
        if (!c.endDate || c.status_code !== 'ACTIVE') return false;
        const d = new Date(c.endDate);
        return d >= today && d <= in90Days;
    });

    const contractById = new Map([...custContracts, ...vendContracts].map(c => [c.ID, c.contractNumber]));
    const projectById = new Map(projects.map(p => [p.ID, p.name]));
    const bpById = new Map(businessPartners.map(b => [b.ID, b.name]));
    const consById = new Map(consultants.map(c => [c.ID, c.fullName || `${c.firstName} ${c.lastName}`]));

    const contextSnapshot = {
        userRole: isAdmin ? 'ADMIN' : isConsultant ? 'CONSULTANT' : 'PARTNER',
        asOfDate: today.toISOString().slice(0, 10),
        summary: {
            businessPartnersCount: businessPartners.length,
            projectsCount: projects.length,
            consultantsCount: consultants.length,
            customerContractsCount: custContracts.length,
            customerContractsValueByCurrency: custContractsByCurrency,
            vendorContractsCount: vendContracts.length,
            vendorContractsLimitByCurrency: vendContractsByCurrency,
            customerInvoicesCount: custInvoices.length,
            customerInvoicesTotalByCurrency: custInvoicesByCurrency,
            vendorInvoicesCount: vendInvoices.length,
            vendorInvoicesTotalByCurrency: vendInvoicesByCurrency,
            unbilledApprovedTimesheets: unbilledApprovedTs.length,
            unbilledApprovedHours: Number(unbilledHours.toFixed(2)),
            expiringWithin90DaysCount: expiringContracts.length
        },
        businessPartners: businessPartners.map(b => ({
            bpNumber: b.bpNumber,
            name: b.name,
            role: b.roleType_code,
            status: b.status_code,
            email: b.email,
            city: b.city,
            country: b.country_code
        })),
        projects: projects.map(p => ({
            projectCode: p.projectCode,
            name: p.name,
            customer: bpById.get(p.customer_ID) || p.customer_ID,
            status: p.status_code,
            startDate: p.startDate,
            endDate: p.endDate
        })),
        consultants: consultants.map(c => {
            const base = {
                employeeId: c.employeeId,
                name: c.fullName || `${c.firstName} ${c.lastName}`,
                designation: c.designation,
                source: c.source_code,
                vendor: bpById.get(c.vendor_ID) || null,
                billingType: c.billingType,
                status: c.status_code
            };
            if (isAdmin) {
                base.buyRate = c.buyRate;
                base.sellRate = c.sellRate;
                base.currency = c.currency_code;
            }
            return base;
        }),
        projectAssignments: assignments.slice(0, 50).map(a => {
            const base = {
                consultant: consById.get(a.consultant_ID) || a.consultant_ID,
                project: projectById.get(a.project_ID) || a.project_ID,
                startDate: a.startDate,
                endDate: a.endDate
            };
            if (isAdmin) {
                base.customSellRate = a.customSellRate;
                base.customBuyRate = a.customBuyRate;
                base.currency = a.currency_code;
            }
            return base;
        }),
        customerContracts: custContracts.map(c => ({
            contractNumber: c.contractNumber,
            customer: bpById.get(c.customer_ID) || c.customer_ID,
            project: projectById.get(c.project_ID) || null,
            totalValue: c.totalValue,
            currency: c.currency_code,
            status: c.status_code,
            startDate: c.startDate,
            endDate: c.endDate
        })),
        vendorContracts: vendContracts.map(c => ({
            contractNumber: c.contractNumber,
            vendor: bpById.get(c.vendor_ID) || c.vendor_ID,
            project: projectById.get(c.project_ID) || null,
            valueLimit: c.valueLimit,
            currency: c.currency_code,
            status: c.status_code,
            startDate: c.startDate,
            endDate: c.endDate
        })),
        customerPOs: custPOs.slice(0, 40).map(p => ({
            poNumber: p.poNumber,
            contract: contractById.get(p.customerContract_ID) || p.customerContract_ID,
            date: p.date,
            status: p.status_code
        })),
        vendorPOs: vendPOs.slice(0, 40).map(p => ({
            poNumber: p.poNumber,
            contract: contractById.get(p.vendorContract_ID) || p.vendorContract_ID,
            date: p.date,
            status: p.status_code
        })),
        customerInvoices: custInvoices.slice(0, 40).map(i => ({
            invoiceNumber: i.invoiceNumber,
            customer: bpById.get(i.customer_ID) || i.customer_ID,
            totalAmount: i.totalAmount,
            currency: i.currency_code,
            status: i.status_code,
            dueDate: i.dueDate
        })),
        vendorInvoices: vendInvoices.slice(0, 40).map(i => ({
            invoiceNumber: i.invoiceNumber,
            vendorInvoiceRef: i.vendorInvoiceRef,
            vendor: bpById.get(i.vendor_ID) || i.vendor_ID,
            totalAmount: i.totalAmount,
            currency: i.currency_code,
            status: i.status_code,
            dueDate: i.dueDate
        })),
        timesheetHeaders: timesheetHeaders.slice(0, 40).map(h => ({
            timesheetNumber: h.timesheetNumber,
            consultant: consById.get(h.consultant_ID) || h.consultant_ID,
            billingType: h.billingType,
            week: h.week,
            month: h.month,
            status: h.status_code
        })),
        recentTimesheets: visibleTimesheets.slice(0, 50).map(t => ({
            consultant: consById.get(t.consultant_ID) || t.consultant_ID,
            project: projectById.get(t.project_ID) || t.project_ID,
            date: t.date,
            hoursWorked: t.hoursWorked,
            status: t.status_code
        })),
        recentNotes: visibleNotes.slice(0, 20).map(n => ({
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

    const historyTurns = (Array.isArray(rawHistory) ? rawHistory : [])
        .slice(-10)
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .map(m => ({ role: m.role, content: m.content.trim().slice(0, 4000) }));

    const highlights = [
        { label: 'Customer Contracts', value: formatByCurrency(custContractsByCurrency) },
        { label: 'Vendor Limits', value: formatByCurrency(vendContractsByCurrency) },
        { label: 'Unbilled Approved Hours', value: `${unbilledHours.toFixed(1)} hrs` },
        { label: 'Expiring ≤ 90d', value: `${expiringContracts.length}` }
    ];

    const buildFallbackAnswer = () => {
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
        return lines.join('\n');
    };

    return { prompt, contextSnapshot, historyTurns, highlights, buildFallbackAnswer };
}

function registerAiAssistantHandlers(srv) {
    srv.on('askAssistant', async (req) => {
        const ctx = await prepareAssistantExecution(req.data?.prompt, req.data?.history, req.user);
        if (ctx.earlyResult) return { ...ctx.earlyResult, html: renderMarkdownHtml(ctx.earlyResult.answer), chart: null };
        if (ctx.error) return req.error(ctx.error.code, ctx.error.message);

        const { prompt, contextSnapshot, historyTurns, highlights, buildFallbackAnswer } = ctx;
        const withChart = (res) => {
            const extracted = extractChartFromAnswer(res.answer, prompt, contextSnapshot);
            return {
                ...res,
                answer: extracted.answer,
                html: renderMarkdownHtml(extracted.answer),
                chart: extracted.chart
            };
        };
        const geminiKey = process.env.GEMINI_API_KEY;
        const openAiKey = process.env.OPENAI_API_KEY;
        const anthropicKey = process.env.ANTHROPIC_API_KEY;

        if (geminiKey) {
            const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
            const mode = `gemini (${model})`;
            try {
                const ai = new GoogleGenAI({ apiKey: geminiKey });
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
                    config: { systemInstruction: buildGeminiSystemInstruction(contextSnapshot), temperature: 0.2 }
                });
                if (response?.text) {
                    return withChart({ answer: sanitizeOutputGuardrails(response.text), mode, highlights });
                }
            } catch {
                // Fall back below
            }
        } else if (openAiKey) {
            const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
            const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
            try {
                const aiRes = await fetch(`${baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openAiKey}` },
                    body: JSON.stringify({
                        model,
                        messages: [
                            { role: 'system', content: buildGeminiSystemInstruction(contextSnapshot) },
                            ...historyTurns,
                            { role: 'user', content: prompt }
                        ],
                        temperature: 0.2
                    })
                });
                if (aiRes.ok) {
                    const data = await aiRes.json();
                    const answer = data.choices?.[0]?.message?.content;
                    if (answer) return withChart({ answer: sanitizeOutputGuardrails(answer), mode: `cap-llm-openai (${model})`, highlights });
                }
            } catch {
                // Fall back below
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
                        messages: [{ role: 'user', content: `Live CAP Context:\n${JSON.stringify(contextSnapshot, null, 2)}\n\nQuestion: ${prompt}` }]
                    })
                });
                if (aiRes.ok) {
                    const data = await aiRes.json();
                    const answer = data.content?.[0]?.text;
                    if (answer) return withChart({ answer: sanitizeOutputGuardrails(answer), mode: 'cap-llm-anthropic', highlights });
                }
            } catch {
                // Fall back below
            }
        }

        return withChart({
            answer: buildFallbackAnswer(),
            mode: 'cap-cql-live (MCP enabled)',
            highlights
        });
    });
}

function registerAiStreamRoute(app, authMiddleware) {
    const express = require('express');
    app.post('/api/assistant/stream', authMiddleware, express.json({ limit: '1mb' }), async (req, res) => {
        if (!req.user || !req.user.is('authenticated-user')) {
            return res.status(401).json({ error: { message: 'Authentication required.' } });
        }

        const ctx = await cds.tx({ user: req.user }, () =>
            prepareAssistantExecution(req.body?.prompt, req.body?.history, req.user)
        );
        if (ctx.error) {
            return res.status(ctx.error.code || 400).json({ error: { message: ctx.error.message } });
        }

        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        const sendEvent = (event, data) => {
            if (!res.writableEnded) {
                res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
            }
        };

        if (ctx.earlyResult) {
            const html = renderMarkdownHtml(ctx.earlyResult.answer);
            sendEvent('chunk', { text: ctx.earlyResult.answer, html });
            sendEvent('done', { ...ctx.earlyResult, html });
            return res.end();
        }

        const { prompt, contextSnapshot, historyTurns, highlights, buildFallbackAnswer } = ctx;
        const geminiKey = process.env.GEMINI_API_KEY;

        if (geminiKey) {
            const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
            const mode = `gemini (${model})`;
            try {
                const ai = new GoogleGenAI({ apiKey: geminiKey });
                const contents = [
                    ...historyTurns.map(t => ({
                        role: t.role === 'assistant' ? 'model' : 'user',
                        parts: [{ text: t.content }]
                    })),
                    { role: 'user', parts: [{ text: prompt }] }
                ];
                const stream = await ai.models.generateContentStream({
                    model,
                    contents,
                    config: { systemInstruction: buildGeminiSystemInstruction(contextSnapshot), temperature: 0.2 }
                });
                let fullText = '';
                for await (const chunk of stream) {
                    const text = chunk?.text;
                    if (text) {
                        fullText += text;
                        sendEvent('chunk', { text, html: renderMarkdownHtml(fullText) });
                    }
                }
                if (fullText) {
                    const safeAnswer = sanitizeOutputGuardrails(fullText);
                    const extracted = extractChartFromAnswer(safeAnswer, prompt, contextSnapshot);
                    sendEvent('done', {
                        answer: extracted.answer,
                        html: renderMarkdownHtml(extracted.answer),
                        chart: extracted.chart,
                        mode,
                        highlights
                    });
                    return res.end();
                }
            } catch {
                // Fall back to deterministic streaming below
            }
        }

        const fallback = buildFallbackAnswer();
        const tokens = fallback.match(/\S+\s*/g) || [fallback];
        let acc = '';
        for (const tok of tokens) {
            if (res.writableEnded) break;
            acc += tok;
            sendEvent('chunk', { text: tok, html: renderMarkdownHtml(acc) });
            await new Promise(r => setTimeout(r, 18));
        }
        const extracted = extractChartFromAnswer(fallback, prompt, contextSnapshot);
        sendEvent('done', {
            answer: extracted.answer,
            html: renderMarkdownHtml(extracted.answer),
            chart: extracted.chart,
            mode: 'cap-cql-live (MCP enabled)',
            highlights
        });
        return res.end();
    });
}

module.exports = { registerAiAssistantHandlers, registerAiStreamRoute };
