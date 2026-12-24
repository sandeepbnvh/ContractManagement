sap.ui.define(["./BaseController", "sap/ui/model/json/JSONModel", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.ProjectsObjectPage", {
        onInit() {
            this.initObjectPageUX("Projects", "ProjectsObjectPage", "Project");
            this.getView().setModel(this.getOwnerComponent().getModel("masterModel"));
            this.getView().setModel(new JSONModel({ editable: false, isNew: false }), "ui");
            this.getRouter().getRoute("ProjectsObjectPage").attachPatternMatched(this._onMatched, this);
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
                const oCtx = oModel.createEntry("/Projects", { properties: { IsActiveEntity: true, status_code: "PLANNING" } });
                this.getView().setBindingContext(oCtx);
            } else {
                oUi.setData({ editable: false, isNew: false });
                this.getView().bindElement({ path: `/Projects(ID=guid'${sKey}',IsActiveEntity=true)`, parameters: { expand: "customer,status" } });
                this.loadCollaborationData(sKey);
            }
        },
        onBackToList() {
            const oModel = this.getView().getModel();
            const oCtx = this.getView().getBindingContext();
            if (this.getView().getModel("ui").getProperty("/isNew") && oCtx && oModel.deleteCreatedEntry) {
                oModel.deleteCreatedEntry(oCtx);
            }
            this.getRouter().navTo("ProjectsList");
        },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },
        onCancel() { this.onCancelObject(this.onBackToList); },
        onSave(oEvent) { this.onSaveObject(oEvent); },
        onAddProjectAssignment() { this.openChildCreateDialog("projAssignmentsTable", "ProjectAssignments", "Assign Consultant to Project", "project_ID", ["consultant_ID","startDate","endDate","customSellRate","customBuyRate","currency_code"], {"currency_code":"USD"}); },
        _projectAction(sAction, sTitle, bReason) {
            const sId = this.getView().getBindingContext()?.getProperty("ID");
            if (!sId) return;
            this.runWorkflowAction({
                title: sTitle,
                message: `Perform '${sTitle}' on this Project?`,
                requireReason: bReason,
                url: `/odata/v4/master-data/Projects(ID=${sId},IsActiveEntity=true)/MasterDataService.${sAction}`
            });
        },
        onStartProject() { this._projectAction("start", "Start Project", false); },
        onHoldProject() { this._projectAction("hold", "Hold Project", true); },
        onCompleteProject() { this._projectAction("complete", "Complete Project", false); },
        onDelete() {
            const oCtx = this.getView().getBindingContext();
            if (!oCtx) return;
            MessageBox.confirm("Delete this Project?", {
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
