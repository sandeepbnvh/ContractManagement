sap.ui.define([
    "./BaseController"
], function (BaseController) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.dashboard", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            // Auto slide the carousel banner every 5 seconds
            setInterval(() => {
                const oCarousel = this.byId("idCarousal");
                if (oCarousel) {
                    oCarousel.next();
                }
            }, 5000);
        }
    });
});
