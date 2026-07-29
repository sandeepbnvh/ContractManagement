sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.CustomerPOsList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/CustomerPOs", "CustomerPOsObjectPage", "customerPOsTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("customerPOsTable");
        }
    });
});
