sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.Registrationform", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            this.getRouter().getRoute("Registrationform").attachPatternMatched(this._onObjectMatched, this);
        },

        _onObjectMatched() {
            const oModel = new JSONModel({
                username: "",
                email: "",
                password: "",
                confirmPassword: "",
                userType: "ADMIN",
                firstName: "",
                lastName: "",
                businessPartnerId: ""
            });
            this.getView().setModel(oModel, "register");
            this.onUserTypeChange(); // Initialize visibility states
        },

        onUserTypeChange() {
            const oModel = this.getView().getModel("register");
            if (!oModel) return;

            const sType = oModel.getProperty("/userType");

            const oView = this.getView();
            const oLblFN = oView.byId("lblFirstName");
            const oInpFN = oView.byId("idRegFirstName");
            const oLblLN = oView.byId("lblLastName");
            const oInpLN = oView.byId("idRegLastName");
            const oLblBP = oView.byId("lblBPID");
            const oInpBP = oView.byId("idRegBPID");

            if (sType === "ADMIN") {
                oLblFN.setVisible(false);
                oInpFN.setVisible(false);
                oLblLN.setVisible(false);
                oInpLN.setVisible(false);
                oLblBP.setVisible(false);
                oInpBP.setVisible(false);
            } else if (sType === "CONSULTANT") {
                oLblFN.setVisible(true);
                oInpFN.setVisible(true);
                oLblLN.setVisible(true);
                oInpLN.setVisible(true);
                oLblBP.setVisible(true);
                oLblBP.setRequired(false);
                oInpBP.setVisible(true);
            } else if (sType === "PARTNER") {
                oLblFN.setVisible(false);
                oInpFN.setVisible(false);
                oLblLN.setVisible(false);
                oInpLN.setVisible(false);
                oLblBP.setVisible(true);
                oLblBP.setRequired(true);
                oInpBP.setVisible(true);
            }
        },

        onPressRegister() {
            const oModel = this.getView().getModel("register");
            const oData = oModel.getData();

            // Common validations
            const sUsername = oData.username.trim();
            const sEmail = oData.email.trim();
            const sPassword = oData.password.trim();
            const sConfirmPassword = oData.confirmPassword.trim();
            const sUserType = oData.userType;

            if (!sUsername || !sEmail || !sPassword || !sConfirmPassword) {
                MessageBox.error("Please fill in all required fields (Username, Email, and Password).");
                return;
            }

            if (sPassword !== sConfirmPassword) {
                MessageBox.error("Passwords do not match. Please verify.");
                return;
            }

            const oPayload = {
                username: sUsername,
                email: sEmail,
                password: sPassword,
                userType: sUserType
            };

            // Conditional validation
            if (sUserType === "CONSULTANT") {
                const sFN = oData.firstName.trim();
                const sLN = oData.lastName.trim();
                if (!sFN || !sLN) {
                    MessageBox.error("First Name and Last Name are required for Consultants.");
                    return;
                }
                oPayload.firstName = sFN;
                oPayload.lastName = sLN;
                if (oData.businessPartnerId.trim()) {
                    oPayload.businessPartnerId = oData.businessPartnerId.trim();
                }
            } else if (sUserType === "PARTNER") {
                const sBP = oData.businessPartnerId.trim();
                if (!sBP) {
                    MessageBox.error("Business Partner ID is required for Partners.");
                    return;
                }
                oPayload.businessPartnerId = sBP;
            }

            this.getView().setBusy(true);

            const oODataModel = this.getOwnerComponent().getModel();
            const oActionBinding = oODataModel.bindContext("/register(...)");
            oActionBinding.setParameter("username", oPayload.username);
            oActionBinding.setParameter("email", oPayload.email);
            oActionBinding.setParameter("password", oPayload.password);
            oActionBinding.setParameter("userType", oPayload.userType);
            
            if (oPayload.firstName) {
                oActionBinding.setParameter("firstName", oPayload.firstName);
            }
            if (oPayload.lastName) {
                oActionBinding.setParameter("lastName", oPayload.lastName);
            }
            if (oPayload.businessPartnerId) {
                oActionBinding.setParameter("businessPartnerId", oPayload.businessPartnerId);
            }

            oActionBinding.execute().then(() => {
                this.getView().setBusy(false);
                MessageBox.success("User account successfully created! You can now log in.", {
                    onClose: () => {
                        this.getRouter().navTo("Login");
                    }
                });
            }).catch((oError) => {
                this.getView().setBusy(false);
                let sErrorMsg = "Registration failed. Please try again.";
                if (oError && oError.message) {
                    sErrorMsg = oError.message;
                }
                MessageBox.error(sErrorMsg);
            });
        },

        onPressLoginBack() {
            this.getRouter().navTo("Login");
        }
    });
});
