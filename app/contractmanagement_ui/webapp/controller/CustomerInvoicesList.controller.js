sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.CustomerInvoicesList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/CustomerInvoices", "CustomerInvoicesObjectPage", "customerInvoicesTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("customerInvoicesTable");
        }
    });
});
