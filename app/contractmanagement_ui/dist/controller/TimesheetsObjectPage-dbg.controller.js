sap.ui.define(["./BaseController", "sap/ui/model/json/JSONModel", "sap/m/MessageBox", "sap/m/MessageToast"], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";
    return BaseController.extend("contractmanagementui.controller.TimesheetsObjectPage", {
        onInit() {
            this.initObjectPageUX("Timesheets", "TimesheetsObjectPage", "Timesheet");
            this.getView().setModel(this.getOwnerComponent().getModel("billingModel"));
            this.getView().setModel(new JSONModel({ editable: false, isNew: false }), "ui");
            this.getRouter().getRoute("TimesheetsObjectPage").attachPatternMatched(this._onMatched, this);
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
                const oCtx = oModel.createEntry("/TimesheetHeaders", { properties: { IsActiveEntity: true, billingType: "HOURLY", status_code: "DRAFT" } });
                this.getView().setBindingContext(oCtx);
            } else {
                oUi.setData({ editable: false, isNew: false });
                this.getView().bindElement({ path: `/TimesheetHeaders(ID=guid'${sKey}',IsActiveEntity=true)`, parameters: { expand: "consultant,status" } });
                this.loadCollaborationData(sKey);
            }
        },
        onBackToList() { this.getRouter().navTo("TimesheetsList"); },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },
        onCancel() { this.onCancelObject(this.onBackToList); },
        onSave(oEvent) { this.onSaveObject(oEvent); },
        onAddTimesheetEntry() { this.openChildCreateDialog("tsEntriesTable", "Timesheets", "Add Timesheet Entry", "header_ID", ["date","hoursWorked","taskDetails","description","type_code","status_code","project_ID","consultant_ID"], {"status_code":"DRAFT"}); },
        onDelete() {
            const oCtx = this.getView().getBindingContext();
            if (!oCtx) return;
            MessageBox.confirm("Delete this Timesheet?", {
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
