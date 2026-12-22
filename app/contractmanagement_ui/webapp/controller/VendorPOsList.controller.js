sap.ui.define(["./BaseController"], function (BaseController) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.VendorPOsList", {
        onCreatePress() {
            this.getRouter().navTo("VendorPOsObjectPage", { key: "new" });
        },
        onRowPress(oEvent) {
            const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
            const oObj = oItem && oItem.getBindingContext() && oItem.getBindingContext().getObject();
            if (oObj && oObj.ID) this.getRouter().navTo("VendorPOsObjectPage", { key: oObj.ID });
        }
    });
});
