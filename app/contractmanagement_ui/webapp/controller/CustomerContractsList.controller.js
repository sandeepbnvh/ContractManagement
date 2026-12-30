sap.ui.define(["./BaseController", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.CustomerContractsList", {
        onBeforeRebindTable(oEvent) {
            const mBindingParams = oEvent.getParameter("bindingParams");
            mBindingParams.parameters = mBindingParams.parameters || {};
            mBindingParams.parameters.expand = "customer,project,status";
        },
        onCreatePress() {
            this.getRouter().navTo("CustomerContractsObjectPage", { key: "new" });
        },
        onRowPress(oEvent) {
            const oRow = oEvent.getParameter("row");
            const oCtx = (oRow && oRow.getBindingContext()) || (oEvent.getParameter("listItem") && oEvent.getParameter("listItem").getBindingContext()) || oEvent.getSource().getBindingContext();
            const oObj = oCtx && oCtx.getObject();
            if (oObj && oObj.ID) this.getRouter().navTo("CustomerContractsObjectPage", { key: oObj.ID });
        },
        onDeleteSelected() {
            this.onDeleteSelectedRows("ccSmartTable", "contracts", "CustomerContracts");
        }
    });
});
