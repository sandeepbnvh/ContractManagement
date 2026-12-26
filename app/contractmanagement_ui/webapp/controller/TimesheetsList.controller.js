sap.ui.define(["./BaseController"], function (BaseController) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.TimesheetsList", {
        onInit() {
            const oModel = this.getOwnerComponent().getModel("billingModel");
            if (oModel) this.getView().setModel(oModel);
        },
        onCreatePress() {
            this.getRouter().navTo("TimesheetsObjectPage", { key: "new" });
        },
        onRowPress(oEvent) {
            const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
            const oObj = oItem && oItem.getBindingContext() && oItem.getBindingContext().getObject();
            if (oObj && oObj.ID) this.getRouter().navTo("TimesheetsObjectPage", { key: oObj.ID });
        },
        onDeleteSelected() {
            this.onDeleteSelectedRows("smartTableTimesheets");
        }
    });
});
