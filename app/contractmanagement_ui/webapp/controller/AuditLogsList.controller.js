sap.ui.define(["./BaseController"], function (BaseController) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.AuditLogsList", {
        onInit() {
            const oModel = this.getOwnerComponent().getModel("analyticsModel");
            if (oModel) this.getView().setModel(oModel);
        }
    });
});
