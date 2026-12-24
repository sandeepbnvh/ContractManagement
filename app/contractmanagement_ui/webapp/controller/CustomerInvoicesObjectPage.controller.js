sap.ui.define(["./BaseController", "sap/ui/model/json/JSONModel", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.CustomerInvoicesObjectPage", {
        onInit() {
            this.initObjectPageUX("CustomerInvoices", "CustomerInvoicesObjectPage", "Customer Invoice");
            this.getView().setModel(this.getOwnerComponent().getModel("billingModel"));
            this.getView().setModel(new JSONModel({ editable: false, isNew: false }), "ui");
            this.getRouter().getRoute("CustomerInvoicesObjectPage").attachPatternMatched(this._onMatched, this);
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
                const oCtx = oModel.createEntry("/CustomerInvoices", { properties: { IsActiveEntity: true, status_code: "DRAFT", currency_code: "USD" } });
                this.getView().setBindingContext(oCtx);
            } else {
                oUi.setData({ editable: false, isNew: false });
                this.getView().bindElement({ path: `/CustomerInvoices(ID=guid'${sKey}',IsActiveEntity=true)`, parameters: { expand: "customer,project,customerContract,customerPO,currency,status" } });
                this.loadCollaborationData(sKey);
            }
        },
        onBackToList() {
            const oModel = this.getView().getModel();
            const oCtx = this.getView().getBindingContext();
            if (this.getView().getModel("ui").getProperty("/isNew") && oCtx && oModel.deleteCreatedEntry) {
                oModel.deleteCreatedEntry(oCtx);
            }
            this.getRouter().navTo("CustomerInvoicesList");
        },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },
        onCancel() { this.onCancelObject(this.onBackToList); },
        onSave(oEvent) { this.onSaveObject(oEvent); },
        onAddCustomerInvoiceItem() { this.openChildCreateDialog("ciItemsTable", "CustomerInvoiceItems", "Add Customer Invoice Line Item", "invoice_ID", ["itemNumber","description","quantity","rate","amount","project_ID","customerContractItem_ID","customerPOItem_ID"], {}); },
        onSendInvoice() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: "Send Invoice",
                message: "Mark this Customer Invoice as SENT?",
                url: `/odata/v4/billing/CustomerInvoices(ID=${sId},IsActiveEntity=true)/BillingService.sendInvoice`
            });
        },
        onRecordPayment() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: "Record Payment",
                message: "Enter the payment amount received.",
                requireReason: true,
                extraInputs: [{ key: "amount", label: "Payment Amount", type: "Number", required: true, placeholder: "e.g. 5000" }],
                url: `/odata/v4/billing/CustomerInvoices(ID=${sId},IsActiveEntity=true)/BillingService.recordPayment`
            });
        },
        onCancelInvoice() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: "Cancel Invoice",
                message: "Cancel this invoice and release any linked timesheets?",
                requireReason: true,
                url: `/odata/v4/billing/CustomerInvoices(ID=${sId},IsActiveEntity=true)/BillingService.cancel`
            });
        },
        onDelete() {
            const oCtx = this.getView().getBindingContext();
            if (!oCtx) return;
            MessageBox.confirm("Delete this Customer Invoice?", {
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
