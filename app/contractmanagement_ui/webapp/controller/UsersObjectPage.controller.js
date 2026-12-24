sap.ui.define(["./BaseController", "sap/ui/model/json/JSONModel", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.UsersObjectPage", {
        onInit() {
            this.initObjectPageUX("Users", "UsersObjectPage", "User");
            this.getView().setModel(this.getOwnerComponent().getModel("authModel"));
            this.getView().setModel(new JSONModel({ editable: false, isNew: false }), "ui");
            this.getRouter().getRoute("UsersObjectPage").attachPatternMatched(this._onMatched, this);
        },
        async _onMatched(oEvent) {
            const sKey = oEvent.getParameter("arguments").key;
            const oModel = this.getView().getModel();
            const oUi = this.getView().getModel("ui");
            this.clearMessages();
            this.getView().unbindElement();
            await oModel.metadataLoaded(true);
            if (sKey === "new") {
                oUi.setData({ editable: true, isNew: true });
                if (oModel.hasPendingChanges && oModel.hasPendingChanges()) {
                    oModel.resetChanges();
                }
                const oCtx = oModel.createEntry("/Users", { properties: { IsActiveEntity: true, userType_code: "CONSULTANT" } });
                this.getView().setBindingContext(oCtx);
            } else {
                oUi.setData({ editable: false, isNew: false });
                this.getView().bindElement({ path: `/Users(ID=guid'${sKey}',IsActiveEntity=true)`, parameters: { expand: "userType,consultant,businessPartner" } });
                this.loadCollaborationData(sKey);
            }
        },
        onBackToList() {
            const oModel = this.getView().getModel();
            const oCtx = this.getView().getBindingContext();
            if (this.getView().getModel("ui").getProperty("/isNew") && oCtx && oModel.deleteCreatedEntry) {
                oModel.deleteCreatedEntry(oCtx);
            }
            this.getRouter().navTo("UsersList");
        },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },
        onCancel() { this.onCancelObject(this.onBackToList); },
        onSave(oEvent) { this.onSaveObject(oEvent); },
        async onResendInvite() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            try {
                this.getView().setBusy(true);
                const sToken = localStorage.getItem("jwt_token") || "";
                const res = await fetch("/odata/v4/auth/resendInvite", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Authorization: "Bearer " + sToken },
                    body: JSON.stringify({ userId: sId })
                });
                const data = await res.json().catch(() => ({}));
                this.getView().setBusy(false);
                if (!res.ok) throw new Error((data.error && data.error.message) || "Failed to resend invite.");
                const sLink = data.inviteLink || "";
                const oDlg = new sap.m.Dialog({
                    title: "New Invitation Link",
                    contentWidth: "34rem",
                    content: new sap.m.VBox({
                        items: [
                            new sap.m.Text({ text: "A fresh invitation link (valid 48 hours) has been generated." }),
                            new sap.m.Input({ value: sLink, editable: false, width: "100%" })
                        ]
                    }).addStyleClass("sapUiSmallMargin"),
                    beginButton: new sap.m.Button({
                        text: "Copy Link", type: "Emphasized", icon: "sap-icon://copy",
                        press: async () => {
                            try { await navigator.clipboard.writeText(sLink); } catch { /* ignore */ }
                            MessageToast.show("Invite link copied.");
                        }
                    }),
                    endButton: new sap.m.Button({ text: "Close", press: () => oDlg.close() }),
                    afterClose: () => oDlg.destroy()
                });
                oDlg.open();
            } catch (e) {
                this.getView().setBusy(false);
                MessageBox.error((e && e.message) || "Resend failed.");
            }
        },
        async _userPostAction(sPath, oBody, sSuccess) {
            try {
                this.getView().setBusy(true);
                const sToken = localStorage.getItem("jwt_token") || "";
                const res = await fetch(sPath, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Authorization: "Bearer " + sToken },
                    body: JSON.stringify(oBody)
                });
                const data = await res.json().catch(() => ({}));
                this.getView().setBusy(false);
                if (!res.ok) throw new Error((data.error && data.error.message) || "Action failed.");
                MessageToast.show(sSuccess);
                this.getView().getModel().refresh(true);
            } catch (e) {
                this.getView().setBusy(false);
                MessageBox.error((e && e.message) || "Action failed.");
            }
        },
        onRevokeInvite() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            MessageBox.confirm("Revoke this user's pending invitation link?", {
                onClose: (a) => {
                    if (a === MessageBox.Action.OK) this._userPostAction("/odata/v4/auth/revokeInvite", { userId: sId }, "Invitation revoked.");
                }
            });
        },
        onDisableUser() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            MessageBox.confirm("Disable this user? Their active sessions will be revoked immediately.", {
                onClose: (a) => {
                    if (a === MessageBox.Action.OK) this._userPostAction("/odata/v4/auth/disableUser", { userId: sId, disabled: true }, "User disabled.");
                }
            });
        },
        onEnableUser() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this._userPostAction("/odata/v4/auth/disableUser", { userId: sId, disabled: false }, "User enabled.");
        },
        onDelete() {
            const oCtx = this.getView().getBindingContext();
            if (!oCtx) return;
            MessageBox.confirm("Delete this User?", {
                onClose: (sAction) => {
                    if (sAction !== MessageBox.Action.OK) return;
                    this.getView().getModel().remove(oCtx.getPath(), {
                        success: () => { MessageToast.show("Deleted."); this.onBackToList(); },
                        error: (e) => MessageBox.error(e.message || "Delete failed.")
                    });
                }
            });
        }
    });
});
