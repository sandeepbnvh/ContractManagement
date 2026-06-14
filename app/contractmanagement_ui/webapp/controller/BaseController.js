sap.ui.define([
    "sap/fe/core/PageController",
    "sap/ui/core/routing/History",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/ui/core/Messaging"
], function (PageController, History, MessageBox, MessageToast, Messaging) {
    "use strict";

    return PageController.extend("contractmanagementui.controller.BaseController", {
        onInit() {

            PageController.prototype.onInit.apply(this, arguments);

            if (Messaging) {
                Messaging.registerObject(this.getView(), true);
            }
        },
        /**
         * Helper method for getting the router.
         * @public
         * @returns {sap.ui.core.routing.Router} the router for this component
         */
        getRouter() {
            return this.getAppComponent().getRouter();
        },

        /**
         * Helper method for getting a model.
         * @public
         * @param {string} [sName] the model name
         * @returns {sap.ui.model.Model} the model instance
         */
        getModel(sName) {
            return this.getView().getModel(sName);
        },

        /**
         * Helper method for setting a model.
         * @public
         * @param {sap.ui.model.Model} oModel the model instance
         * @param {string} [sName] the model name
         * @returns {sap.ui.core.mvc.View} the view instance
         */
        setModel(oModel, sName) {
            return this.getView().setModel(oModel, sName);
        },

        /**
         * Getter for the resource bundle.
         * @public
         * @returns {sap.ui.model.resource.ResourceModel} the resourceModel of the component
         */
        getResourceBundle() {
            return this.getOwnerComponent().getModel("i18n").getResourceBundle();
        },

        /**
         * Retrieve user information from localStorage.
         * @public
         * @returns {object|null} Logged-in user information or null
         */
        getUsrData() {
            const sUser = localStorage.getItem("user_info");
            if (sUser) {
                try {
                    return JSON.parse(sUser);
                } catch (e) {
                    return null;
                }
            }
            return null;
        },

        /**
         * Universal logout method. Clears localStorage, token cookie, and routes to login screen.
         * @public
         */
        logout() {
            localStorage.removeItem("jwt_token");
            localStorage.removeItem("user_info");
            document.cookie = "jwt_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";

            MessageToast.show("Logged out successfully.");
            this.getRouter().navTo("Login");
        },

        /**
         * Get the message model.
         * @public
         * @returns {sap.ui.model.Model} The message model
         */
        getMessageModel() {
            return Messaging.getMessageModel();
        },

        /**
         * Clear all messages from the MessageManager.
         * @public
         */
        clearMessages() {
            Messaging.removeAllMessages();
        }
    });
});
