sap.ui.define([
    "./BaseController",
    "sap/ui/core/routing/History",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/m/Dialog",
    "sap/m/Button",
    "sap/ui/layout/form/SimpleForm",
    "sap/m/Label",
    "sap/m/Input",
    "sap/m/Select",
    "sap/ui/core/Item"
], function (BaseController, History, JSONModel, MessageBox, MessageToast, Dialog, Button, SimpleForm, Label, Input, Select, Item) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.Login", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            const oModel = new JSONModel({
                UserID: "",
                Password: ""
            });
            this.getView().setModel(oModel, "loginData");
            this.getRouter().getRoute("Login").attachPatternMatched(this._onLoginMatched, this);
        },

        _onLoginMatched() {
            const oUser = this.getUsrData();
            if (oUser && oUser.username) {
                const oHistory = History.getInstance();
                const sPreviousHash = oHistory.getPreviousHash();
                if (sPreviousHash) {
                    if (sPreviousHash.indexOf("Consultants") !== -1) {
                        this.getRouter().navTo("ConsultantsList");
                        return;
                    } else if (sPreviousHash.indexOf("BusinessPartners") !== -1) {
                        this.getRouter().navTo("BusinessPartnersList");
                        return;
                    } else if (sPreviousHash.indexOf("Projects") !== -1) {
                        this.getRouter().navTo("ProjectsList");
                        return;
                    } else if (sPreviousHash.indexOf("Timesheets") !== -1 || sPreviousHash.indexOf("TimesheetHeaders") !== -1) {
                        this.getRouter().navTo("TimesheetsList");
                        return;
                    } else if (sPreviousHash.indexOf("CustomerContracts") !== -1) {
                        this.getRouter().navTo("CustomerContractsList");
                        return;
                    } else if (sPreviousHash.indexOf("VendorContracts") !== -1) {
                        this.getRouter().navTo("VendorContractsList");
                        return;
                    }
                }
                this.getRouter().navTo("dashboard");
            }
        },

        onAfterRendering() {
            this.initGoogleSignIn();
        },

        initGoogleSignIn() {
            /* global google */
            if (typeof google !== "undefined") {
                google.accounts.id.initialize({
                    client_id: "870636838384-mockgoogleclientid123456.apps.googleusercontent.com",
                    callback: this.handleGoogleCredentialResponse.bind(this)
                });
                const oButtonContainer = this.byId("googleSignInButtonContainer");
                if (oButtonContainer && oButtonContainer.getDomRef()) {
                    google.accounts.id.renderButton(
                        oButtonContainer.getDomRef(),
                        { theme: "outline", size: "large", width: "300" }
                    );
                }
            } else {
                setTimeout(this.initGoogleSignIn.bind(this), 500);
            }
        },

        handleGoogleCredentialResponse(response) {
            const sIdToken = response.credential;
            this._sGoogleIdToken = sIdToken;

            this.getView().setBusy(true);
            const oModel = this.getOwnerComponent().getModel();
            const oActionBinding = oModel.bindContext("/googleAuth(...)");
            oActionBinding.setParameter("idToken", sIdToken);

            oActionBinding.execute().then(() => {
                this.getView().setBusy(false);
                const oContext = oActionBinding.getBoundContext();
                const data = oContext.getObject();

                if (data && data.requiresSignUp) {
                    this.showGoogleSignUpDialog(data.email, data.firstName, data.lastName);
                } else if (data && data.token) {
                    this.handleLoginSuccess(data);
                } else {
                    MessageBox.error("Unexpected response from Google login service.");
                }
            }).catch((oError) => {
                this.getView().setBusy(false);
                let sErrorMsg = "Google Authentication failed.";
                if (oError && oError.message) {
                    sErrorMsg = oError.message;
                }
                MessageBox.error(sErrorMsg);
            });
        },

        handleLoginSuccess(data) {
            localStorage.setItem("jwt_token", data.token);
            document.cookie = "jwt_token=" + data.token + "; path=/; max-age=86400; SameSite=Lax";

            const oUserInfo = {
                username: data.username,
                Role: data.userType,
                consultantId: data.consultantId,
                businessPartnerId: data.businessPartnerId
            };
            localStorage.setItem("user_info", JSON.stringify(oUserInfo));

            const oUserModel = this.getOwnerComponent().getModel("userModel");
            if (oUserModel) {
                oUserModel.setData(oUserInfo);
            }

            MessageToast.show("Sign In successful!");
            this.getRouter().navTo("dashboard");
        },

        showGoogleSignUpDialog(sEmail, sFirstName, sLastName) {
            if (this._oSignUpDialog) {
                this._oSignUpDialog.destroy();
            }

            const oSignUpDataModel = new JSONModel({
                email: sEmail,
                firstName: sFirstName,
                lastName: sLastName,
                userType: "ADMIN",
                businessPartnerId: ""
            });

            const oForm = new SimpleForm({
                editable: true,
                layout: "ResponsiveGridLayout",
                content: [
                    new Label({ text: "Email Address" }),
                    new Input({ value: "{signUp>/email}", editable: false }),
                    
                    new Label({ text: "User Type", required: true }),
                    new Select({
                        selectedKey: "{signUp>/userType}",
                        change: (oEvent) => {
                            const sSelectedType = oEvent.getParameter("selectedItem").getKey();
                            const bShowBP = sSelectedType === "PARTNER" || sSelectedType === "CONSULTANT";
                            const bShowNames = sSelectedType === "CONSULTANT";
                            oLblBP.setVisible(bShowBP);
                            oInpBP.setVisible(bShowBP);
                            oLblFN.setVisible(bShowNames);
                            oInpFN.setVisible(bShowNames);
                            oLblLN.setVisible(bShowNames);
                            oInpLN.setVisible(bShowNames);
                        },
                        items: [
                            new Item({ key: "ADMIN", text: "Administrator" }),
                            new Item({ key: "CONSULTANT", text: "Consultant" }),
                            new Item({ key: "PARTNER", text: "Business Partner" })
                        ]
                    }),

                    new Label({ text: "First Name", required: true, visible: false }),
                    new Input({ value: "{signUp>/firstName}", visible: false }),

                    new Label({ text: "Last Name", required: true, visible: false }),
                    new Input({ value: "{signUp>/lastName}", visible: false }),

                    new Label({ text: "Business Partner ID (UUID)", required: false, visible: false }),
                    new Input({ value: "{signUp>/businessPartnerId}", visible: false })
                ]
            });

            const oContent = oForm.getContent();
            const oLblFN = oContent[4];
            const oInpFN = oContent[5];
            const oLblLN = oContent[6];
            const oInpLN = oContent[7];
            const oLblBP = oContent[8];
            const oInpBP = oContent[9];

            this._oSignUpDialog = new Dialog({
                title: "Complete Google Sign Up",
                contentWidth: "450px",
                content: [oForm],
                beginButton: new Button({
                    text: "Register",
                    type: "Emphasized",
                    press: () => {
                        const oData = oSignUpDataModel.getData();
                        if (oData.userType === "CONSULTANT" && (!oData.firstName.trim() || !oData.lastName.trim())) {
                            MessageBox.error("First Name and Last Name are required for Consultants.");
                            return;
                        }
                        if (oData.userType === "PARTNER" && !oData.businessPartnerId.trim()) {
                            MessageBox.error("Business Partner ID is required for Partners.");
                            return;
                        }

                        this._oSignUpDialog.setBusy(true);
                        const oModel = this.getOwnerComponent().getModel();
                        const oActionBinding = oModel.bindContext("/googleAuth(...)");
                        oActionBinding.setParameter("idToken", this._sGoogleIdToken);
                        oActionBinding.setParameter("userType", oData.userType);
                        oActionBinding.setParameter("firstName", oData.firstName);
                        oActionBinding.setParameter("lastName", oData.lastName);
                        if (oData.businessPartnerId.trim()) {
                            oActionBinding.setParameter("businessPartnerId", oData.businessPartnerId.trim());
                        }

                        oActionBinding.execute().then(() => {
                            this._oSignUpDialog.setBusy(false);
                            this._oSignUpDialog.close();
                            const oContext = oActionBinding.getBoundContext();
                            const data = oContext.getObject();
                            this.handleLoginSuccess(data);
                        }).catch((oError) => {
                            this._oSignUpDialog.setBusy(false);
                            let sErrorMsg = "Google Sign Up registration failed.";
                            if (oError && oError.message) {
                                sErrorMsg = oError.message;
                            }
                            MessageBox.error(sErrorMsg);
                        });
                    }
                }),
                endButton: new Button({
                    text: "Cancel",
                    press: () => {
                        this._oSignUpDialog.close();
                    }
                })
            });

            this._oSignUpDialog.setModel(oSignUpDataModel, "signUp");
            this.getView().addDependent(this._oSignUpDialog);
            this._oSignUpDialog.open();
        },

        onPressLogin() {
            const oLoginData = this.getView().getModel("loginData").getData();
            const sUser = oLoginData.UserID.trim();
            const sPass = oLoginData.Password.trim();

            if (!sUser || !sPass) {
                MessageBox.error("Please enter both User ID and Password.");
                return;
            }

            const oModel = this.getOwnerComponent().getModel();
            const oActionBinding = oModel.bindContext("/login(...)");
            oActionBinding.setParameter("username", sUser);
            oActionBinding.setParameter("password", sPass);

            oActionBinding.execute().then(() => {
                this.getView().setBusy(false);
                const oContext = oActionBinding.getBoundContext();
                const data = oContext.getObject();

                if (data && data.token) {
                    // Save token in cookie and localStorage
                    localStorage.setItem("jwt_token", data.token);
                    document.cookie = "jwt_token=" + data.token + "; path=/; max-age=86400; SameSite=Lax";

                    // Save user details
                    const oUserInfo = {
                        username: data.username,
                        Role: data.userType,
                        consultantId: data.consultantId,
                        businessPartnerId: data.businessPartnerId
                    };
                    localStorage.setItem("user_info", JSON.stringify(oUserInfo));

                    // Update userModel
                    const oUserModel = this.getOwnerComponent().getModel("userModel");
                    if (oUserModel) {
                        oUserModel.setData(oUserInfo);
                    }

                    MessageToast.show("Sign In successful!");
                    
                    this.getRouter().navTo("dashboard");
                } else {
                    MessageBox.error("Unexpected authentication response from server.");
                }
            }).catch((oError) => {
                this.getView().setBusy(false);
                let sErrorMsg = "Login failed. Please check your credentials.";
                if (oError && oError.message) {
                    sErrorMsg = oError.message;
                }
                MessageBox.error(sErrorMsg);
            });
        },

        onPressRegistration() {
            this.getRouter().navTo("Registrationform");
        },

        pressOnTileOne() {
            MessageToast.show("Please login to access this area.");
        }
    });
});