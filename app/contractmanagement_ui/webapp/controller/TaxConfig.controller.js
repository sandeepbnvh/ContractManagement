sap.ui.define(["./BaseController"], function (BaseController) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.TaxConfig", {
        onInit() {
            const oModel = this.getOwnerComponent().getModel("billingModel");
            if (oModel) {
                this.getView().setModel(oModel);
            }
        }
    });
});
