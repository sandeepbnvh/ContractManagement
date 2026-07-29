sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.ConsultantsList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/Consultants", "ConsultantsObjectPage", "consultantsTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("consultantsTable");
        }
    });
});
