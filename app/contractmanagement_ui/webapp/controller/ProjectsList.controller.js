sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.ProjectsList", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
        },

        onPressCreate() {
            this.createEntityDocument("/Projects", "ProjectsObjectPage", "projectsTable");
        },

        onPressDelete() {
            this.deleteSelectedDocument("projectsTable");
        }
    });
});
