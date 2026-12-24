sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast"
], function (BaseController, JSONModel, MessageToast) {
    "use strict";

    return BaseController.extend("contractmanagementui.controller.ResetPassword", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            this.getView().setModel(new JSONModel({
                token: "",
                newPassword: "",
                confirmPassword: "",
                error: "",
                success: false,
                missingToken: false
            }), "pw");
            this.getRouter().getRoute("ResetPassword").attachPatternMatched(this._onMatched, this);
        },

        _onMatched(oEvent) {
            const oArgs = oEvent.getParameter("arguments") || {};
            const oQuery = oArgs["?query"] || {};
            const sToken = oQuery.token || "";
            this.getView().getModel("pw").setData({
                token: sToken,
                newPassword: "",
                confirmPassword: "",
                error: sToken ? "" : "This password reset link is invalid or missing its token. Please request a new reset link.",
                success: false,
                missingToken: !sToken
            });
        },

        async onSubmit() {
            const oModel = this.getView().getModel("pw");
            const d = oModel.getData();
            if (!d.token) {
                oModel.setProperty("/error", "This password reset link is invalid or missing its token.");
                return;
            }
            if (!d.newPassword || d.newPassword !== d.confirmPassword) {
                oModel.setProperty("/error", "Passwords do not match.");
                return;
            }
            oModel.setProperty("/error", "");
            this.getView().setBusy(true);
            try {
                const res = await fetch("/odata/v4/auth/completePasswordReset", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ token: d.token, newPassword: d.newPassword })
                });
                const body = await res.json().catch(() => ({}));
                this.getView().setBusy(false);
                if (!res.ok) {
                    const sMsg = (body && body.error && body.error.message) || "This password reset link is invalid, expired, or has already been used.";
                    oModel.setProperty("/error", sMsg);
                    return;
                }
                oModel.setProperty("/success", true);
                MessageToast.show("Password reset successfully.");
            } catch {
                this.getView().setBusy(false);
                oModel.setProperty("/error", "Unable to reach the server. Please try again.");
            }
        },

        onBackToLogin() {
            this.getRouter().navTo("Login");
        }
    });
});
