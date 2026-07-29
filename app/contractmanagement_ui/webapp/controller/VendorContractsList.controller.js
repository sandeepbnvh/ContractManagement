sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.VendorContractsList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/VendorContracts", "VendorContractsObjectPage", "vendorContractsTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("vendorContractsTable");
        }
    });
});
