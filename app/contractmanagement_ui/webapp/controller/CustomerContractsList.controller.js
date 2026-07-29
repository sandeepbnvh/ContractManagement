sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.CustomerContractsList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/CustomerContracts", "CustomerContractsObjectPage", "customerContractsTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("customerContractsTable");
        }
    });
});
