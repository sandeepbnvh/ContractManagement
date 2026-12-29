sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel"
], function (BaseController, JSONModel) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.Reports", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            const oComp = this.getOwnerComponent();

            // Bind each SmartTable to its dedicated OData V2 service model
            const oPrjTable = this.byId("repProjectsSmartTable");
            if (oPrjTable && oComp.getModel("masterModel")) {
                oPrjTable.setModel(oComp.getModel("masterModel"));
            }
            const oTsTable = this.byId("repTimesheetsSmartTable");
            if (oTsTable && oComp.getModel("billingModel")) {
                oTsTable.setModel(oComp.getModel("billingModel"));
            }
            if (oComp.getModel("billingModel")) {
                this.byId("repArSmartChart")?.setModel(oComp.getModel("billingModel"));
                this.byId("repTimesheetsSmartChart")?.setModel(oComp.getModel("billingModel"));
            }

            this.getView().setModel(new JSONModel({
                isConsultant: false,
                contractSpread: "₹0",
                invoicedMargin: "₹0",
                unbilledHours: "0.0",
                totalHours: "0.0",
                approvedHours: "0.0",
                draftCount: 0,
                contractsCount: 0,
                projectsCount: 0,
                timesheetsCount: 0
            }), "reportsModel");

            this.getRouter().getRoute("Reports").attachPatternMatched(this.loadReports, this);
        },

        _isConsultantRole() {
            const oUsr = this.getUsrData();
            return (oUsr && oUsr.Role ? String(oUsr.Role) : "").toUpperCase() === "CONSULTANT";
        },

        async loadReports() {
            const oHeaders = this.getAuthHeaders();
            const bIsConsultant = this._isConsultantRole();
            const oModel = this.getView().getModel("reportsModel");
            oModel.setProperty("/isConsultant", bIsConsultant);

            // Rebind visible OData V2 SmartTables & SmartCharts
            const oContractsST = this.byId("repContractsSmartTable");
            const oProjectsST = this.byId("repProjectsSmartTable");
            const oTimesheetsST = this.byId("repTimesheetsSmartTable");
            if (!bIsConsultant && oContractsST && oContractsST.rebindTable) oContractsST.rebindTable(true);
            if (bIsConsultant && oProjectsST && oProjectsST.rebindTable) oProjectsST.rebindTable(true);
            if (oTimesheetsST && oTimesheetsST.rebindTable) oTimesheetsST.rebindTable(true);

            if (!bIsConsultant) {
                this.byId("repContractsSmartChart")?.rebindChart?.();
                this.byId("repArSmartChart")?.rebindChart?.();
            }
            this.byId("repTimesheetsSmartChart")?.rebindChart?.();

            this.getView().setBusy(true);
            try {
                if (bIsConsultant) {
                    const [rPrj, rTs] = await Promise.all([
                        fetch("/odata/v2/master-data/Projects?$top=100&$format=json", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                        fetch("/odata/v2/billing/Timesheets?$format=json", { headers: oHeaders }).then(r => r.json()).catch(() => ({}))
                    ]);
                    const aProjects = rPrj?.d?.results || [];
                    const aTimesheets = rTs?.d?.results || [];
                    const nTotalHrs = aTimesheets.reduce((s, t) => s + Number(t.hoursWorked || 0), 0);
                    const nApprovedHrs = aTimesheets
                        .filter(t => t.status_code === "APPROVED")
                        .reduce((s, t) => s + Number(t.hoursWorked || 0), 0);
                    const nDraft = aTimesheets
                        .filter(t => t.status_code === "DRAFT" || t.status_code === "REJECTED").length;

                    oModel.setData({
                        isConsultant: true,
                        contractSpread: "₹0",
                        invoicedMargin: "₹0",
                        unbilledHours: "0.0",
                        totalHours: nTotalHrs.toFixed(1),
                        approvedHours: nApprovedHrs.toFixed(1),
                        draftCount: nDraft,
                        contractsCount: 0,
                        projectsCount: aProjects.length,
                        timesheetsCount: aTimesheets.length
                    });
                    return;
                }

                const [rDash, rCont, rTs] = await Promise.all([
                    fetch("/odata/v2/analytics/DashboardOverview?$format=json", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v2/contracts/CustomerContracts?$top=100&$format=json", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v2/billing/Timesheets?$format=json", { headers: oHeaders }).then(r => r.json()).catch(() => ({}))
                ]);
                const oKpi = (rDash?.d?.results || [])[0] || {};
                const aContracts = rCont?.d?.results || [];
                const aTimesheets = rTs?.d?.results || [];

                const nSpread = Number(oKpi.totalCustomerValue || 0) - Number(oKpi.totalVendorLimit || 0);
                const nMargin = Number(oKpi.totalCustomerInvoices || 0) - Number(oKpi.totalVendorInvoices || 0);
                const nUnbilled = aTimesheets
                    .filter(t => t.status_code === "APPROVED" && !t.customerInvoiceItem_ID)
                    .reduce((s, t) => s + Number(t.hoursWorked || 0), 0);
                const nTotalHrs = aTimesheets.reduce((s, t) => s + Number(t.hoursWorked || 0), 0);

                oModel.setData({
                    isConsultant: false,
                    contractSpread: "₹" + nSpread.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
                    invoicedMargin: "₹" + nMargin.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
                    unbilledHours: nUnbilled.toFixed(1),
                    totalHours: nTotalHrs.toFixed(1),
                    approvedHours: "0.0",
                    draftCount: 0,
                    contractsCount: aContracts.length,
                    projectsCount: 0,
                    timesheetsCount: aTimesheets.length
                });
            } finally {
                this.getView().setBusy(false);
            }
        },

        onPrint() {
            window.print();
        },

        onContractRowPress(oEvent) {
            const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
            const oCtx = oItem && oItem.getBindingContext();
            const sId = oCtx && oCtx.getProperty("ID");
            if (sId) {
                this.getRouter().navTo("CustomerContractsObjectPage", { key: sId });
            }
        },

        onProjectRowPress(oEvent) {
            const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
            const oCtx = oItem && oItem.getBindingContext();
            const sId = oCtx && oCtx.getProperty("ID");
            if (sId) {
                this.getRouter().navTo("ProjectsObjectPage", { key: sId });
            }
        }
    });
});
