sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.TimesheetsList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/TimesheetHeaders", "TimesheetsObjectPage", "timesheetsTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("timesheetsTable");
        }
    });
});
