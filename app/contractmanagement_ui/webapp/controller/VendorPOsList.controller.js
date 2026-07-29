sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.VendorPOsList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/VendorPOs", "VendorPOsObjectPage", "vendorPOsTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("vendorPOsTable");
        }
    });
});
