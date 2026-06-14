sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/ui/Device"
], function (BaseController, JSONModel, Device) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.App", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            // Register to match App routing for authentication checks
            this.getRouter().getRoute("dashboard").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("ConsultantsList").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("ConsultantsObjectPage").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("BusinessPartnersList").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("BusinessPartnersObjectPage").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("ProjectsList").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("ProjectsObjectPage").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("TimesheetsList").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("TimesheetsObjectPage").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("CustomerContractsList").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("CustomerContractsObjectPage").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("VendorContractsList").attachPatternMatched(this._onAppMatched, this);
            this.getRouter().getRoute("VendorContractsObjectPage").attachPatternMatched(this._onAppMatched, this);
        },

        _onAppMatched() {
            // Authenticate state on load
            const oUser = this.getUsrData();
            if (!oUser || !oUser.username) {
                this.logout();
                return;
            }

            // Sync with userModel
            const oUserModel = this.getOwnerComponent().getModel("userModel");
            if (oUserModel) {
                oUserModel.setData(oUser);
            }
        },

        onSideNavButtonPress() {
            const oToolPage = this.byId("toolPage");
            const bSideExpanded = oToolPage.getSideExpanded();
            oToolPage.setSideExpanded(!bSideExpanded);
        },

        onItemSelect(oEvent) {
            const oItem = oEvent.getParameter("item");
            const sKey = oItem.getKey();

            if (sKey === "home") {
                this.getRouter().navTo("dashboard");
            } else if (sKey === "consultants") {
                this.getRouter().navTo("ConsultantsList");
            } else if (sKey === "businesspartners") {
                this.getRouter().navTo("BusinessPartnersList");
            } else if (sKey === "projects") {
                this.getRouter().navTo("ProjectsList");
            } else if (sKey === "timesheets") {
                this.getRouter().navTo("TimesheetsList");
            } else if (sKey === "customercontracts") {
                this.getRouter().navTo("CustomerContractsList");
            } else if (sKey === "vendorcontracts") {
                this.getRouter().navTo("VendorContractsList");
            } else if (sKey === "logout") {
                this.logout();
            }
        },

        onLogoutPress() {
            this.logout();
        }
    });
});