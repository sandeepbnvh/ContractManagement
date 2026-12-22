sap.ui.define(["./BaseController", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.BusinessPartnersList", {
        onInit() {
            const oModel = this.getOwnerComponent().getModel("masterModel");
            if (oModel) this.getView().setModel(oModel);
        },
        onRowPress(oEvent) {
            const oRow = oEvent.getParameter("row");
            const oCtx = (oRow && oRow.getBindingContext()) || (oEvent.getParameter("listItem") && oEvent.getParameter("listItem").getBindingContext()) || oEvent.getSource().getBindingContext();
            const oObj = oCtx && oCtx.getObject();
            if (oObj && oObj.ID) this.getRouter().navTo("BusinessPartnersObjectPage", { key: oObj.ID });
        },
        onCreatePress() {
            this.getRouter().navTo("BusinessPartnersObjectPage", { key: "new" });
        },
        onDeleteSelected() {
            this.onDeleteSelectedRows("bpSmartTable", "master-data", "BusinessPartners");
        }
    });
});
