sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.UsersList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/Users", "UsersObjectPage", "usersTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("usersTable");
        }
    });
});
