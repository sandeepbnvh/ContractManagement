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

        onPressRegistration() {
            this.getRouter().navTo("Registrationform");
        }
    });
});
