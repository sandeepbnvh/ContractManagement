sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/ui/core/Fragment",
    "sap/ui/core/Theming",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], function (BaseController, JSONModel, Fragment, Theming, MessageBox, MessageToast) {
    "use strict";

    function computeInitials(sName) {
        const parts = String(sName || "U").trim().split(/\s+/).filter(Boolean);
        if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
        return parts[0].slice(0, 2).toUpperCase();
    }

    return BaseController.extend("contractmanagementui.controller.App", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            const sSavedTheme = localStorage.getItem("app_theme") || "system";
            this.getView().setModel(new JSONModel({ authenticated: false, sideExpanded: true, theme: sSavedTheme }), "uiModel");
            this._applyTheme(sSavedTheme);
            if (window.matchMedia) {
                this._oDarkQuery = window.matchMedia("(prefers-color-scheme: dark)");
                this._fnSystemThemeListener = () => {
                    if ((localStorage.getItem("app_theme") || "system") === "system") {
                        this._applyTheme("system");
                    }
                };
                if (this._oDarkQuery.addEventListener) {
                    this._oDarkQuery.addEventListener("change", this._fnSystemThemeListener);
                }
            }
            const oRouter = this.getRouter();
            if (oRouter) {
                oRouter.attachRouteMatched(this._onAppMatched, this);
            }
        },

        _applyTheme(sPref) {
            const bDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
            const mThemes = {
                system: bDark ? "sap_horizon_dark" : "sap_horizon",
                light: "sap_horizon",
                dark: "sap_horizon_dark"
            };
            const sTarget = mThemes[sPref] || mThemes.system;
            Theming.setTheme(sTarget);
        },

        onThemeChange(oEvent) {
            const sPref = oEvent.getParameter("selectedItem").getKey();
            localStorage.setItem("app_theme", sPref);
            this.getView().getModel("uiModel").setProperty("/theme", sPref);
            this._applyTheme(sPref);
            MessageToast.show(`Theme changed to ${oEvent.getParameter("selectedItem").getText()}.`);
        },

        _onAppMatched(oEvent) {
            const sRouteName = oEvent ? oEvent.getParameter("name") : "";
            const oUiModel = this.getView().getModel("uiModel");
            if (sRouteName === "Login" || sRouteName === "SetPassword" || sRouteName === "ResetPassword") {
                if (oUiModel) oUiModel.setProperty("/authenticated", false);
                this._sLoadedProfileFor = null;
                return;
            }

            const sToken = localStorage.getItem("jwt_token");
            const oUser = this.getUsrData();
            if (!sToken || !oUser || !oUser.username) {
                if (oUiModel) oUiModel.setProperty("/authenticated", false);
                this.getRouter().navTo("Login");
                return;
            }

            if (oUiModel) oUiModel.setProperty("/authenticated", true);

            const oUserModel = this.getOwnerComponent().getModel("userModel");
            if (oUserModel) {
                const sCachedPic = localStorage.getItem(`profile_pic_${oUser.username}`) || "";
                const sExistingFullName = (this._sLoadedProfileFor === oUser.username && oUserModel.getProperty("/fullName")) || "";
                const sExistingEmail = (this._sLoadedProfileFor === oUser.username && oUserModel.getProperty("/email")) || "";
                const sDisplayName = sExistingFullName || oUser.fullName || oUser.username;
                oUserModel.setData(Object.assign({}, oUser, {
                    fullName: sDisplayName,
                    email: sExistingEmail || oUser.email || "",
                    initials: computeInitials(sDisplayName),
                    profilePicUrl: sCachedPic
                }));
            }

            if (this._sLoadedProfileFor !== oUser.username) {
                this._sLoadedProfileFor = oUser.username;
                this._loadUserProfile(oUser.username);
            }

            // Highlight selected side nav item matching current route
            const mRouteToKeyMap = {
                "dashboard": "home",
                "AiCopilot": "aicopilot",
                "Reports": "reports",
                "AuditLogsList": "auditlogs",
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
                "UsersObjectPage": "users",
                "TaxConfig": "taxconfig"
            };
            const sKey = mRouteToKeyMap[sRouteName];
            if (sKey) {
                const oSidenav = this.byId("sidenav");
                if (oSidenav && oSidenav.setSelectedKey) {
                    oSidenav.setSelectedKey(sKey);
                }
            }
        },

        async _loadUserProfile(sUsername) {
            const oUserModel = this.getOwnerComponent().getModel("userModel");
            if (!oUserModel) return;
            try {
                const sEscapedUser = String(sUsername || "").replace(/'/g, "''");
                const sFilter = encodeURIComponent(`username eq '${sEscapedUser}'`);
                const oRes = await fetch(`/odata/v4/auth/Users?$filter=${sFilter}&$select=ID,username,firstName,lastName,companyName,email,userType_code,profilePicMimeType,profilePicFileName&$top=1`, {
                    headers: this.getAuthHeaders()
                });
                if (!oRes.ok) return;
                const oData = await oRes.json();
                const oRec = oData?.value?.[0];
                if (!oRec) return;

                const sUserNames = [oRec.firstName, oRec.lastName].filter(Boolean).join(" ").trim();
                const sFullName = sUserNames || oRec.companyName || oRec.username;
                oUserModel.setProperty("/userId", oRec.ID);
                oUserModel.setProperty("/email", oRec.email || "");
                oUserModel.setProperty("/fullName", sFullName);
                oUserModel.setProperty("/initials", computeInitials(sFullName));
                try {
                    const oStored = JSON.parse(localStorage.getItem("user_info") || "{}");
                    if (oStored && oStored.username === sUsername) {
                        oStored.fullName = sFullName;
                        localStorage.setItem("user_info", JSON.stringify(oStored));
                    }
                } catch {}

                if (oRec.profilePicMimeType) {
                    const oPicRes = await fetch(`/odata/v4/auth/Users(${oRec.ID})/profilePic`, {
                        headers: this.getAuthHeaders(false)
                    });
                    if (oPicRes.ok) {
                        const oBlob = await oPicRes.blob();
                        if (oBlob.size > 0) {
                            const oReader = new FileReader();
                            oReader.onload = (e) => {
                                const sDataUrl = e.target.result || "";
                                oUserModel.setProperty("/profilePicUrl", sDataUrl);
                                try { localStorage.setItem(`profile_pic_${sUsername}`, sDataUrl); } catch {}
                            };
                            oReader.readAsDataURL(oBlob);
                        }
                    }
                }
            } catch {
                // Non-blocking profile enhancement
            }
        },

        async onUserMenuPress(oEvent) {
            const oSource = oEvent.getSource();
            if (!this._pUserPopover) {
                this._pUserPopover = Fragment.load({
                    id: this.getView().getId(),
                    name: "contractmanagementui.view.fragment.UserProfilePopover",
                    controller: this
                }).then((oPopover) => {
                    this.getView().addDependent(oPopover);
                    return oPopover;
                });
            }
            const oPopover = await this._pUserPopover;
            if (oPopover.isOpen()) {
                oPopover.close();
            } else {
                oPopover.openBy(oSource);
            }
        },

        onUploadProfilePic(oEvent) {
            const oFile = oEvent.getParameter("files") && oEvent.getParameter("files")[0];
            if (!oFile) return;
            if (oFile.size > 3 * 1024 * 1024) {
                MessageBox.error("Profile picture must be smaller than 3 MB.");
                return;
            }
            const oUserModel = this.getOwnerComponent().getModel("userModel");
            const sUserId = oUserModel && oUserModel.getProperty("/userId");
            const sUsername = oUserModel && oUserModel.getProperty("/username");
            if (!sUserId) {
                MessageBox.error("Could not resolve user record. Please try again after refreshing.");
                return;
            }

            const oReader = new FileReader();
            oReader.onload = async (e) => {
                const sDataUrl = e.target.result || "";
                const sBase64 = sDataUrl.split(",")[1] || "";
                try {
                    const oRes = await fetch("/odata/v4/auth/updateProfilePic", {
                        method: "POST",
                        headers: this.getAuthHeaders(),
                        body: JSON.stringify({
                            userId: sUserId,
                            fileName: oFile.name,
                            mimeType: oFile.type || "image/png",
                            content: sBase64
                        })
                    });
                    if (oRes.ok) {
                        oUserModel.setProperty("/profilePicUrl", sDataUrl);
                        try { localStorage.setItem(`profile_pic_${sUsername}`, sDataUrl); } catch {}
                        MessageToast.show("Profile picture updated.");
                    } else {
                        const sErr = await oRes.text().catch(() => "");
                        MessageBox.error(this.extractODataError({ responseText: sErr, message: "Upload failed." }));
                    }
                } catch (err) {
                    MessageBox.error(err.message || "Upload failed.");
                }
            };
            oReader.readAsDataURL(oFile);
        },

        async onRemoveProfilePic() {
            const oUserModel = this.getOwnerComponent().getModel("userModel");
            const sUserId = oUserModel && oUserModel.getProperty("/userId");
            const sUsername = oUserModel && oUserModel.getProperty("/username");
            if (!sUserId) {
                MessageBox.error("Could not resolve user record.");
                return;
            }
            try {
                const oRes = await fetch("/odata/v4/auth/removeProfilePic", {
                    method: "POST",
                    headers: this.getAuthHeaders(),
                    body: JSON.stringify({ userId: sUserId })
                });
                if (oRes.ok) {
                    oUserModel.setProperty("/profilePicUrl", "");
                    try { localStorage.removeItem(`profile_pic_${sUsername}`); } catch {}
                    MessageToast.show("Profile picture removed.");
                } else {
                    const sErr = await oRes.text().catch(() => "");
                    MessageBox.error(this.extractODataError({ responseText: sErr, message: "Remove failed." }));
                }
            } catch (err) {
                MessageBox.error(err.message || "Remove failed.");
            }
        },

        onSideNavButtonPress() {
            const oUiModel = this.getView().getModel("uiModel");
            const bExpanded = oUiModel.getProperty("/sideExpanded");
            oUiModel.setProperty("/sideExpanded", !bExpanded);
        },

        onItemSelect(oEvent) {
            const oItem = oEvent.getParameter("item");
            const sKey = oItem.getKey();

            const mNavMap = {
                "home": "dashboard",
                "aicopilot": "AiCopilot",
                "reports": "Reports",
                "auditlogs": "AuditLogsList",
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
                "users": "UsersList",
                "taxconfig": "TaxConfig"
            };

            if (sKey === "logout") {
                this.logout();
            } else if (mNavMap[sKey]) {
                this.getRouter().navTo(mNavMap[sKey]);
            }
        },

        onAiCopilotPress() {
            this.getRouter().navTo("AiCopilot");
        },

        onLogoutPress() {
            this.logout();
        }
    });
});
