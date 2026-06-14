sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.CustomerContractsList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.editFlow.createDocument(this.getModel().bindList("/CustomerContracts"), {
                creationMode: "NewPage"
            });
        }
    });
});
