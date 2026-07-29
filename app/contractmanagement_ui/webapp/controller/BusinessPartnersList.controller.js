sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.BusinessPartnersList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/BusinessPartners", "BusinessPartnersObjectPage", "businessPartnersTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("businessPartnersTable");
        }
    });
});
