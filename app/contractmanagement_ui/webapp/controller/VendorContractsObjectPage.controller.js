sap.ui.define(["./BaseController", "./AmendmentHelper", "sap/ui/model/json/JSONModel", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, AmendmentHelper, JSONModel, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.VendorContractsObjectPage", {
        onInit() {
            this.initObjectPageUX("VendorContracts", "VendorContractsObjectPage", "Vendor Contract");
            this.getView().setModel(new JSONModel({ editable: false, isNew: false }), "ui");
            this.getView().setModel(new JSONModel({ items: [], hasOpenAmendment: false }), "amendmentsModel");
            this.getRouter().getRoute("VendorContractsObjectPage").attachPatternMatched(this._onMatched, this);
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
                const oCtx = oModel.createEntry("/VendorContracts", { properties: { status_code: "DRAFT", currency_code: "INR" } });
                this.getView().setBindingContext(oCtx);
            } else {
                oUi.setData({ editable: false, isNew: false });
                this.getView().bindElement({ path: `/VendorContracts(guid'${sKey}')`, parameters: { expand: "vendor,project,currency,status" } });
                this.loadCollaborationData(sKey);
                AmendmentHelper.loadAmendments(this, "VENDOR", sKey);
            }
        },
        onBackToList() {
            const oModel = this.getView().getModel();
            const oCtx = this.getView().getBindingContext();
            if (this.getView().getModel("ui").getProperty("/isNew") && oCtx && oModel.deleteCreatedEntry) {
                oModel.deleteCreatedEntry(oCtx);
            }
            this.getRouter().navTo("VendorContractsList");
        },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },
        onCancel() { this.onCancelObject(this.onBackToList); },
        onSave(oEvent) { this.onSaveObject(oEvent); },
        onAddVendorContractItem() {
            const oCtx = this.getView().getBindingContext();
            const sCur = (oCtx && oCtx.getProperty("currency_code")) || "INR";
            this.openChildCreateDialog("vcItemsTable", "VendorContractItems", "Add Vendor Contract Line Item", "contract_ID", ["description", "targetValue", "currency_code"], { currency_code: sCur });
        },
        onAddVendorPO() { this.openChildCreateDialog("vcPOsTable", "VendorPOs", "Create Vendor Purchase Order", "vendorContract_ID", ["date"], {"status_code":"DRAFT"}); },
        _contractAction(sAction, sTitle, bReason) {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: sTitle,
                message: `Perform '${sTitle}' on this Vendor Contract?`,
                requireReason: bReason,
                url: `/odata/v4/contracts/VendorContracts(${sId})/ContractingService.${sAction}`
            });
        },
        onSubmitContract() { this._contractAction("submit", "Submit Contract", false); },
        onApproveContract() { this._contractAction("approve", "Approve Contract", false); },
        onRecallContract() { this._contractAction("recall", "Recall Contract", true); },
        onRejectContract() { this._contractAction("reject", "Reject Contract", true); },
        onActivateContract() { this._contractAction("activate", "Activate Contract", false); },
        onTerminateContract() { this._contractAction("terminate", "Terminate Contract", true); },
        onRenewContract() {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: "Renew Vendor Contract",
                message: "Enter the new end date to renew this vendor contract.",
                requireReason: true,
                extraInputs: [{ key: "newEndDate", label: "New End Date (YYYY-MM-DD)", placeholder: "2027-12-31", required: true }],
                url: `/odata/v4/contracts/VendorContracts(${sId})/ContractingService.renew`
            });
        },
        onAmendContract() {
            const oCtx = this.getView().getBindingContext();
            const sId = oCtx?.getProperty("ID");
            if (!sId) return;
            AmendmentHelper.openAmendDialog(this, {
                contractType: "VENDOR",
                contractId: sId,
                valueKey: "newValueLimit",
                valueLabel: "Value Limit",
                currentValue: oCtx.getProperty("valueLimit"),
                currentEndDate: oCtx.getProperty("endDate"),
                url: `/odata/v4/contracts/VendorContracts(${sId})/ContractingService.amend`
            });
        },
        onAddAmendmentItem(oEvent) {
            const oAmd = oEvent.getSource().getBindingContext("amendmentsModel")?.getObject();
            const sContractId = this.getView().getBindingContext()?.getProperty("ID");
            if (!oAmd || !sContractId) return;
            AmendmentHelper.openAmendmentItemDialog(this, { contractType: "VENDOR", contractId: sContractId, amendmentId: oAmd.ID });
        },
        onEditAmendmentItem(oEvent) {
            const oAmd = oEvent.getSource().getBindingContext("amendmentsModel")?.getObject();
            const sContractId = this.getView().getBindingContext()?.getProperty("ID");
            if (!oAmd || !sContractId) return;
            AmendmentHelper.handleEditAmendmentItem(this, "VENDOR", sContractId, oAmd);
        },
        onSubmitAmendment(oEvent) {
            const oAmd = oEvent.getSource().getBindingContext("amendmentsModel")?.getObject();
            const sContractId = this.getView().getBindingContext()?.getProperty("ID");
            AmendmentHelper.runAmendmentAction(this, { amdId: oAmd?.ID, action: "submit", title: "Submit Amendment", message: "Submit this amendment draft for approval?", requireReason: false, contractType: "VENDOR", contractId: sContractId });
        },
        onApproveAmendment(oEvent) {
            const oAmd = oEvent.getSource().getBindingContext("amendmentsModel")?.getObject();
            const sContractId = this.getView().getBindingContext()?.getProperty("ID");
            AmendmentHelper.runAmendmentAction(this, { amdId: oAmd?.ID, action: "approve", title: "Approve Amendment", message: "Approve this amendment?", requireReason: false, contractType: "VENDOR", contractId: sContractId });
        },
        onRejectAmendment(oEvent) {
            const oAmd = oEvent.getSource().getBindingContext("amendmentsModel")?.getObject();
            const sContractId = this.getView().getBindingContext()?.getProperty("ID");
            AmendmentHelper.runAmendmentAction(this, { amdId: oAmd?.ID, action: "rejectAmendment", title: "Reject Amendment", message: "Reject this amendment?", requireReason: true, contractType: "VENDOR", contractId: sContractId });
        },
        onApplyAmendment(oEvent) {
            const oAmd = oEvent.getSource().getBindingContext("amendmentsModel")?.getObject();
            const sContractId = this.getView().getBindingContext()?.getProperty("ID");
            AmendmentHelper.runAmendmentAction(this, { amdId: oAmd?.ID, action: "apply", title: "Apply Amendment", message: "Apply approved amendment to the active contract?", requireReason: false, contractType: "VENDOR", contractId: sContractId });
        },
        onDelete() {
            const oCtx = this.getView().getBindingContext();
            if (!oCtx) return;
            MessageBox.confirm("Delete this Vendor Contract?", {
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
