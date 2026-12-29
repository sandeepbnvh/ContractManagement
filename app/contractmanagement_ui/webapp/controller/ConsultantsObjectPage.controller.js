sap.ui.define(["./BaseController", "sap/ui/model/json/JSONModel", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.ConsultantsObjectPage", {
        onInit() {
            this.initObjectPageUX("Consultants", "ConsultantsObjectPage", "Consultant");
            this.getView().setModel(this.getOwnerComponent().getModel("masterModel"));
            this.getView().setModel(new JSONModel({ editable: false, isNew: false }), "ui");
            this.hideRateColumnsForConsultant("consAssignmentsTable");
            this.getRouter().getRoute("ConsultantsObjectPage").attachPatternMatched(this._onMatched, this);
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
                if (oModel.resetChanges) {
                    oModel.resetChanges(undefined, true, true);
                }
                const oCtx = oModel.createEntry("/Consultants", { properties: { billingType: "HOURLY", source_code: "INTERNAL", status_code: "ACTIVE", currency_code: "INR", phoneCountryCode: "+91" } });
                this.getView().setBindingContext(oCtx);
            } else {
                oUi.setData({ editable: false, isNew: false });
                this.getView().bindElement({ path: `/Consultants(guid'${sKey}')`, parameters: { expand: "status,vendor,currency,country" } });
                this.loadCollaborationData(sKey);
            }
        },
        onBackToList() {
            const oModel = this.getView().getModel();
            const oCtx = this.getView().getBindingContext();
            if (this.getView().getModel("ui").getProperty("/isNew") && oCtx && oModel.deleteCreatedEntry) {
                oModel.deleteCreatedEntry(oCtx);
            }
            this.getRouter().navTo("ConsultantsList");
        },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },
        onCancel() { this.onCancelObject(this.onBackToList); },
        onSave(oEvent) { this.onSaveObject(oEvent); },
        async onInviteConsultant() {
            const oCtx = this.getView().getBindingContext();
            const oObj = oCtx && oCtx.getObject();
            if (!oObj || !oObj.ID) return;
            try {
                this.getView().setBusy(true);
                const sToken = localStorage.getItem("jwt_token") || "";
                const res = await fetch("/odata/v4/auth/inviteUser", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Authorization: "Bearer " + sToken },
                    body: JSON.stringify({ entityType: "CONSULTANT", recordId: oObj.ID, email: oObj.email })
                });
                const data = await res.json().catch(() => ({}));
                this.getView().setBusy(false);
                if (!res.ok) throw new Error((data.error && data.error.message) || "Failed to send invitation.");
                const sLink = data.inviteLink || "";
                const oDlg = new sap.m.Dialog({
                    title: "Invitation Link Ready",
                    contentWidth: "34rem",
                    content: new sap.m.VBox({
                        items: [
                            new sap.m.Text({ text: "Invitation created for " + (data.email || oObj.email) + ". Valid for 48 hours." }),
                            new sap.m.Input({ value: sLink, editable: false, width: "100%" })
                        ]
                    }).addStyleClass("sapUiSmallMargin"),
                    beginButton: new sap.m.Button({
                        text: "Copy Link",
                        type: "Emphasized",
                        icon: "sap-icon://copy",
                        press: async () => {
                            try { await navigator.clipboard.writeText(sLink); } catch { /* ignore */ }
                            MessageToast.show("Invite link copied to clipboard.");
                        }
                    }),
                    endButton: new sap.m.Button({ text: "Close", press: () => oDlg.close() }),
                    afterClose: () => oDlg.destroy()
                });
                oDlg.open();
            } catch (e) {
                this.getView().setBusy(false);
                MessageBox.error((e && e.message) || "Failed to invite consultant.");
            }
        },
        onAddConsultantAssignment() { this.openChildCreateDialog("consAssignmentsTable", "ProjectAssignments", "Assign Project to Consultant", "consultant_ID", ["project_ID","startDate","endDate","customSellRate","customBuyRate","currency_code"], {"currency_code": "INR"}); },
        onDelete() {
            const oCtx = this.getView().getBindingContext();
            if (!oCtx) return;
            MessageBox.confirm("Delete this Consultant?", {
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
