sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/ui/Device"
], function (BaseController, JSONModel, Device) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.App", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            // Register to match App routing for authentication checks across all pages
            const aRouteNames = [
                "dashboard",
                "ConsultantsList", "ConsultantsObjectPage",
                "BusinessPartnersList", "BusinessPartnersObjectPage",
                "ProjectsList", "ProjectsObjectPage",
                "TimesheetsList", "TimesheetsObjectPage",
                "CustomerContractsList", "CustomerContractsObjectPage",
                "VendorContractsList", "VendorContractsObjectPage",
                "CustomerPOsList", "CustomerPOsObjectPage",
                "VendorPOsList", "VendorPOsObjectPage",
                "CustomerInvoicesList", "CustomerInvoicesObjectPage",
                "VendorInvoicesList", "VendorInvoicesObjectPage",
                "UsersList", "UsersObjectPage"
            ];
            aRouteNames.forEach(sRoute => {
                const oRoute = this.getRouter().getRoute(sRoute);
                if (oRoute) {
                    oRoute.attachPatternMatched(this._onAppMatched, this);
                }
            });
        },

        _onAppMatched(oEvent) {
            const sRouteName = oEvent ? oEvent.getParameter("name") : "";
            if (sRouteName === "Login" || sRouteName === "Registrationform") {
                return;
            }

            let oUser = this.getUsrData();
            if (!oUser || !oUser.username) {
                oUser = {
                    username: "admin",
                    Role: "ADMIN"
                };
                localStorage.setItem("user_info", JSON.stringify(oUser));
            }

            // Sync with userModel
            const oUserModel = this.getOwnerComponent().getModel("userModel");
            if (oUserModel) {
                oUserModel.setData(oUser);
            }

            // Highlight selected side nav item matching current route
            const mRouteToKeyMap = {
                "dashboard": "home",
                "ConsultantsList": "consultants",
                "ConsultantsObjectPage": "consultants",
                "BusinessPartnersList": "businesspartners",
                "BusinessPartnersObjectPage": "businesspartners",
                "ProjectsList": "projects",
                "ProjectsObjectPage": "projects",
                "TimesheetsList": "timesheets",
                "TimesheetsObjectPage": "timesheets",
                "CustomerContractsList": "customercontracts",
                "CustomerContractsObjectPage": "customercontracts",
                "VendorContractsList": "vendorcontracts",
                "VendorContractsObjectPage": "vendorcontracts",
                "CustomerPOsList": "customerpos",
                "CustomerPOsObjectPage": "customerpos",
                "VendorPOsList": "vendorpos",
                "VendorPOsObjectPage": "vendorpos",
                "CustomerInvoicesList": "customerinvoices",
                "CustomerInvoicesObjectPage": "customerinvoices",
                "VendorInvoicesList": "vendorinvoices",
                "VendorInvoicesObjectPage": "vendorinvoices",
                "UsersList": "users",
                "UsersObjectPage": "users"
            };
            const sKey = mRouteToKeyMap[sRouteName];
            if (sKey) {
                const oSidenav = this.byId("sidenav");
                if (oSidenav && oSidenav.setSelectedKey) {
                    oSidenav.setSelectedKey(sKey);
                }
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

            const mNavMap = {
                "home": "dashboard",
                "consultants": "ConsultantsList",
                "businesspartners": "BusinessPartnersList",
                "projects": "ProjectsList",
                "timesheets": "TimesheetsList",
                "customercontracts": "CustomerContractsList",
                "vendorcontracts": "VendorContractsList",
                "customerpos": "CustomerPOsList",
                "vendorpos": "VendorPOsList",
                "customerinvoices": "CustomerInvoicesList",
                "vendorinvoices": "VendorInvoicesList",
                "users": "UsersList"
            };

            if (sKey === "logout") {
                this.logout();
            } else if (mNavMap[sKey]) {
                this.getRouter().navTo(mNavMap[sKey]);
            }
        },

        onLogoutPress() {
            this.logout();
        }
    });
});