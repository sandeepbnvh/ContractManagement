sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/ui/export/Spreadsheet",
    "sap/m/MessageToast"
], function (BaseController, JSONModel, Spreadsheet, MessageToast) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.Reports", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            this.getView().setModel(new JSONModel({
                contractSpread: "$0.00",
                invoicedMargin: "$0.00",
                unbilledHours: "0.0",
                contracts: [],
                timesheets: []
            }), "reportsModel");

            this.getRouter().getRoute("Reports").attachPatternMatched(this.loadReports, this);
        },

        async loadReports() {
            const oHeaders = this.getAuthHeaders();
            this.getView().setBusy(true);
            try {
                const [rDash, rCont, rTs] = await Promise.all([
                    fetch("/odata/v2/analytics/DashboardOverview?$format=json", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v2/contracts/CustomerContracts?$top=100&$format=json", { headers: oHeaders }).then(r => r.json()).catch(() => ({})),
                    fetch("/odata/v2/billing/Timesheets?$top=100&$format=json", { headers: oHeaders }).then(r => r.json()).catch(() => ({}))
                ]);

                const oKpi = (rDash?.d?.results || rDash?.value || [])[0] || {};
                const aContracts = rCont?.d?.results || rCont?.value || [];
                const aTimesheets = rTs?.d?.results || rTs?.value || [];

                const nSpread = Number(oKpi.totalCustomerValue || 0) - Number(oKpi.totalVendorLimit || 0);
                const nMargin = Number(oKpi.totalCustomerInvoices || 0) - Number(oKpi.totalVendorInvoices || 0);
                const nUnbilled = aTimesheets
                    .filter(t => t.status_code === "APPROVED" && !t.customerInvoiceItem_ID)
                    .reduce((s, t) => s + Number(t.hoursWorked || 0), 0);

                this.getView().getModel("reportsModel").setData({
                    contractSpread: "$" + nSpread.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                    invoicedMargin: "$" + nMargin.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                    unbilledHours: nUnbilled.toFixed(1),
                    contracts: aContracts,
                    timesheets: aTimesheets
                });
            } finally {
                this.getView().setBusy(false);
            }
        },

        onPrint() {
            window.print();
        },

        onContractRowPress(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("reportsModel");
            const sId = oCtx && oCtx.getProperty("ID");
            if (sId) {
                this.getRouter().navTo("CustomerContractsObjectPage", { key: sId });
            }
        },

        onExportContracts() {
            const aData = this.getView().getModel("reportsModel").getProperty("/contracts") || [];
            const oSheet = new Spreadsheet({
                workbook: {
                    columns: [
                        { label: "Contract #", property: "contractNumber" },
                        { label: "Description", property: "description" },
                        { label: "Start Date", property: "startDate" },
                        { label: "End Date", property: "endDate" },
                        { label: "Total Value", property: "totalValue", type: "Number" },
                        { label: "Currency", property: "currency_code" },
                        { label: "Status", property: "status_code" }
                    ]
                },
                dataSource: aData,
                fileName: "Customer_Contracts_Report.xlsx"
            });
            oSheet.build().then(() => MessageToast.show("Contracts Excel exported.")).finally(() => oSheet.destroy());
        },

        onExportTimesheets() {
            const aData = this.getView().getModel("reportsModel").getProperty("/timesheets") || [];
            const oSheet = new Spreadsheet({
                workbook: {
                    columns: [
                        { label: "Date", property: "date" },
                        { label: "Hours Worked", property: "hoursWorked", type: "Number" },
                        { label: "Task Details", property: "taskDetails" },
                        { label: "Status", property: "status_code" }
                    ]
                },
                dataSource: aData,
                fileName: "Timesheets_Report.xlsx"
            });
            oSheet.build().then(() => MessageToast.show("Timesheets Excel exported.")).finally(() => oSheet.destroy());
        }
    });
});
