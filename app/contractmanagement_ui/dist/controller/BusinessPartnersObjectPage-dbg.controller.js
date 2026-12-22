sap.ui.define(["./BaseController", "sap/ui/model/json/JSONModel", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.BusinessPartnersObjectPage", {
        onInit() {
            this.initObjectPageUX("BusinessPartners", "BusinessPartnersObjectPage", "Business Partner");
            this.getView().setModel(this.getOwnerComponent().getModel("masterModel"));
            this.getView().setModel(new JSONModel({ editable: false, isNew: false }), "ui");
            this.getRouter().getRoute("BusinessPartnersObjectPage").attachPatternMatched(this._onMatched, this);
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
                const oCtx = oModel.createEntry("/BusinessPartners", { properties: { IsActiveEntity: true, status_code: "ACTIVE", roleType_code: "CUSTOMER" } });
                this.getView().setBindingContext(oCtx);
            } else {
                oUi.setData({ editable: false, isNew: false });
                this.getView().bindElement({ path: `/BusinessPartners(ID=guid'${sKey}',IsActiveEntity=true)`, parameters: { expand: "roleType,status" } });
                this.loadCollaborationData(sKey);
            }
        },
        onBackToList() { this.getRouter().navTo("BusinessPartnersList"); },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },
        onCancel() { this.onCancelObject(this.onBackToList); },
        onSave(oEvent) { this.onSaveObject(oEvent); },
        onDelete() {
            const oCtx = this.getView().getBindingContext();
            if (!oCtx) return;
            MessageBox.confirm("Delete this Business Partner?", {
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
