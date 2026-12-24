sap.ui.define(["./BaseController", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.ConsultantsList", {
        onInit() {
            const oModel = this.getOwnerComponent().getModel("masterModel");
            if (oModel) this.getView().setModel(oModel);
            this.hideRateColumnsForConsultant("consSmartTable");
        },
        onCreatePress() {
            this.getRouter().navTo("ConsultantsObjectPage", { key: "new" });
        },
        onRowPress(oEvent) {
            const oRow = oEvent.getParameter("row");
            const oCtx = (oRow && oRow.getBindingContext()) || (oEvent.getParameter("listItem") && oEvent.getParameter("listItem").getBindingContext()) || oEvent.getSource().getBindingContext();
            const oObj = oCtx && oCtx.getObject();
            if (oObj && oObj.ID) this.getRouter().navTo("ConsultantsObjectPage", { key: oObj.ID });
        },
        onDeleteSelected() {
            this.onDeleteSelectedRows("consSmartTable", "master-data", "Consultants");
        }
    });
});
