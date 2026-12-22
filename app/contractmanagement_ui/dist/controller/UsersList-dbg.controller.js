sap.ui.define(["./BaseController"], function (BaseController) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.UsersList", {
        onInit() {
            const oModel = this.getOwnerComponent().getModel("authModel");
            if (oModel) this.getView().setModel(oModel);
        },
        onCreatePress() {
            this.getRouter().navTo("UsersObjectPage", { key: "new" });
        },
        onRowPress(oEvent) {
            const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
            const oObj = oItem && oItem.getBindingContext() && oItem.getBindingContext().getObject();
            if (oObj && oObj.ID) this.getRouter().navTo("UsersObjectPage", { key: oObj.ID });
        }
    });
});
