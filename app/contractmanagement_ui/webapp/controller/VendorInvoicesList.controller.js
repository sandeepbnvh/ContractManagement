sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.VendorInvoicesList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/VendorInvoices", "VendorInvoicesObjectPage", "vendorInvoicesTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("vendorInvoicesTable");
        }
    });
});
