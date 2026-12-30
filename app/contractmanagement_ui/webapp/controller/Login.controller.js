sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.Login", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            this.getView().setModel(new JSONModel({
                UserID: "",
                Password: ""
            }), "loginData");
        },

        handleLoginSuccess(data) {
            // Token is stored in HttpOnly cookie set by the server; only store non-sensitive UI profile info
            localStorage.removeItem("jwt_token");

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

        onPressLogin() {
            const oLoginData = this.getView().getModel("loginData").getData();
            const sUser = (oLoginData.UserID || "").trim();
            const sPass = (oLoginData.Password || "").trim();

            if (!sUser || !sPass) {
                MessageBox.error("Please enter both User ID and Password.");
                return;
            }

            this.getView().setBusy(true);
            fetch("/odata/v4/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username: sUser, password: sPass })
            }).then(async (res) => {
                const data = await res.json().catch(() => ({}));
                this.getView().setBusy(false);
                if (!res.ok) {
                    throw new Error((data && data.error && data.error.message) || "Invalid username or password.");
                }
                if (data && data.token) {
                    this.handleLoginSuccess(data);
                } else {
                    MessageBox.error("Unexpected authentication response from server.");
                }
            }).catch((oError) => {
                this.getView().setBusy(false);
                MessageBox.error((oError && oError.message) || "Login failed. Please check your credentials.");
            });
        },

        onPressForgotPassword() {
            const oEmailInput = new sap.m.Input({ placeholder: "name@company.com", type: "Email", width: "100%" });
            const oDlg = new sap.m.Dialog({
                title: "Reset Password",
                contentWidth: "26rem",
                content: new sap.m.VBox({
                    items: [
                        new sap.m.Text({ text: "Enter your account email. If an account exists, we will send a password reset link." }),
                        oEmailInput
                    ]
                }).addStyleClass("sapUiSmallMargin"),
                beginButton: new sap.m.Button({
                    text: "Send Reset Link",
                    type: "Emphasized",
                    press: async () => {
                        const sEmail = (oEmailInput.getValue() || "").trim();
                        if (!sEmail) {
                            MessageBox.error("Please enter your email address.");
                            return;
                        }
                        try {
                            const res = await fetch("/odata/v4/auth/forgotPassword", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ email: sEmail })
                            });
                            const data = await res.json().catch(() => ({}));
                            oDlg.close();
                            MessageBox.information((data && data.value) || "If an account exists for that email, a password reset link has been sent.");
                        } catch {
                            oDlg.close();
                            MessageBox.information("If an account exists for that email, a password reset link has been sent.");
                        }
                    }
                }),
                endButton: new sap.m.Button({ text: "Cancel", press: () => oDlg.close() }),
                afterClose: () => oDlg.destroy()
            });
            oDlg.open();
        }
    });
});
