sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], function (BaseController, JSONModel, MessageBox, MessageToast) {
    "use strict";

    function parseTimeToHours(sTime) {
        if (!sTime) return null;
        const aParts = String(sTime).split(":").map(Number);
        if (aParts.length >= 2 && !aParts.some(isNaN)) {
            return aParts[0] + aParts[1] / 60 + (aParts[2] || 0) / 3600;
        }
        return null;
    }

    function toIsoDate(oDate) {
        return oDate.toISOString().slice(0, 10);
    }

    function addDays(sDate, iDays) {
        const d = sDate ? new Date(`${sDate}T00:00:00Z`) : new Date();
        d.setUTCHours(0, 0, 0, 0);
        d.setUTCDate(d.getUTCDate() + iDays);
        return d;
    }

    return BaseController.extend("contractmanagementui.controller.TimesheetsObjectPage", {
        onInit() {
            this.initObjectPageUX("Timesheets", "TimesheetsObjectPage", "Timesheet");
            this.getView().setModel(new JSONModel({
                editable: false,
                isNew: false,
                isAdmin: this._isAdminUser()
            }), "ui");
            this.getView().setModel(new JSONModel(this._emptyState()), "tsModel");
            this.getRouter().getRoute("TimesheetsObjectPage").attachPatternMatched(this._onMatched, this);
        },

        _isAdminUser() {
            try {
                const oUser = JSON.parse(localStorage.getItem("user_info") || "{}");
                return oUser.userType === "ADMIN";
            } catch {
                return false;
            }
        },

        _emptyState() {
            let sDefaultConsultantId = "";
            try {
                const oUser = JSON.parse(localStorage.getItem("user_info") || "{}");
                sDefaultConsultantId = oUser.consultantId || "";
            } catch {
                // Ignore malformed user_info
            }
            return {
                header: {
                    ID: null,
                    timesheetNumber: "",
                    consultant_ID: sDefaultConsultantId,
                    billingType: "HOURLY",
                    week: "",
                    month: "",
                    status_code: "DRAFT"
                },
                consultantDisplay: "",
                totalHours: "0.00",
                items: [],
                consultants: [],
                projects: []
            };
        },

        _authHeaders(bJson = true) {
            const oHeaders = {};
            const sToken = localStorage.getItem("jwt_token");
            if (sToken) oHeaders["Authorization"] = "Bearer " + sToken;
            if (bJson) oHeaders["Content-Type"] = "application/json";
            return oHeaders;
        },

        async _apiFetch(sUrl, oOptions = {}) {
            const oRes = await fetch(sUrl, {
                ...oOptions,
                headers: {
                    ...this._authHeaders(oOptions.body !== undefined),
                    ...(oOptions.headers || {})
                }
            });
            const sText = await oRes.text();
            let oData = null;
            try { oData = sText ? JSON.parse(sText) : null; } catch { oData = null; }
            if (!oRes.ok) {
                const oErr = oData && oData.error;
                let sMsg = (oErr && oErr.message) || sText || `HTTP ${oRes.status}`;
                if (oErr && Array.isArray(oErr.details) && oErr.details.length) {
                    sMsg = oErr.details.map((d) => {
                        const sField = d.target ? String(d.target).split("/").pop() : "";
                        return sField ? `${sField}: ${d.message}` : d.message;
                    }).join("\n");
                }
                throw new Error(sMsg);
            }
            return oData;
        },

        async _ensureDraft(sId) {
            try {
                await this._apiFetch(
                    `/odata/v4/billing/TimesheetHeaders(ID=${sId},IsActiveEntity=true)/BillingService.draftEdit`,
                    { method: "POST", body: JSON.stringify({ PreserveChanges: true }) }
                );
            } catch (err) {
                if (!/draft.*already exists/i.test((err && err.message) || "")) {
                    throw err;
                }
            }
        },

        async _onMatched(oEvent) {
            const sKey = oEvent.getParameter("arguments").key;
            const oUi = this.getView().getModel("ui");
            const oTs = this.getView().getModel("tsModel");
            this._sKey = sKey;
            this._aDeletedItemIds = [];
            this.clearMessages();
            oUi.setProperty("/isAdmin", this._isAdminUser());
            oTs.setData(this._emptyState());

            this.getView().setBusy(true);
            try {
                await this._loadConsultants();

                if (sKey === "new") {
                    oUi.setProperty("/editable", true);
                    oUi.setProperty("/isNew", true);
                    const sDefaultConsId = oTs.getProperty("/header/consultant_ID");
                    if (sDefaultConsId) {
                        await this._loadAssignedProjects(sDefaultConsId);
                    }
                    this._autofillRows();
                } else {
                    oUi.setProperty("/editable", false);
                    oUi.setProperty("/isNew", false);
                    await this._loadTimesheet(sKey);
                    await this._loadAssignedProjects(oTs.getProperty("/header/consultant_ID"));
                    this.loadCollaborationData(sKey);
                }
            } catch (err) {
                MessageBox.error(err.message || "Failed to load timesheet.");
            } finally {
                this.getView().setBusy(false);
            }
        },

        async _loadConsultants() {
            const oRes = await this._apiFetch("/odata/v4/billing/Consultants?$select=ID,employeeId,fullName,billingType,status_code");
            this.getView().getModel("tsModel").setProperty("/consultants", (oRes && oRes.value) || []);
        },

        async _loadAssignedProjects(sConsultantId) {
            const oTs = this.getView().getModel("tsModel");
            if (!sConsultantId) {
                oTs.setProperty("/projects", []);
                return;
            }
            const oRes = await this._apiFetch(
                `/odata/v4/master-data/ProjectAssignments?$filter=consultant_ID eq ${sConsultantId}&$expand=project($select=ID,projectCode,name,status_code)`
            );
            const oSeen = new Set();
            const aProjects = [];
            for (const a of ((oRes && oRes.value) || [])) {
                const p = a.project;
                if (p && p.ID && !oSeen.has(p.ID)) {
                    oSeen.add(p.ID);
                    aProjects.push(p);
                }
            }
            oTs.setProperty("/projects", aProjects);
        },

        async _loadTimesheet(sKey) {
            const sExpand = "$expand=consultant,items($expand=project)";
            let oData = null;
            let bIsDraftOnly = false;
            try {
                oData = await this._apiFetch(
                    `/odata/v4/billing/TimesheetHeaders(ID=${sKey},IsActiveEntity=true)?${sExpand}`
                );
            } catch {
                // Draft-only timesheet (not yet activated)
                oData = await this._apiFetch(
                    `/odata/v4/billing/TimesheetHeaders(ID=${sKey},IsActiveEntity=false)?${sExpand}`
                );
                bIsDraftOnly = true;
            }
            // Only load unsaved draft entries if the active record is still editable (DRAFT/REJECTED);
            // once SUBMITTED or APPROVED, always show the authoritative active record.
            if (!bIsDraftOnly && oData && oData.HasDraftEntity && ["DRAFT", "REJECTED"].includes(oData.status_code)) {
                try {
                    const oDraft = await this._apiFetch(
                        `/odata/v4/billing/TimesheetHeaders(ID=${sKey},IsActiveEntity=false)?${sExpand}`
                    );
                    if (oDraft) {
                        oData = oDraft;
                    }
                } catch {
                    // Fall back to active record
                }
            }
            if (bIsDraftOnly) {
                this.getView().getModel("ui").setProperty("/editable", true);
            }
            const oTs = this.getView().getModel("tsModel");
            const aItems = (oData.items || []).map((it) => ({
                ID: it.ID,
                date: it.date || "",
                startTime: it.startTime || "",
                endTime: it.endTime || "",
                project_ID: it.project_ID || "",
                projectDisplay: it.project ? `${it.project.projectCode || ""} - ${it.project.name || ""}`.trim() : "",
                hoursWorked: it.hoursWorked !== undefined && it.hoursWorked !== null ? String(it.hoursWorked) : "",
                taskDetails: it.taskDetails || "",
                description: it.description || "",
                type_code: it.type_code || null,
                status_code: it.status_code || oData.status_code || "DRAFT",
                consultant_ID: it.consultant_ID || oData.consultant_ID || ""
            }));

            oTs.setProperty("/header", {
                ID: oData.ID,
                timesheetNumber: oData.timesheetNumber || "",
                consultant_ID: oData.consultant_ID || "",
                billingType: oData.billingType || "HOURLY",
                week: oData.week || "",
                month: oData.month || "",
                status_code: oData.status_code || "DRAFT"
            });
            oTs.setProperty("/consultantDisplay", oData.consultant ? (oData.consultant.fullName || oData.consultant.employeeId || "") : "");
            oTs.setProperty("/items", aItems);
            this._recalculateTotal();
        },

        _autofillRows() {
            const oTs = this.getView().getModel("tsModel");
            const oHeader = oTs.getProperty("/header");
            const aItems = oTs.getProperty("/items") || [];
            const sType = oHeader.billingType || "HOURLY";
            const iExisting = aItems.length;

            if (sType === "WEEKLY") {
                let oStart = oHeader.week ? addDays(oHeader.week, 0) : addDays("", 0);
                if (!oHeader.week) {
                    const iDay = oStart.getUTCDay();
                    oStart.setUTCDate(oStart.getUTCDate() + (iDay === 0 ? -6 : 1 - iDay));
                }
                const iCount = iExisting === 0 ? 5 : 1;
                for (let i = 0; i < iCount; i++) {
                    const d = new Date(oStart);
                    d.setUTCDate(d.getUTCDate() + iExisting + i);
                    aItems.push({
                        ID: null, date: toIsoDate(d), startTime: "", endTime: "",
                        project_ID: "", projectDisplay: "", hoursWorked: "8.00",
                        taskDetails: "", description: "", type_code: null,
                        status_code: oHeader.status_code || "DRAFT", consultant_ID: oHeader.consultant_ID
                    });
                }
            } else if (sType === "MONTHLY") {
                const oBase = oHeader.month ? addDays(oHeader.month, 0) : addDays("", 0);
                const oFirst = new Date(Date.UTC(oBase.getUTCFullYear(), oBase.getUTCMonth(), 1));
                const iCount = iExisting === 0 ? 4 : 1;
                for (let i = 0; i < iCount; i++) {
                    const d = new Date(oFirst);
                    d.setUTCDate(d.getUTCDate() + (iExisting + i) * 7);
                    aItems.push({
                        ID: null, date: toIsoDate(d), startTime: "", endTime: "",
                        project_ID: "", projectDisplay: "", hoursWorked: "40.00",
                        taskDetails: "", description: "", type_code: null,
                        status_code: oHeader.status_code || "DRAFT", consultant_ID: oHeader.consultant_ID
                    });
                }
            } else {
                aItems.push({
                    ID: null, date: toIsoDate(new Date()), startTime: "09:00:00", endTime: "17:00:00",
                    project_ID: "", projectDisplay: "", hoursWorked: "8.00",
                    taskDetails: "", description: "", type_code: null,
                    status_code: oHeader.status_code || "DRAFT", consultant_ID: oHeader.consultant_ID
                });
            }

            oTs.setProperty("/items", aItems);
            this._recalculateTotal();
        },

        _recalculateTotal() {
            const oTs = this.getView().getModel("tsModel");
            const aItems = oTs.getProperty("/items") || [];
            const fSum = aItems.reduce((acc, it) => acc + (parseFloat(it.hoursWorked) || 0), 0);
            oTs.setProperty("/totalHours", fSum.toFixed(2));
        },

        onAddEntryRow() {
            const oUi = this.getView().getModel("ui");
            if (!oUi.getProperty("/editable")) {
                oUi.setProperty("/editable", true);
            }
            this._autofillRows();
        },

        onRemoveEntryRow(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("tsModel");
            if (!oCtx) return;
            const iIdx = parseInt(oCtx.getPath().split("/").pop(), 10);
            const oTs = this.getView().getModel("tsModel");
            const aItems = oTs.getProperty("/items") || [];
            const [oRemoved] = aItems.splice(iIdx, 1);
            if (oRemoved && oRemoved.ID) {
                this._aDeletedItemIds.push(oRemoved.ID);
            }
            oTs.setProperty("/items", aItems);
            this._recalculateTotal();
        },

        async onConsultantChange(oEvent) {
            const sId = oEvent.getSource().getSelectedKey();
            const oTs = this.getView().getModel("tsModel");
            const aCons = oTs.getProperty("/consultants") || [];
            const oFound = aCons.find((c) => c.ID === sId);
            if (oFound) {
                oTs.setProperty("/consultantDisplay", oFound.fullName || oFound.employeeId || "");
                if (oFound.billingType && this.getView().getModel("ui").getProperty("/isNew")) {
                    oTs.setProperty("/header/billingType", oFound.billingType);
                }
            }
            await this._loadAssignedProjects(sId).catch(() => {});
        },

        onBillingTypeChange() {
            this._recalculateTotal();
        },

        onEntryProjectChange(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("tsModel");
            if (!oCtx) return;
            const sProjId = oEvent.getSource().getSelectedKey();
            const aProjs = this.getView().getModel("tsModel").getProperty("/projects") || [];
            const oFound = aProjs.find((p) => p.ID === sProjId);
            this.getView().getModel("tsModel").setProperty(
                oCtx.getPath() + "/projectDisplay",
                oFound ? `${oFound.projectCode || ""} - ${oFound.name || ""}`.trim() : ""
            );
        },

        onTimeRangeChange(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("tsModel");
            if (!oCtx) return;
            const oRow = oCtx.getObject();
            const fStart = parseTimeToHours(oRow.startTime);
            const fEnd = parseTimeToHours(oRow.endTime);
            if (fStart !== null && fEnd !== null && fEnd > fStart) {
                this.getView().getModel("tsModel").setProperty(oCtx.getPath() + "/hoursWorked", (fEnd - fStart).toFixed(2));
                this._recalculateTotal();
            }
        },

        onHoursChange() {
            this._recalculateTotal();
        },

        onBackToList() { this.getRouter().navTo("TimesheetsList"); },
        onEdit() { this.getView().getModel("ui").setProperty("/editable", true); },

        onCancel() {
            const oUi = this.getView().getModel("ui");
            if (oUi.getProperty("/isNew")) {
                this.onBackToList();
                return;
            }
            this._aDeletedItemIds = [];
            oUi.setProperty("/editable", false);
            this.getView().setBusy(true);
            this._loadTimesheet(this._sKey)
                .catch((err) => MessageBox.error(err.message))
                .finally(() => this.getView().setBusy(false));
        },

        async onSave() {
            const oTs = this.getView().getModel("tsModel");
            const oUi = this.getView().getModel("ui");
            const oHeader = oTs.getProperty("/header");
            const aItems = oTs.getProperty("/items") || [];

            if (!oHeader.consultant_ID) {
                MessageBox.error("Please select a Consultant.");
                return;
            }

            const aCleanItems = aItems.map((it) => {
                const oItem = {
                    consultant_ID: oHeader.consultant_ID,
                    project_ID: it.project_ID || null,
                    date: it.date || null,
                    hoursWorked: it.hoursWorked ? Number(it.hoursWorked) : 0,
                    taskDetails: (it.taskDetails || "").trim(),
                    description: it.description || null,
                    type_code: it.type_code || null,
                    status_code: oHeader.status_code || "DRAFT"
                };
                if (oHeader.billingType === "HOURLY") {
                    oItem.startTime = it.startTime || null;
                    oItem.endTime = it.endTime || null;
                }
                if (it.ID) oItem.ID = it.ID;
                return oItem;
            });

            for (const oIt of aCleanItems) {
                if (!oIt.project_ID || !oIt.date || !oIt.taskDetails || oIt.hoursWorked <= 0) {
                    MessageBox.error("Each time entry requires Date, Project, Hours (> 0), and Task Details.");
                    return;
                }
            }

            this.getView().setBusy(true);
            try {
                if (oUi.getProperty("/isNew")) {
                    const oCreated = await this._apiFetch("/odata/v4/billing/TimesheetHeaders", {
                        method: "POST",
                        body: JSON.stringify({
                            consultant_ID: oHeader.consultant_ID,
                            billingType: oHeader.billingType,
                            week: oHeader.billingType === "WEEKLY" && oHeader.week ? oHeader.week : null,
                            month: oHeader.billingType === "MONTHLY" && oHeader.month ? oHeader.month : null,
                            status_code: "DRAFT",
                            items: aCleanItems
                        })
                    });
                    const oActivated = await this._apiFetch(
                        `/odata/v4/billing/TimesheetHeaders(ID=${oCreated.ID},IsActiveEntity=false)/BillingService.draftActivate`,
                        { method: "POST", body: JSON.stringify({}) }
                    );
                    MessageToast.show(`Timesheet ${oActivated.timesheetNumber || ""} created.`);
                    this.getRouter().navTo("TimesheetsObjectPage", { key: oActivated.ID }, true);
                } else {
                    const sId = oHeader.ID;
                    await this._ensureDraft(sId);

                    await this._apiFetch(
                        `/odata/v4/billing/TimesheetHeaders(ID=${sId},IsActiveEntity=false)`,
                        {
                            method: "PATCH",
                            body: JSON.stringify({
                                consultant_ID: oHeader.consultant_ID,
                                billingType: oHeader.billingType,
                                week: oHeader.billingType === "WEEKLY" && oHeader.week ? oHeader.week : null,
                                month: oHeader.billingType === "MONTHLY" && oHeader.month ? oHeader.month : null
                            })
                        }
                    );

                    // Remove any explicitly deleted rows + orphaned stale draft items not in current UI list
                    const oDraftState = await this._apiFetch(
                        `/odata/v4/billing/TimesheetHeaders(ID=${sId},IsActiveEntity=false)?$select=ID&$expand=items($select=ID)`
                    );
                    const oKeepIds = new Set(aCleanItems.filter((it) => it.ID).map((it) => it.ID));
                    const aDraftIdsToDelete = new Set(this._aDeletedItemIds);
                    for (const dIt of ((oDraftState && oDraftState.items) || [])) {
                        if (dIt.ID && !oKeepIds.has(dIt.ID)) {
                            aDraftIdsToDelete.add(dIt.ID);
                        }
                    }

                    for (const sDelId of aDraftIdsToDelete) {
                        await this._apiFetch(
                            `/odata/v4/billing/Timesheets(ID=${sDelId},IsActiveEntity=false)`,
                            { method: "DELETE" }
                        ).catch(() => {});
                    }

                    for (const oIt of aCleanItems) {
                        if (oIt.ID) {
                            const { ID, ...oPatch } = oIt;
                            await this._apiFetch(
                                `/odata/v4/billing/Timesheets(ID=${ID},IsActiveEntity=false)`,
                                { method: "PATCH", body: JSON.stringify(oPatch) }
                            );
                        } else {
                            await this._apiFetch(
                                `/odata/v4/billing/TimesheetHeaders(ID=${sId},IsActiveEntity=false)/items`,
                                { method: "POST", body: JSON.stringify(oIt) }
                            );
                        }
                    }

                    await this._apiFetch(
                        `/odata/v4/billing/TimesheetHeaders(ID=${sId},IsActiveEntity=false)/BillingService.draftActivate`,
                        { method: "POST", body: JSON.stringify({}) }
                    );

                    this._aDeletedItemIds = [];
                    oUi.setProperty("/editable", false);
                    MessageToast.show("Timesheet saved.");
                    await this._loadTimesheet(sId);
                }
            } catch (err) {
                MessageBox.error(err.message || "Save failed.");
            } finally {
                this.getView().setBusy(false);
            }
        },

        async _transitionStatus(sNewStatus, sLabel) {
            const sId = this.getView().getModel("tsModel").getProperty("/header/ID");
            if (!sId) return;
            this.getView().setBusy(true);
            try {
                await this._ensureDraft(sId);
                await this._apiFetch(
                    `/odata/v4/billing/TimesheetHeaders(ID=${sId},IsActiveEntity=false)`,
                    { method: "PATCH", body: JSON.stringify({ status_code: sNewStatus }) }
                );
                await this._apiFetch(
                    `/odata/v4/billing/TimesheetHeaders(ID=${sId},IsActiveEntity=false)/BillingService.draftActivate`,
                    { method: "POST", body: JSON.stringify({}) }
                );
                MessageToast.show(`Timesheet ${sLabel}.`);
                await this._loadTimesheet(sId);
            } catch (err) {
                MessageBox.error(err.message || `Failed to update status to ${sNewStatus}.`);
            } finally {
                this.getView().setBusy(false);
            }
        },

        onSubmitTimesheet() {
            MessageBox.confirm("Submit this timesheet for approval?", {
                onClose: (sAction) => {
                    if (sAction === MessageBox.Action.OK) {
                        this._transitionStatus("SUBMITTED", "submitted for approval");
                    }
                }
            });
        },

        onApproveTimesheet() {
            MessageBox.confirm("Approve this timesheet for billing?", {
                onClose: (sAction) => {
                    if (sAction === MessageBox.Action.OK) {
                        this._transitionStatus("APPROVED", "approved");
                    }
                }
            });
        },

        onRejectTimesheet() {
            MessageBox.confirm("Reject this timesheet and send it back for correction?", {
                onClose: (sAction) => {
                    if (sAction === MessageBox.Action.OK) {
                        this._transitionStatus("REJECTED", "rejected");
                    }
                }
            });
        },

        onExportEntriesCsv() {
            const oTs = this.getView().getModel("tsModel");
            const sNum = oTs.getProperty("/header/timesheetNumber") || "timesheet";
            const bHourly = oTs.getProperty("/header/billingType") === "HOURLY";
            const aItems = oTs.getProperty("/items") || [];

            const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
            const aHeaders = bHourly
                ? ["Date", "From Time", "To Time", "Project", "Hours", "Task Details"]
                : ["Date", "Project", "Hours", "Task Details"];
            const aLines = [aHeaders.map(esc).join(",")];
            for (const it of aItems) {
                const aRow = bHourly
                    ? [it.date, it.startTime, it.endTime, it.projectDisplay, it.hoursWorked, it.taskDetails]
                    : [it.date, it.projectDisplay, it.hoursWorked, it.taskDetails];
                aLines.push(aRow.map(esc).join(","));
            }

            const oBlob = new Blob([aLines.join("\n")], { type: "text/csv;charset=utf-8;" });
            const sUrl = URL.createObjectURL(oBlob);
            const oLink = document.createElement("a");
            oLink.href = sUrl;
            oLink.download = `${sNum}.csv`;
            document.body.appendChild(oLink);
            oLink.click();
            document.body.removeChild(oLink);
            URL.revokeObjectURL(sUrl);
        },

        onDelete() {
            const sId = this.getView().getModel("tsModel").getProperty("/header/ID");
            if (!sId) return;
            MessageBox.confirm("Delete this Timesheet?", {
                onClose: async (sAction) => {
                    if (sAction !== MessageBox.Action.OK) return;
                    this.getView().setBusy(true);
                    try {
                        await this._apiFetch(
                            `/odata/v4/billing/TimesheetHeaders(ID=${sId},IsActiveEntity=true)`,
                            { method: "DELETE" }
                        );
                        MessageToast.show("Timesheet deleted.");
                        this.onBackToList();
                    } catch (err) {
                        MessageBox.error(err.message || "Delete failed.");
                    } finally {
                        this.getView().setBusy(false);
                    }
                }
            });
        }
    });
});
