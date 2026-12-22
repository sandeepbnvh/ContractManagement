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
                firstName: "",
                lastName: "",
                username: "",
                email: "",
                countryCode: "+91",
                phone: "",
                password: "",
                confirmPassword: "",
                userType: "CONSULTANT",
                companyName: ""
            });
            this.getView().setModel(oModel, "register");
            this.onUserTypeChange(); // Initialize visibility states
        },

        onUserTypeChange() {
            const oModel = this.getView().getModel("register");
            if (!oModel) return;

            const sType = oModel.getProperty("/userType");
            const oPartnerBox = this.getView().byId("vboxPartnerFields");
            if (oPartnerBox) {
                oPartnerBox.setVisible(sType === "PARTNER");
            }
        },

        onPressRegister() {
            const oModel = this.getView().getModel("register");
            const oData = oModel.getData();

            const sFirstName = (oData.firstName || "").trim();
            const sLastName = (oData.lastName || "").trim();
            const sUsername = (oData.username || "").trim();
            const sEmail = (oData.email || "").trim();
            const sCountryCode = (oData.countryCode || "").trim();
            const sPhoneDigits = (oData.phone || "").trim();
            const sPassword = (oData.password || "").trim();
            const sConfirmPassword = (oData.confirmPassword || "").trim();
            const sUserType = oData.userType;
            const sCompanyName = (oData.companyName || "").trim();

            if (!sFirstName || !sLastName || !sUsername || !sEmail || !sPhoneDigits || !sPassword || !sConfirmPassword) {
                MessageBox.error("Please fill in all required fields.");
                return;
            }

            if (sPassword !== sConfirmPassword) {
                MessageBox.error("Passwords do not match. Please verify.");
                return;
            }

            const oPayload = {
                firstName: sFirstName,
                lastName: sLastName,
                username: sUsername,
                email: sEmail,
                phone: `${sCountryCode} ${sPhoneDigits}`.trim(),
                password: sPassword,
                userType: sUserType
            };

            if (sUserType === "PARTNER" && sCompanyName) {
                oPayload.companyName = sCompanyName;
            }

            this.getView().setBusy(true);

            fetch("/odata/v4/auth/register", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(oPayload)
            }).then(async (res) => {
                const data = await res.json().catch(() => ({}));
                this.getView().setBusy(false);
                if (!res.ok) {
                    throw new Error((data && data.error && data.error.message) || "Registration failed.");
                }
                const sSuccessMsg = sUserType === "PARTNER"
                    ? "Account created! An Administrator will review and link your account to your company before you can sign in."
                    : "User account successfully created! You can now log in.";
                MessageBox.success(sSuccessMsg, {
                    onClose: () => {
                        this.getRouter().navTo("Login");
                    }
                });
            }).catch((oError) => {
                this.getView().setBusy(false);
                MessageBox.error((oError && oError.message) || "Registration failed. Please try again.");
            });
        },

        onPressLoginBack() {
            this.getRouter().navTo("Login");
        }
    });
});
