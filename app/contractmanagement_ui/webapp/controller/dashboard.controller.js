sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel"
], function (BaseController, JSONModel) {
    "use strict";

    function toHtml(sMarkdown) {
        if (!sMarkdown) return "";
        return String(sMarkdown)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/\n- /g, "<br/>• ")
            .replace(/\n/g, "<br/>");
    }

    function statusState(sCode) {
        const s = String(sCode || "").toUpperCase();
        if (["ACTIVE", "APPROVED", "PAID", "COMPLETED", "CLOSED"].includes(s)) return "Success";
        if (["DRAFT", "PENDING", "RECEIVED", "SUBMITTED", "PLANNING", "ON_HOLD", "BENCH", "ON_LEAVE"].includes(s)) return "Warning";
        if (["REJECTED", "OVERDUE", "INACTIVE", "BLOCKED", "CANCELLED", "EXPIRED", "TERMINATED"].includes(s)) return "Error";
        return "Information";
    }

    return BaseController.extend("contractmanagementui.controller.dashboard", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            this.getView().setModel(new JSONModel({
                isConsultant: false,
                totalProjects: 0,
                activeProjects: 0,
                totalConsultants: 0,
                totalCustomerValue: "₹0.00",
                totalVendorLimit: "₹0.00",
                totalTimesheetHours: "0.0 hrs",
                draftTimesheets: 0,
                approvedTimesheets: 0,
                submittedSub: "View Timesheets →",
                custContractsSub: "View Contracts →",
                vendContractsSub: "View Vendor Limits →",
                projectsSub: "View Projects →",
                aiLoading: false,
                aiMode: "AI Live",
                aiSummaryHtml: "Click <strong>Refresh Insight</strong> to generate a live summary."
            }), "dashboardModel");

            this.getRouter().getRoute("dashboard").attachPatternMatched(this._onDashboardMatched, this);
        },

        _isConsultantRole() {
            const oUsr = this.getUsrData();
            return (oUsr && oUsr.Role ? String(oUsr.Role) : "").toUpperCase() === "CONSULTANT";
        },

        _onDashboardMatched() {
            const bCons = this._isConsultantRole();
            this.getView().getModel("dashboardModel").setProperty("/isConsultant", bCons);
            if (bCons) {
                this.loadConsultantDashboard();
            } else {
                this.loadDashboardData();
            }
            this.loadAiInsight();
        },

        onOpenAiCopilot() { this.getRouter().navTo("AiCopilot"); },
        onNewTimesheet() { this.getRouter().navTo("TimesheetsObjectPage", { key: "new" }); },
        onNavCustomerContracts() { this.getRouter().navTo("CustomerContractsList"); },
        onNavVendorContracts() { this.getRouter().navTo("VendorContractsList"); },
        onNavProjects() { this.getRouter().navTo("ProjectsList"); },
        onNavConsultants() { this.getRouter().navTo("ConsultantsList"); },
        onNavTimesheets() { this.getRouter().navTo("TimesheetsList"); },

        _fmtMoney(n) {
            return "₹" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
        },

        async loadAiInsight() {
            const oModel = this.getView().getModel("dashboardModel");
            const bCons = this._isConsultantRole();
            const sPrompt = bCons
                ? "Give a crisp 3-bullet personal work summary for this consultant covering assigned projects, logged hours, and any pending/draft timesheets. Do not mention company contracts, AR/AP, or rates."
                : "Give a crisp 3-bullet executive dashboard summary covering contract value, AR vs AP cash flow, and expiring risk.";
            oModel.setProperty("/aiLoading", true);
            try {
                const oRes = await fetch("/odata/v4/analytics/askAssistant", {
                    method: "POST",
                    headers: this.getAuthHeaders(),
                    body: JSON.stringify({ prompt: sPrompt })
                });
                const oData = await oRes.json();
                if (oRes.ok && oData.answer) {
                    oModel.setProperty("/aiMode", oData.mode || "AI Live");
                    oModel.setProperty("/aiSummaryHtml", toHtml(oData.answer));
                }
            } catch {
                oModel.setProperty("/aiSummaryHtml", "Unable to load AI insight right now.");
            } finally {
                oModel.setProperty("/aiLoading", false);
            }
        },

        async loadConsultantDashboard() {
            const oHeaders = this.getAuthHeaders();
            const oDash = this.getView().getModel("dashboardModel");
            try {
                const [rPrj, rTsH, rTs] = await Promise.all([
                    fetch("/odata/v4/master-data/Projects?$top=50", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v4/billing/TimesheetHeaders?$top=50&$orderby=modifiedAt desc", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v4/billing/Timesheets?$select=ID,hoursWorked,status_code", { headers: oHeaders }).then(r => r.json()).catch(() => ({}))
                ]);

                const aPrj = rPrj?.value || [];
                const aTsH = rTsH?.value || [];
                const aTs = rTs?.value || [];

                const nActivePrj = aPrj.filter(p => p.status_code === "ACTIVE").length;
                const nTotalHrs = aTs.reduce((sum, t) => sum + Number(t.hoursWorked || 0), 0);
                const nDraft = aTsH.filter(h => h.status_code === "DRAFT" || h.status_code === "REJECTED").length;
                const nSubmitted = aTsH.filter(h => h.status_code === "SUBMITTED").length;
                const nApproved = aTsH.filter(h => h.status_code === "APPROVED").length;

                oDash.setProperty("/activeProjects", nActivePrj);
                oDash.setProperty("/totalProjects", aPrj.length);
                oDash.setProperty("/projectsSub", `${aPrj.length} Assigned Project${aPrj.length === 1 ? "" : "s"} →`);
                oDash.setProperty("/totalTimesheetHours", nTotalHrs.toFixed(1) + " hrs");
                oDash.setProperty("/draftTimesheets", nDraft);
                oDash.setProperty("/approvedTimesheets", nApproved);
                oDash.setProperty("/submittedSub", `${nSubmitted} Submitted / Pending →`);

                this.byId("cardMyProjects")?.setManifest({
                    "sap.app": { id: "ciq.card.myprojects", type: "card" },
                    "sap.card": {
                        type: "Table",
                        header: {
                            title: "My Assigned Projects",
                            subTitle: `${aPrj.length} project${aPrj.length === 1 ? "" : "s"}`,
                            icon: { src: "sap-icon://project-definition-triangle" }
                        },
                        content: {
                            data: { json: aPrj.slice(0, 8).map(p => ({
                                code: p.projectCode || "—",
                                name: p.name || "—",
                                period: `${p.startDate || ""} → ${p.endDate || ""}`.trim(),
                                status: p.status_code || "—",
                                state: statusState(p.status_code)
                            })) },
                            row: {
                                columns: [
                                    { title: "Code", value: "{code}" },
                                    { title: "Project", value: "{name}" },
                                    { title: "Timeline", value: "{period}" },
                                    { title: "Status", value: "{status}", state: "{state}" }
                                ]
                            }
                        }
                    }
                });

                this.byId("cardMyTimesheets")?.setManifest({
                    "sap.app": { id: "ciq.card.mytimesheets", type: "card" },
                    "sap.card": {
                        type: "Table",
                        header: {
                            title: "My Recent Timesheets",
                            subTitle: `${aTsH.length} record${aTsH.length === 1 ? "" : "s"}`,
                            icon: { src: "sap-icon://timesheet" }
                        },
                        content: {
                            data: { json: aTsH.slice(0, 8).map(h => ({
                                num: h.timesheetNumber || "—",
                                billingType: h.billingType || "—",
                                period: h.week || h.month || "—",
                                status: h.status_code || "—",
                                state: statusState(h.status_code)
                            })) },
                            row: {
                                columns: [
                                    { title: "Timesheet", value: "{num}" },
                                    { title: "Type", value: "{billingType}" },
                                    { title: "Period", value: "{period}" },
                                    { title: "Status", value: "{status}", state: "{state}" }
                                ]
                            }
                        }
                    }
                });
            } catch {
                // Non-blocking dashboard load
            }
        },

        async loadDashboardData() {
            const oHeaders = this.getAuthHeaders();
            try {
                const [rDash, rCC, rVC, rPrj, rCon, rInv, rTsH] = await Promise.all([
                    fetch("/odata/v4/analytics/DashboardOverview", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v4/contracts/CustomerContracts?$top=100", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v4/contracts/VendorContracts?$top=100", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v4/master-data/Projects?$top=6", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v4/master-data/Consultants?$top=6", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v4/billing/CustomerInvoices?$top=100", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v4/billing/TimesheetHeaders?$top=100&$filter=status_code eq 'SUBMITTED'", { headers: oHeaders }).then(r => r.json()).catch(() => ({}))
                ]);

                const oKpi = (rDash?.value || [])[0] || {};
                const aCC = rCC?.value || [];
                const aVC = rVC?.value || [];
                const aPrj = rPrj?.value || [];
                const aCon = rCon?.value || [];
                const aInv = rInv?.value || [];
                const aPendingTs = rTsH?.value || [];

                // Action Needed: Expiring within 60 days, Overdue Invoices, Pending Approvals
                const oNow = new Date();
                const oIn60 = new Date(oNow.getTime() + 60 * 24 * 60 * 60 * 1000);
                const sToday = oNow.toISOString().slice(0, 10);
                const aExpiring = [
                    ...aCC.map(c => ({ num: c.contractNumber || "—", type: "Customer", endDate: c.endDate, status: c.status_code })),
                    ...aVC.map(c => ({ num: c.contractNumber || "—", type: "Vendor", endDate: c.endDate, status: c.status_code }))
                ].filter(c => {
                    if (!c.endDate || ["TERMINATED", "EXPIRED", "CANCELLED"].includes(String(c.status || "").toUpperCase())) return false;
                    const d = new Date(c.endDate);
                    return d >= oNow && d <= oIn60;
                }).sort((a, b) => String(a.endDate).localeCompare(String(b.endDate)));

                const aOverdue = aInv.filter(i => {
                    const st = String(i.status_code || "").toUpperCase();
                    if (st === "OVERDUE") return true;
                    if (["PAID", "CANCELLED", "DRAFT"].includes(st)) return false;
                    return i.dueDate && String(i.dueDate) < sToday;
                });

                const aPendingApprovals = [
                    ...aCC.filter(c => ["PENDING_APPROVAL", "SUBMITTED"].includes(String(c.status_code || "").toUpperCase()))
                        .map(c => ({ ref: c.contractNumber || "—", kind: "Customer Contract", status: c.status_code })),
                    ...aVC.filter(c => ["PENDING_APPROVAL", "SUBMITTED"].includes(String(c.status_code || "").toUpperCase()))
                        .map(c => ({ ref: c.contractNumber || "—", kind: "Vendor Contract", status: c.status_code })),
                    ...aPendingTs.map(t => ({ ref: t.timesheetNumber || "—", kind: "Timesheet", status: t.status_code }))
                ];

                this.byId("cardExpiringContracts")?.setManifest({
                    "sap.app": { id: "ciq.card.expiring", type: "card" },
                    "sap.card": {
                        type: "List",
                        header: {
                            title: "Expiring Contracts (60d)",
                            subTitle: `${aExpiring.length} contract${aExpiring.length === 1 ? "" : "s"} ending soon`,
                            icon: { src: "sap-icon://future", backgroundColor: "Accent2" },
                            status: { text: String(aExpiring.length), state: aExpiring.length > 0 ? "Warning" : "Success" }
                        },
                        content: {
                            data: { json: aExpiring.slice(0, 5) },
                            item: {
                                title: "{num}",
                                description: "{type} • Ends {endDate}",
                                info: { value: "{status}", state: "Warning" }
                            }
                        }
                    }
                });

                this.byId("cardOverduePayments")?.setManifest({
                    "sap.app": { id: "ciq.card.overdue", type: "card" },
                    "sap.card": {
                        type: "List",
                        header: {
                            title: "Overdue Payments",
                            subTitle: `${aOverdue.length} invoice${aOverdue.length === 1 ? "" : "s"} past due`,
                            icon: { src: "sap-icon://overdue", backgroundColor: "Accent1" },
                            status: { text: String(aOverdue.length), state: aOverdue.length > 0 ? "Error" : "Success" }
                        },
                        content: {
                            data: {
                                json: aOverdue.slice(0, 5).map(i => ({
                                    num: i.invoiceNumber || "Invoice",
                                    desc: `Due ${i.dueDate || "—"}`,
                                    amt: this._fmtMoney(i.totalAmount)
                                }))
                            },
                            item: {
                                title: "{num}",
                                description: "{desc}",
                                info: { value: "{amt}", state: "Error" }
                            }
                        }
                    }
                });

                this.byId("cardPendingApprovals")?.setManifest({
                    "sap.app": { id: "ciq.card.approvals", type: "card" },
                    "sap.card": {
                        type: "List",
                        header: {
                            title: "Pending Approvals",
                            subTitle: `${aPendingApprovals.length} item${aPendingApprovals.length === 1 ? "" : "s"} waiting`,
                            icon: { src: "sap-icon://task", backgroundColor: "Accent6" },
                            status: { text: String(aPendingApprovals.length), state: aPendingApprovals.length > 0 ? "Information" : "Success" }
                        },
                        content: {
                            data: { json: aPendingApprovals.slice(0, 5) },
                            item: {
                                title: "{ref}",
                                description: "{kind}",
                                info: { value: "{status}", state: "Warning" }
                            }
                        }
                    }
                });

                const oDash = this.getView().getModel("dashboardModel");
                oDash.setProperty("/totalCustomerValue", this._fmtMoney(oKpi.totalCustomerValue));
                oDash.setProperty("/totalVendorLimit", this._fmtMoney(oKpi.totalVendorLimit));
                oDash.setProperty("/activeProjects", oKpi.activeProjects ?? aPrj.filter(p => p.status_code === "ACTIVE").length);
                oDash.setProperty("/totalProjects", oKpi.totalProjects ?? aPrj.length);
                oDash.setProperty("/totalConsultants", oKpi.totalConsultants ?? aCon.length);
                oDash.setProperty("/totalTimesheetHours", Number(oKpi.totalTimesheetHours || 0).toFixed(1) + " hrs");
                oDash.setProperty("/custContractsSub", `${aCC.length} Contracts →`);
                oDash.setProperty("/vendContractsSub", `${aVC.length} Agreements →`);
                oDash.setProperty("/projectsSub", `${oKpi.totalProjects ?? aPrj.length} Total Projects →`);

                // 1. Live Analytical Donut Card — Contract Lifecycle
                const counts = {};
                for (const c of aCC) {
                    const k = c.status_code || "OTHER";
                    counts[k] = (counts[k] || 0) + 1;
                }
                const aDonut = Object.entries(counts).map(([Status, Count]) => ({ Status, Count }));
                this.byId("cardContractsChart")?.setManifest({
                    "sap.app": { id: "ciq.card.contractschart", type: "card" },
                    "sap.card": {
                        type: "Analytical",
                        header: {
                            type: "Numeric",
                            title: "Contract Lifecycle Breakdown",
                            subTitle: "Live status distribution",
                            unitOfMeasurement: "Contracts",
                            mainIndicator: { number: String(aCC.length), unit: "Total", state: "Good" },
                            status: { text: "Live", state: "Success" }
                        },
                        content: {
                            chartType: "Donut",
                            legend: { visible: true, position: "Bottom", alignment: "Center" },
                            plotArea: { dataLabel: { visible: true, showTotal: true } },
                            title: { text: "Customer Contracts by Status", visible: false },
                            measureAxis: "size",
                            dimensionAxis: "color",
                            data: { json: aDonut },
                            dimensions: [{ label: "Status", value: "{Status}" }],
                            measures: [{ label: "Count", value: "{Count}" }],
                            feeds: [
                                { uid: "size", type: "Measure", values: ["Count"] },
                                { uid: "color", type: "Dimension", values: ["Status"] }
                            ]
                        }
                    }
                });

                // 2. Live Analytical Column Integration Card — AR vs AP vs Net Margin
                const nAR = Number(oKpi.totalCustomerInvoices || 0);
                const nAP = Number(oKpi.totalVendorInvoices || 0);
                const nSpread = nAR - nAP;
                this.byId("cardFinancialsChart")?.setManifest({
                    "sap.app": { id: "ciq.card.financialschart", type: "card" },
                    "sap.card": {
                        type: "Analytical",
                        header: {
                            type: "Numeric",
                            title: "Financial Cash Flow (AR vs AP)",
                            subtitle: "Invoiced revenue vs supplier costs",
                            unitOfMeasurement: "INR",
                            mainIndicator: { number: this._fmtMoney(nSpread), unit: "Net", state: nSpread >= 0 ? "Good" : "Error" },
                            status: { text: "Live", state: nSpread >= 0 ? "Success" : "Error" }
                        },
                        content: {
                            chartType: "column",
                            chartProperties: {
                                legendGroup: { position: "bottom", alignment: "center" },
                                plotArea: { dataLabel: { visible: true } },
                                categoryAxis: { title: { visible: false } },
                                valueAxis: { title: { visible: false } },
                                title: { text: "AR vs AP (INR)", visible: false }
                            },
                            data: {
                                json: {
                                    list: [
                                        { Category: "Customer AR", Amount: nAR },
                                        { Category: "Vendor AP", Amount: nAP },
                                        { Category: "Net Margin", Amount: nSpread }
                                    ]
                                },
                                path: "/list"
                            },
                            dimensions: [{ name: "Category", value: "{Category}" }],
                            measures: [{ name: "Amount", value: "{Amount}" }],
                            feeds: [
                                { type: "Dimension", uid: "categoryAxis", values: ["Category"] },
                                { type: "Measure", uid: "valueAxis", values: ["Amount"] }
                            ]
                        }
                    }
                });

                // 3. Table Integration Card — Customer Contracts Portfolio
                this.byId("cardCustContracts")?.setManifest({
                    "sap.app": { id: "ciq.card.contracts", type: "card" },
                    "sap.card": {
                        type: "Table",
                        header: {
                            title: "Customer Contracts Portfolio",
                            subTitle: "Recent revenue agreements",
                            icon: { src: "sap-icon://customer-and-contacts", backgroundColor: "Accent6" },
                            status: { text: `${aCC.length} total`, state: "Information" }
                        },
                        content: {
                            data: {
                                json: aCC.slice(0, 6).map(c => ({
                                    contractNumber: c.contractNumber || "—",
                                    totalValue: this._fmtMoney(c.totalValue),
                                    status: c.status_code || "DRAFT",
                                    state: statusState(c.status_code)
                                }))
                            },
                            row: {
                                columns: [
                                    { title: "Contract", value: "{contractNumber}" },
                                    { title: "Value", value: "{totalValue}", state: "Success" },
                                    { title: "Status", value: "{status}", state: "{state}" }
                                ]
                            }
                        }
                    }
                });

                // 4. List Integration Card — Projects
                this.byId("cardProjects")?.setManifest({
                    "sap.app": { id: "ciq.card.projects", type: "card" },
                    "sap.card": {
                        type: "List",
                        header: {
                            title: "Projects Delivery",
                            subTitle: "Active & planned engagements",
                            icon: { src: "sap-icon://project-definition-triangle", backgroundColor: "Accent8" },
                            status: { text: "Live", state: "Success" }
                        },
                        content: {
                            data: {
                                json: aPrj.map(p => ({
                                    name: p.name,
                                    code: p.projectCode || "—",
                                    status: p.status_code || "PLANNING",
                                    state: statusState(p.status_code)
                                }))
                            },
                            item: {
                                icon: { src: "sap-icon://activity-items", shape: "Circle" },
                                title: "{name}",
                                description: "Code: {code}",
                                info: { value: "{status}", state: "{state}" }
                            }
                        }
                    }
                });

                // 5. List Integration Card — Consultants Workforce
                this.byId("cardConsultants")?.setManifest({
                    "sap.app": { id: "ciq.card.consultants", type: "card" },
                    "sap.card": {
                        type: "List",
                        header: {
                            title: "Consultants Workforce",
                            subTitle: "Staffing & billing models",
                            icon: { src: "sap-icon://employee", backgroundColor: "Accent1" },
                            status: { text: `${oKpi.totalConsultants ?? aCon.length} people`, state: "Information" }
                        },
                        content: {
                            data: {
                                json: aCon.map(c => ({
                                    fullName: c.fullName || `${c.firstName || ""} ${c.lastName || ""}`.trim(),
                                    designation: c.designation || c.email || "",
                                    status: c.status_code || c.billingType || "ACTIVE",
                                    state: statusState(c.status_code)
                                }))
                            },
                            item: {
                                icon: { src: "sap-icon://person-placeholder", shape: "Circle" },
                                title: "{fullName}",
                                description: "{designation}",
                                info: { value: "{status}", state: "{state}" }
                            }
                        }
                    }
                });

                // 6. List Integration Card — AR Customer Invoices
                this.byId("cardInvoices")?.setManifest({
                    "sap.app": { id: "ciq.card.invoices", type: "card" },
                    "sap.card": {
                        type: "List",
                        header: {
                            title: "Recent Customer Invoices (AR)",
                            subTitle: "Billed revenue & due dates",
                            icon: { src: "sap-icon://money-bills", backgroundColor: "Accent7" },
                            status: { text: this._fmtMoney(nAR), state: "Success" }
                        },
                        content: {
                            data: {
                                json: aInv.slice(0, 6).map(i => ({
                                    title: i.invoiceNumber || "Invoice",
                                    desc: `Due: ${i.dueDate || "—"}`,
                                    info: this._fmtMoney(i.totalAmount),
                                    state: statusState(i.status_code)
                                }))
                            },
                            item: {
                                icon: { src: "sap-icon://receipt", shape: "Circle" },
                                title: "{title}",
                                description: "{desc}",
                                info: { value: "{info}", state: "{state}" }
                            }
                        }
                    }
                });
            } catch (err) {
                console.error("Error loading dashboard data:", err);
            }
        }
    });
});
