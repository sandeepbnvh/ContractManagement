sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel"
], function (BaseController, JSONModel) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.dashboard", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            const oDashboardModel = new JSONModel({
                totalProjects: 0,
                activeProjects: 0,
                totalConsultants: 0,
                totalCustomerValue: "$0.00",
                totalVendorLimit: "$0.00",
                totalCustomerInvoices: "$0.00",
                totalVendorInvoices: "$0.00",
                totalTimesheetHours: "0.0"
            });
            this.getView().setModel(oDashboardModel, "dashboardModel");

            this.getRouter().getRoute("dashboard").attachPatternMatched(this._onDashboardMatched, this);
        },

        _onDashboardMatched() {
            this.loadDashboardData();
        },

        async loadDashboardData() {
            const oModel = this.getOwnerComponent().getModel();
            if (!oModel) return;

            try {
                const oListBinding = oModel.bindList("/DashboardOverview");
                const aContexts = await oListBinding.requestContexts(0, 1);
                if (aContexts && aContexts.length > 0) {
                    const oData = aContexts[0].getObject();
                    this.getView().getModel("dashboardModel").setData({
                        totalProjects: oData.totalProjects || 0,
                        activeProjects: oData.activeProjects || 0,
                        totalConsultants: oData.totalConsultants || 0,
                        totalCustomerValue: "$" + this._formatCurrency(oData.totalCustomerValue),
                        totalVendorLimit: "$" + this._formatCurrency(oData.totalVendorLimit),
                        totalCustomerInvoices: "$" + this._formatCurrency(oData.totalCustomerInvoices),
                        totalVendorInvoices: "$" + this._formatCurrency(oData.totalVendorInvoices),
                        totalTimesheetHours: (oData.totalTimesheetHours || 0).toFixed(1)
                    });
                }
            } catch (err) {
                console.error("Error loading dashboard data:", err);
            }
        },

        _formatCurrency(nValue) {
            return (nValue || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
    });
});
