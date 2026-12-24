sap.ui.define(["./BaseController", "sap/ui/model/json/JSONModel", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.VendorInvoicesObjectPage", {
        onInit() {
            this.initObjectPageUX("VendorInvoices", "VendorInvoicesObjectPage", "Vendor Invoice");
            this.getView().setModel(this.getOwnerComponent().getModel("billingModel"));
            this.getView().setModel(new JSONModel({ editable: false, isNew: false }), "ui");
            this.getRouter().getRoute("VendorInvoicesObjectPage").attachPatternMatched(this._onMatched, this);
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
                const oCtx = oModel.createEntry("/VendorInvoices", { properties: { IsActiveEntity: true, status_code: "RECEIVED", currency_code: "USD" } });
                this.getView().setBindingContext(oCtx);
            } else {
                oUi.setData({ editable: false, isNew: false });
                this.getView().bindElement({ path: `/VendorInvoices(ID=guid'${sKey}',IsActiveEntity=true)`, parameters: { expand: "vendor,vendorContract,vendorPO,currency,status" } });
                this.loadCollaborationData(sKey);
            }
        },
        onBackToList() {
            const oModel = this.getView().getModel();
            const oCtx = this.getView().getBindingContext();
            if (this.getView().getModel("ui").getProperty("/isNew") && oCtx && oModel.deleteCreatedEntry) {
                oModel.deleteCreatedEntry(oCtx);
            }
            this.getRouter().navTo("VendorInvoicesList");
        },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },
        onCancel() { this.onCancelObject(this.onBackToList); },
        onSave(oEvent) { this.onSaveObject(oEvent); },
        onAddVendorInvoiceItem() { this.openChildCreateDialog("viItemsTable", "VendorInvoiceItems", "Add Vendor Invoice Line Item", "invoice_ID", ["itemNumber","description","amount","vendorPOItem_ID"], {}); },
        onApproveInvoice() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: "Approve Vendor Invoice",
                message: "Approve this Vendor Invoice for payment?",
                url: `/odata/v4/billing/VendorInvoices(ID=${sId},IsActiveEntity=true)/BillingService.approve`
            });
        },
        onPayInvoice() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: "Pay Vendor Invoice",
                message: "Record full payment for this Vendor Invoice?",
                requireReason: true,
                url: `/odata/v4/billing/VendorInvoices(ID=${sId},IsActiveEntity=true)/BillingService.pay`
            });
        },
        onCancelInvoice() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: "Cancel Vendor Invoice",
                message: "Cancel this Vendor Invoice?",
                requireReason: true,
                url: `/odata/v4/billing/VendorInvoices(ID=${sId},IsActiveEntity=true)/BillingService.cancel`
            });
        },
        onDelete() {
            const oCtx = this.getView().getBindingContext();
            if (!oCtx) return;
            MessageBox.confirm("Delete this Vendor Invoice?", {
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
