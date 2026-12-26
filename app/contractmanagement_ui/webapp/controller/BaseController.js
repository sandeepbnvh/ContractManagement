sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/core/routing/History",
    "sap/ui/core/Messaging",
    "sap/ui/core/message/Message",
    "sap/ui/core/library",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/m/MessagePopover",
    "sap/m/MessageItem",
    "sap/m/Dialog",
    "sap/m/Button",
    "sap/m/Input",
    "sap/m/Text",
    "sap/m/TextArea",
    "sap/m/Label",
    "sap/m/VBox",
    "sap/ui/comp/smartform/SmartForm",
    "sap/ui/comp/smartform/Group",
    "sap/ui/comp/smartform/GroupElement",
    "sap/ui/comp/smartfield/SmartField"
], function (Controller, History, Messaging, Message, coreLibrary, JSONModel, MessageBox, MessageToast, MessagePopover, MessageItem, Dialog, Button, Input, Text, TextArea, Label, VBox, SmartForm, Group, GroupElement, SmartField) {
    "use strict";

    const MessageType = coreLibrary.MessageType;

    return Controller.extend("contractmanagementui.controller.BaseController", {
        onInit() {},

        getRouter() {
            return this.getOwnerComponent().getRouter();
        },

        getModel(sName) {
            return this.getView().getModel(sName) || this.getOwnerComponent().getModel(sName);
        },

        setModel(oModel, sName) {
            return this.getView().setModel(oModel, sName);
        },

        getResourceBundle() {
            return this.getOwnerComponent().getModel("i18n").getResourceBundle();
        },

        getUsrData() {
            const sUser = localStorage.getItem("user_info");
            if (sUser) {
                try {
                    return JSON.parse(sUser);
                } catch {
                    return null;
                }
            }
            return null;
        },

        getAuthHeaders(bJson) {
            const sToken = localStorage.getItem("jwt_token");
            const oHeaders = {};
            if (bJson !== false) {
                oHeaders["Content-Type"] = "application/json";
            }
            if (sToken) {
                oHeaders["Authorization"] = "Bearer " + sToken;
            }
            return oHeaders;
        },

        formatStatusState(sStatus) {
            const s = (sStatus || "").toUpperCase();
            if (["ACTIVE", "APPROVED", "PAID", "COMPLETED", "BILLED", "CLOSED", "SUCCESS", "CREATE"].includes(s)) {
                return "Success";
            }
            if (["PENDING", "RECEIVED", "SUBMITTED", "PARTIALLY_PAID", "PLANNING", "IN_PROGRESS", "ON_HOLD", "BENCH", "ON_LEAVE", "UPDATE"].includes(s)) {
                return "Warning";
            }
            if (["REJECTED", "OVERDUE", "INACTIVE", "BLOCKED", "CANCELLED", "EXPIRED", "TERMINATED", "DELETE", "ERROR"].includes(s)) {
                return "Error";
            }
            if (["SENT"].includes(s)) {
                return "Information";
            }
            if (["DRAFT"].includes(s)) {
                return "None";
            }
            return "Information";
        },

        initObjectPageUX(sRefType, sRouteName, sEntityLabel) {
            this._sCollabRefType = sRefType;
            this._sObjectRoute = sRouteName;
            this._sEntityLabel = sEntityLabel;

            // Register SAP MessageManager model for live MessagePopover
            this.getView().setModel(Messaging.getMessageModel(), "message");
            this.getView().setModel(new JSONModel({
                notes: [],
                attachments: [],
                auditLogs: [],
                newNoteTitle: "",
                newNoteContent: "",
                auditRestricted: false,
                loading: false
            }), "collab");

            if (!this._oMessagePopover) {
                this._oMessagePopover = new MessagePopover({
                    items: {
                        path: "message>/",
                        template: new MessageItem({
                            type: "{message>type}",
                            title: "{message>message}",
                            subtitle: "{message>additionalText}",
                            description: "{message>description}"
                        })
                    }
                });
                this.getView().addDependent(this._oMessagePopover);
            }

            // Auto-open MessagePopover whenever new messages enter MessageManager
            if (!this._oMessageListBinding) {
                this._oMessageListBinding = Messaging.getMessageModel().bindList("/");
                this._iLastMessageCount = 0;
                this._oMessageListBinding.attachChange(() => {
                    const aMessages = Messaging.getMessageModel().getData() || [];
                    const iCount = aMessages.length;
                    const iPrev = this._iLastMessageCount || 0;
                    this._iLastMessageCount = iCount;

                    if (iCount > 0 && iCount > iPrev && !this._oMessagePopover.isOpen()) {
                        setTimeout(() => {
                            const oView = this.getView();
                            if (!oView || !oView.getDomRef() || !this._oMessagePopover || this._oMessagePopover.isOpen()) {
                                return;
                            }
                            const oMsgBtn = oView.byId("msgPopoverBtn");
                            if (oMsgBtn && oMsgBtn.getDomRef && oMsgBtn.getDomRef()) {
                                this._oMessagePopover.openBy(oMsgBtn);
                            }
                        }, 100);
                    } else if (iCount === 0 && this._oMessagePopover.isOpen()) {
                        this._oMessagePopover.close();
                    }
                });
            }
        },

        clearMessages() {
            Messaging.removeAllMessages();
            this._iLastMessageCount = 0;
            if (this._oMessagePopover && this._oMessagePopover.isOpen()) {
                this._oMessagePopover.close();
            }
            const oView = this.getView();
            if (oView) {
                oView.setBusy(false);
            }
        },

        onOpenMessagePopover(oEvent) {
            if (this._oMessagePopover) {
                this._oMessagePopover.toggle(oEvent.getSource());
            }
        },

        extractODataError(oError) {
            try {
                if (oError && oError.responseText) {
                    const oParsed = JSON.parse(oError.responseText);
                    const oErr = oParsed && oParsed.error;
                    if (oErr) {
                        const aDetails = oErr.innererror && oErr.innererror.errordetails;
                        if (Array.isArray(aDetails) && aDetails.length) {
                            return aDetails
                                .map((d) => (d && d.message && typeof d.message === "object" ? d.message.value : d && d.message))
                                .filter(Boolean)
                                .join("\n");
                        }
                        if (oErr.message && typeof oErr.message === "object") {
                            return oErr.message.value || JSON.stringify(oErr.message);
                        }
                        if (typeof oErr.message === "string") {
                            return oErr.message;
                        }
                    }
                }
            } catch {
                // fallback below
            }
            return (oError && oError.message) || "Save failed. Please review highlighted fields.";
        },

        extractSavedId(oData, oCtx) {
            if (oData) {
                if (oData.ID) return oData.ID;
                const aBatch = oData.__batchResponses;
                if (Array.isArray(aBatch)) {
                    for (const oBatch of aBatch) {
                        if (oBatch.data && oBatch.data.ID) return oBatch.data.ID;
                        const aChanges = oBatch.__changeResponses;
                        if (Array.isArray(aChanges)) {
                            for (const oChange of aChanges) {
                                if (oChange.data && oChange.data.ID) return oChange.data.ID;
                            }
                        }
                    }
                }
            }
            if (oCtx && oCtx.getProperty && oCtx.getProperty("ID")) {
                return oCtx.getProperty("ID");
            }
            return null;
        },

        _findBatchError(oData) {
            const aBatch = oData && oData.__batchResponses;
            if (!Array.isArray(aBatch)) return null;
            for (const oBatch of aBatch) {
                if (oBatch.response && Number(oBatch.response.statusCode) >= 400) {
                    return oBatch.response;
                }
                const aChanges = oBatch.__changeResponses;
                if (Array.isArray(aChanges)) {
                    for (const oChange of aChanges) {
                        if (oChange.response && Number(oChange.response.statusCode) >= 400) {
                            return oChange.response;
                        }
                    }
                }
            }
            return null;
        },

        onSaveObject(oEvent) {
            const oView = this.getView();
            const oModel = oView.getModel();
            const oUi = oView.getModel("ui");
            const bWasNew = oUi.getProperty("/isNew");
            const oCtx = oView.getBindingContext();
            const oSource = oEvent && oEvent.getSource ? oEvent.getSource() : null;

            this.clearMessages();

            if (!oModel || !oModel.hasPendingChanges()) {
                oView.setBusy(false);
                oUi.setProperty("/editable", false);
                MessageToast.show("No changes to save.");
                return;
            }

            const showSaveError = (oError) => {
                const sMsg = this.extractODataError(oError);
                Messaging.addMessages(new Message({
                    message: sMsg,
                    type: MessageType.Error,
                    additionalText: this._sEntityLabel || "Validation Error",
                    processor: oModel
                }));
                const oMsgBtn = oView.byId("msgPopoverBtn");
                if (oMsgBtn && this._oMessagePopover) {
                    this._oMessagePopover.openBy(oMsgBtn);
                } else if (oSource && this._oMessagePopover) {
                    this._oMessagePopover.openBy(oSource);
                } else {
                    MessageBox.error(sMsg);
                }
            };

            oView.setBusy(true);

            let bDone = false;
            const fnFinish = () => {
                if (bDone) return;
                bDone = true;
                oView.setBusy(false);
                if (oModel.detachBatchRequestCompleted) {
                    oModel.detachBatchRequestCompleted(fnFallback);
                    oModel.detachBatchRequestFailed(fnFallback);
                }
                if (oModel.detachRequestCompleted) {
                    oModel.detachRequestCompleted(fnFallback);
                    oModel.detachRequestFailed(fnFallback);
                }
                if (iSafetyTimer) {
                    clearTimeout(iSafetyTimer);
                }
            };
            const fnFallback = () => {
                // Ensure UI never remains busy if UI5 finishes the request without invoking submitChanges callbacks
                setTimeout(() => {
                    if (!bDone && (!oModel.hasPendingRequests || !oModel.hasPendingRequests())) {
                        fnFinish();
                    }
                }, 150);
            };
            const iSafetyTimer = setTimeout(() => {
                if (!bDone) {
                    fnFinish();
                    MessageToast.show("Request timed out or completed without response. Please refresh.");
                }
            }, 30000);

            if (oModel.attachBatchRequestCompleted) {
                oModel.attachBatchRequestCompleted(fnFallback);
                oModel.attachBatchRequestFailed(fnFallback);
            }
            if (oModel.attachRequestCompleted) {
                oModel.attachRequestCompleted(fnFallback);
                oModel.attachRequestFailed(fnFallback);
            }

            oModel.submitChanges({
                success: (oData) => {
                    try {
                        const oBatchErr = this._findBatchError(oData);
                        if (oBatchErr) {
                            showSaveError({ responseText: oBatchErr.body, message: oBatchErr.statusText });
                            return;
                        }
                        const sSavedId = this.extractSavedId(oData, oCtx);
                        MessageToast.show(`${this._sEntityLabel || "Record"} saved successfully.`);
                        oUi.setData({ editable: false, isNew: false });

                        if (bWasNew && sSavedId && this._sObjectRoute) {
                            this.getRouter().navTo(this._sObjectRoute, { key: sSavedId }, true);
                        } else if (sSavedId) {
                            this.loadCollaborationData(sSavedId);
                        }
                    } finally {
                        fnFinish();
                    }
                },
                error: (oError) => {
                    try {
                        showSaveError(oError);
                    } finally {
                        fnFinish();
                    }
                }
            });
        },

        onCancelObject(fnBackToList) {
            const oModel = this.getView().getModel();
            const oUi = this.getView().getModel("ui");
            const bIsNew = oUi.getProperty("/isNew");
            const doCancel = () => {
                this.clearMessages();
                oModel.resetChanges(undefined, true, true);
                if (bIsNew) {
                    if (typeof fnBackToList === "function") fnBackToList.call(this);
                } else {
                    oUi.setProperty("/editable", false);
                }
            };

            if (oModel && oModel.hasPendingChanges && oModel.hasPendingChanges()) {
                MessageBox.confirm("Discard unsaved changes?", {
                    title: "Unsaved Changes",
                    actions: [MessageBox.Action.OK, MessageBox.Action.CANCEL],
                    emphasizedAction: MessageBox.Action.CANCEL,
                    onClose: (sAction) => {
                        if (sAction === MessageBox.Action.OK) doCancel();
                    }
                });
            } else {
                doCancel();
            }
        },

        async loadCollaborationData(sRefId) {
            const oCollab = this.getView().getModel("collab");
            if (!oCollab || !sRefId || sRefId === "new") return;

            this._sCurrentRefId = sRefId;
            oCollab.setProperty("/loading", true);
            const oHeaders = this.getAuthHeaders();
            const sRefType = this._sCollabRefType || "";

            try {
                const [rNotes, rAttach, rAudit] = await Promise.all([
                    fetch(`/odata/v4/collaboration/Notes?$filter=refId eq ${sRefId} and refType eq '${sRefType}'&$orderby=createdAt desc`, { headers: oHeaders }),
                    fetch(`/odata/v4/collaboration/Attachments?$filter=refId eq ${sRefId} and refType eq '${sRefType}'&$select=ID,fileName,mimeType,size,uploadedBy,uploadedOn&$orderby=uploadedOn desc`, { headers: oHeaders }),
                    fetch(`/odata/v4/analytics/AuditLogs?$filter=objectID eq '${sRefId}'&$orderby=createdAt desc&$top=50`, { headers: oHeaders })
                ]);

                if (rNotes.ok) {
                    const d = await rNotes.json();
                    const aNotes = (d.value || []).map(n => {
                        const dt = n.createdAt ? new Date(n.createdAt) : null;
                        return Object.assign({}, n, {
                            createdAtDate: dt,
                            createdAtLabel: dt ? dt.toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""
                        });
                    });
                    oCollab.setProperty("/notes", aNotes);
                }
                if (rAttach.ok) {
                    const d = await rAttach.json();
                    oCollab.setProperty("/attachments", d.value || []);
                }
                if (rAudit.status === 403) {
                    oCollab.setProperty("/auditRestricted", true);
                    oCollab.setProperty("/auditLogs", []);
                } else if (rAudit.ok) {
                    const d = await rAudit.json();
                    oCollab.setProperty("/auditRestricted", false);
                    oCollab.setProperty("/auditLogs", d.value || []);
                }
            } catch {
                // Non-blocking: collaboration data is supplemental
            } finally {
                oCollab.setProperty("/loading", false);
            }
        },

        getNoteDateGroup(oContext) {
            const sIso = oContext && oContext.getProperty("createdAt");
            const sKey = sIso ? new Date(sIso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "Recent";
            return { key: sKey, text: sKey };
        },

        async onPostNote(oEvent) {
            const sContent = (oEvent.getParameter("value") || "").trim();
            if (!sContent) return;
            const oUser = this.getUsrData() || {};
            const oRes = await fetch("/odata/v4/collaboration/Notes", {
                method: "POST",
                headers: this.getAuthHeaders(),
                body: JSON.stringify({
                    refId: this._sCurrentRefId,
                    refType: this._sCollabRefType,
                    title: "Note",
                    content: sContent,
                    author: oUser.fullName || oUser.username || "User"
                })
            });
            if (oRes.ok) {
                MessageToast.show("Note posted.");
                this.loadCollaborationData(this._sCurrentRefId);
            } else {
                MessageBox.error("Could not post note.");
            }
        },

        onTimelineCustomAction(oEvent) {
            const sKey = oEvent.getParameter("key");
            if (sKey === "Edit") {
                this.onEditNote(oEvent);
            } else if (sKey === "Delete") {
                this.onDeleteNote(oEvent);
            }
        },

        async onReplyNote(oEvent) {
            const sText = (oEvent.getParameter("value") || "").trim();
            if (!sText) return;
            const oCtx = oEvent.getSource().getBindingContext("collab");
            const sOrigAuthor = (oCtx && oCtx.getProperty("author")) || "";
            const oUser = this.getUsrData() || {};
            const oRes = await fetch("/odata/v4/collaboration/Notes", {
                method: "POST",
                headers: this.getAuthHeaders(),
                body: JSON.stringify({
                    refId: this._sCurrentRefId,
                    refType: this._sCollabRefType,
                    title: "Reply",
                    content: sOrigAuthor ? `@${sOrigAuthor}: ${sText}` : sText,
                    author: oUser.fullName || oUser.username || "User"
                })
            });
            if (oRes.ok) {
                MessageToast.show("Reply posted.");
                this.loadCollaborationData(this._sCurrentRefId);
            } else {
                MessageBox.error("Could not post reply.");
            }
        },

        onEditNote(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("collab");
            const oNote = oCtx && oCtx.getObject();
            if (!oNote || !oNote.ID) return;

            const oContentArea = new TextArea({ value: oNote.content || "", rows: 4, width: "100%", growing: true });

            const oDialog = new Dialog({
                title: "Edit Note",
                contentWidth: "30rem",
                content: [
                    new VBox({
                        items: [
                            new Label({ text: "Note", labelFor: oContentArea }),
                            oContentArea
                        ]
                    }).addStyleClass("sapUiSmallMargin")
                ],
                beginButton: new Button({
                    text: "Save",
                    type: "Emphasized",
                    press: async () => {
                        const sContent = (oContentArea.getValue() || "").trim();
                        if (!sContent) {
                            MessageToast.show("Note text cannot be empty.");
                            return;
                        }
                        oDialog.setBusy(true);
                        try {
                            const oRes = await fetch(`/odata/v4/collaboration/Notes(${oNote.ID})`, {
                                method: "PATCH",
                                headers: this.getAuthHeaders(),
                                body: JSON.stringify({ content: sContent })
                            });
                            if (oRes.ok) {
                                MessageToast.show("Note updated.");
                                oDialog.close();
                                this.loadCollaborationData(this._sCurrentRefId);
                            } else {
                                MessageBox.error("Could not update note.");
                            }
                        } catch (err) {
                            MessageBox.error(err.message || "Could not update note.");
                        } finally {
                            oDialog.setBusy(false);
                        }
                    }
                }),
                endButton: new Button({
                    text: "Cancel",
                    press: () => oDialog.close()
                }),
                afterClose: () => oDialog.destroy()
            });

            this.getView().addDependent(oDialog);
            oDialog.open();
        },

        onDeleteNote(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("collab");
            const oNote = oCtx && oCtx.getObject();
            if (!oNote || !oNote.ID) return;

            MessageBox.confirm("Delete this note?", {
                title: "Confirm Delete",
                actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
                emphasizedAction: MessageBox.Action.CANCEL,
                onClose: async (sAction) => {
                    if (sAction !== MessageBox.Action.DELETE) return;
                    try {
                        const oRes = await fetch(`/odata/v4/collaboration/Notes(${oNote.ID})`, {
                            method: "DELETE",
                            headers: this.getAuthHeaders(false)
                        });
                        if (oRes.ok) {
                            MessageToast.show("Note deleted.");
                            this.loadCollaborationData(this._sCurrentRefId);
                        } else {
                            MessageBox.error("Could not delete note.");
                        }
                    } catch (err) {
                        MessageBox.error(err.message || "Could not delete note.");
                    }
                }
            });
        },

        async onAddNote() {
            const oCollab = this.getView().getModel("collab");
            const sTitle = (oCollab.getProperty("/newNoteTitle") || "").trim();
            const sContent = (oCollab.getProperty("/newNoteContent") || "").trim();
            if (!sContent) {
                MessageToast.show("Please enter note text.");
                return;
            }
            const oUser = this.getUsrData() || {};
            const oRes = await fetch("/odata/v4/collaboration/Notes", {
                method: "POST",
                headers: this.getAuthHeaders(),
                body: JSON.stringify({
                    refId: this._sCurrentRefId,
                    refType: this._sCollabRefType,
                    title: sTitle || "Note",
                    content: sContent,
                    author: oUser.username || "User"
                })
            });
            if (oRes.ok) {
                oCollab.setProperty("/newNoteTitle", "");
                oCollab.setProperty("/newNoteContent", "");
                MessageToast.show("Note added.");
                this.loadCollaborationData(this._sCurrentRefId);
            } else {
                MessageBox.error("Could not save note.");
            }
        },

        onUploadAttachmentChange(oEvent) {
            const oFile = oEvent.getParameter("files") && oEvent.getParameter("files")[0];
            if (!oFile || !this._sCurrentRefId) return;
            const MAX_BYTES = 10 * 1024 * 1024;
            if (oFile.size > MAX_BYTES) {
                MessageBox.error(`File "${oFile.name}" is too large (${(oFile.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 10 MB.`);
                return;
            }
            const oUser = this.getUsrData() || {};
            const oCollab = this.getView().getModel("collab");
            const oReader = new FileReader();
            oReader.onload = async (e) => {
                if (oCollab) oCollab.setProperty("/loading", true);
                try {
                    const sBase64 = (e.target.result || "").split(",")[1] || "";
                    const oRes = await fetch("/odata/v4/collaboration/Attachments", {
                        method: "POST",
                        headers: this.getAuthHeaders(),
                        body: JSON.stringify({
                            refId: this._sCurrentRefId,
                            refType: this._sCollabRefType,
                            fileName: oFile.name,
                            mimeType: oFile.type || "application/octet-stream",
                            size: oFile.size || 0,
                            content: sBase64,
                            uploadedBy: oUser.username || "User",
                            uploadedOn: new Date().toISOString()
                        })
                    });
                    if (oRes.ok) {
                        MessageToast.show(`Uploaded ${oFile.name}`);
                        this.loadCollaborationData(this._sCurrentRefId);
                    } else {
                        const sErrText = await oRes.text().catch(() => "");
                        const sMsg = this.extractODataError({ responseText: sErrText, message: `Upload failed (HTTP ${oRes.status}).` });
                        MessageBox.error(sMsg);
                    }
                } catch (err) {
                    MessageBox.error(err.message || "Upload failed.");
                } finally {
                    if (oCollab) oCollab.setProperty("/loading", false);
                }
            };
            oReader.readAsDataURL(oFile);
        },

        async onDeleteAttachment(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("collab");
            const sId = oCtx && oCtx.getProperty("ID");
            if (!sId) return;
            const oRes = await fetch(`/odata/v4/collaboration/Attachments(${sId})`, {
                method: "DELETE",
                headers: this.getAuthHeaders(false)
            });
            if (oRes.ok) {
                MessageToast.show("Attachment removed.");
                this.loadCollaborationData(this._sCurrentRefId);
            } else {
                MessageBox.error("Could not delete attachment.");
            }
        },

        onDeleteSelectedRows(sTableId, sSvcPath, sEntitySet) {
            const oView = this.getView();
            const oSmartTable = oView.byId(sTableId);
            const oInnerTable = oSmartTable && oSmartTable.getTable();
            let aObjs = [];
            if (oInnerTable && typeof oInnerTable.getSelectedIndices === "function") {
                // sap.ui.table.Table (Grid Table)
                aObjs = oInnerTable.getSelectedIndices()
                    .map(i => oInnerTable.getContextByIndex(i))
                    .map(ctx => ctx && ctx.getObject())
                    .filter(o => o && o.ID);
            } else {
                // sap.m.Table (Responsive Table)
                const aSelected = (oInnerTable && oInnerTable.getSelectedItems && oInnerTable.getSelectedItems()) || [];
                aObjs = aSelected.map(item => item.getBindingContext() && item.getBindingContext().getObject()).filter(o => o && o.ID);
            }
            if (!aObjs.length) {
                MessageToast.show("Select one or more rows first.");
                return;
            }
            const oMeta = this._getDraftRootMeta(sEntitySet);

            MessageBox.confirm(`Delete ${aObjs.length} selected record(s)?`, {
                title: "Confirm Delete",
                actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
                emphasizedAction: MessageBox.Action.CANCEL,
                onClose: async (sAction) => {
                    if (sAction !== MessageBox.Action.DELETE) return;
                    oView.setBusy(true);
                    let iOk = 0, iFail = 0;
                    for (const oObj of aObjs) {
                        try {
                            const sSvc = (oMeta && oMeta.svc) || sSvcPath;
                            const oRes = await fetch(`/odata/v4/${sSvc}/${sEntitySet}(${oObj.ID})`, {
                                method: "DELETE",
                                headers: this.getAuthHeaders(false)
                            });
                            if (oRes.ok) iOk++; else iFail++;
                        } catch {
                            iFail++;
                        }
                    }
                    oView.setBusy(false);
                    if (oInnerTable && oInnerTable.clearSelection) oInnerTable.clearSelection();
                    if (oInnerTable && oInnerTable.removeSelections) oInnerTable.removeSelections(true);
                    if (oSmartTable.rebindTable) oSmartTable.rebindTable(true);
                    if (iFail === 0) {
                        MessageToast.show(`Deleted ${iOk} record(s).`);
                    } else {
                        MessageBox.warning(`Deleted ${iOk} record(s); ${iFail} failed.`);
                    }
                }
            });
        },

        hideRateColumnsForConsultant(sTableId) {
            const oUsr = this.getUsrData();
            const sRole = (oUsr && oUsr.Role ? String(oUsr.Role) : "").toUpperCase();
            if (sRole !== "CONSULTANT") return;
            const oSmartTable = this.getView().byId(sTableId);
            if (!oSmartTable) return;
            const aRateFields = ["buyRate", "sellRate", "customBuyRate", "customSellRate"];
            const aExistingIgnored = (oSmartTable.getIgnoredFields && oSmartTable.getIgnoredFields() || "")
                .split(",").map(s => s.trim()).filter(Boolean);
            const aMergedIgnored = [...new Set([...aExistingIgnored, ...aRateFields])];
            if (oSmartTable.setIgnoredFields) {
                oSmartTable.setIgnoredFields(aMergedIgnored.join(","));
            }
            if (oSmartTable.getInitiallyVisibleFields && oSmartTable.setInitiallyVisibleFields) {
                const aVisible = (oSmartTable.getInitiallyVisibleFields() || "")
                    .split(",").map(s => s.trim()).filter(f => f && !aRateFields.includes(f));
                oSmartTable.setInitiallyVisibleFields(aVisible.join(","));
            }
            const fnHideInner = () => {
                const oInner = oSmartTable.getTable && oSmartTable.getTable();
                if (!oInner || !oInner.getColumns) return;
                for (const oCol of oInner.getColumns()) {
                    const oP13n = oCol.data && oCol.data("p13nData");
                    const sProp = oP13n && oP13n.leadingProperty;
                    if (sProp && aRateFields.includes(sProp) && oCol.setVisible) {
                        oCol.setVisible(false);
                    }
                }
            };
            if (oSmartTable.attachInitialise) {
                oSmartTable.attachInitialise(fnHideInner);
            }
            if (oSmartTable.attachBeforeRebindTable) {
                oSmartTable.attachBeforeRebindTable(fnHideInner);
            }
        },

        onRefreshCollaboration() {
            if (this._sCurrentRefId) {
                this.loadCollaborationData(this._sCurrentRefId);
            }
        },

        _getDraftRootMeta(sEntitySet) {
            const MAP = {
                ProjectAssignments:    { svc: "master-data", root: "Consultants",       srvName: "MasterDataService",  rootKey: "consultant_ID",       nav: "assignments" },
                CustomerContractItems: { svc: "contracts",   root: "CustomerContracts", srvName: "ContractingService", rootKey: "contract_ID",         nav: "items" },
                CustomerPOs:           { svc: "contracts",   root: "CustomerContracts", srvName: "ContractingService", rootKey: "customerContract_ID", nav: "customerPOs" },
                CustomerPOItems:       { svc: "contracts",   root: "CustomerContracts", srvName: "ContractingService", rootKey: null,                  nav: "items", parentNav: "customerPOs", parentEntity: "CustomerPOs", parentFk: "po_ID", grandKey: "customerContract_ID" },
                VendorContractItems:   { svc: "contracts",   root: "VendorContracts",   srvName: "ContractingService", rootKey: "contract_ID",         nav: "items" },
                VendorPOs:             { svc: "contracts",   root: "VendorContracts",   srvName: "ContractingService", rootKey: "vendorContract_ID",   nav: "vendorPOs" },
                VendorPOItems:         { svc: "contracts",   root: "VendorContracts",   srvName: "ContractingService", rootKey: null,                  nav: "items", parentNav: "vendorPOs", parentEntity: "VendorPOs", parentFk: "po_ID", grandKey: "vendorContract_ID" },
                CustomerInvoiceItems:  { svc: "billing",     root: "CustomerInvoices",  srvName: "BillingService",     rootKey: "invoice_ID",          nav: "items" },
                VendorInvoiceItems:    { svc: "billing",     root: "VendorInvoices",    srvName: "BillingService",     rootKey: "invoice_ID",          nav: "items" },
                Timesheets:            { svc: "billing",     root: "TimesheetHeaders",  srvName: "BillingService",     rootKey: "header_ID",           nav: "items" }
            };
            return MAP[sEntitySet] || null;
        },

        _cleanChildPayload(oRaw, aFields, sParentFk, sParentId) {
            const oPayload = {};
            const aAllow = new Set(aFields);
            if (sParentFk) aAllow.add(sParentFk);
            for (const sKey of aAllow) {
                let v = oRaw[sKey];
                if (v === undefined || v === null || v === "") continue;
                if (v instanceof Date) {
                    v = v.toISOString().slice(0, 10);
                } else if (typeof v === "string" && /^\/Date\((\d+)\)\/$/.test(v)) {
                    v = new Date(Number(RegExp.$1)).toISOString().slice(0, 10);
                }
                oPayload[sKey] = v;
            }
            if (sParentFk && sParentId && !oPayload[sParentFk]) {
                oPayload[sParentFk] = sParentId;
            }
            return oPayload;
        },

        async _executeDraftChildWrite(_oMeta, _sRootId, sTargetPath, sMethod, oPayload) {
            const oHeaders = this.getAuthHeaders();
            const rWrite = await fetch(sTargetPath, {
                method: sMethod,
                headers: sMethod === "DELETE" ? this.getAuthHeaders(false) : oHeaders,
                body: sMethod === "DELETE" ? undefined : JSON.stringify(oPayload)
            });
            if (!rWrite.ok) {
                const sErr = await rWrite.text().catch(() => "");
                throw new Error(this.extractODataError({ responseText: sErr, message: `${sMethod} failed (${rWrite.status})` }));
            }
        },

        openChildCreateDialog(sTableId, sEntitySet, sTitle, sParentFk, aFields, oDefaults) {
            const oView = this.getView();
            const oModel = oView.getModel();
            const oParentCtx = oView.getBindingContext();
            const sParentId = oParentCtx && oParentCtx.getProperty("ID");
            if (!sParentId) {
                MessageToast.show("Please save the parent record first.");
                return;
            }

            const oProps = Object.assign({}, oDefaults || {});
            if (sParentFk) {
                oProps[sParentFk] = sParentId;
            }
            const oNewCtx = oModel.createEntry("/" + sEntitySet, { properties: oProps });

            const oGroup = new Group({ label: sTitle });
            for (const sField of aFields) {
                const oField = new SmartField({
                    value: `{${sField}}`,
                    textInEditModeSource: (sField.endsWith("_ID") || sField.endsWith("_code")) ? "ValueList" : "None"
                });
                oGroup.addGroupElement(new GroupElement({ elements: [oField] }));
            }

            const oForm = new SmartForm({
                editable: true,
                groups: [oGroup]
            });

            const oDialog = new Dialog({
                title: sTitle,
                contentWidth: "34rem",
                resizable: true,
                draggable: true,
                content: [oForm],
                beginButton: new Button({
                    text: "Save",
                    type: "Emphasized",
                    press: async () => {
                        const oMeta = this._getDraftRootMeta(sEntitySet);
                        const oRaw = oNewCtx.getObject() || {};
                        const oPayload = this._cleanChildPayload(oRaw, aFields, sParentFk, sParentId);

                        if (oMeta) {
                            let sRootId = oMeta.rootKey ? oPayload[oMeta.rootKey] : oParentCtx.getProperty(oMeta.grandKey);
                            if (!sRootId) {
                                MessageBox.error(`Please select the required parent reference before saving.`);
                                return;
                            }
                            let sTarget = `/odata/v4/${oMeta.svc}/${oMeta.root}(${sRootId})/${oMeta.nav}`;
                            if (oMeta.parentNav && oMeta.parentEntity) {
                                sTarget = `/odata/v4/${oMeta.svc}/${oMeta.parentEntity}(${sParentId})/${oMeta.nav}`;
                            }
                            // Remove the draft root FK from the nested POST payload (it's implied by the URL)
                            if (oMeta.rootKey) delete oPayload[oMeta.rootKey];
                            if (oMeta.parentFk) delete oPayload[oMeta.parentFk];

                            oDialog.setBusy(true);
                            try {
                                await this._executeDraftChildWrite(oMeta, sRootId, sTarget, "POST", oPayload);
                                oModel.deleteCreatedEntry(oNewCtx);
                                MessageToast.show(`${sTitle} saved.`);
                                oDialog.close();
                                const oSmartTable = oView.byId(sTableId);
                                if (oSmartTable && oSmartTable.rebindTable) {
                                    oSmartTable.rebindTable(true);
                                }
                            } catch (oErr) {
                                MessageBox.error(oErr.message || "Save failed.");
                            } finally {
                                oDialog.setBusy(false);
                            }
                            return;
                        }

                        oDialog.setBusy(true);
                        oModel.submitChanges({
                            success: (oData) => {
                                oDialog.setBusy(false);
                                const oBatchErr = this._findBatchError(oData);
                                if (oBatchErr) {
                                    MessageBox.error(this.extractODataError({ responseText: oBatchErr.body, message: oBatchErr.statusText }));
                                    return;
                                }
                                MessageToast.show(`${sTitle} saved.`);
                                oDialog.close();
                                const oSmartTable = oView.byId(sTableId);
                                if (oSmartTable && oSmartTable.rebindTable) {
                                    oSmartTable.rebindTable(true);
                                }
                            },
                            error: (oErr) => {
                                oDialog.setBusy(false);
                                MessageBox.error(this.extractODataError(oErr));
                            }
                        });
                    }
                }),
                endButton: new Button({
                    text: "Cancel",
                    press: () => {
                        oModel.deleteCreatedEntry(oNewCtx);
                        oDialog.close();
                    }
                }),
                afterClose: () => oDialog.destroy()
            });

            oView.addDependent(oDialog);
            oDialog.setBindingContext(oNewCtx);
            oDialog.open();
        },

        onDeleteChildTableRow(oEvent) {
            const oView = this.getView();
            const oModel = oView.getModel();
            const sTableId = oEvent.getSource().data("tableId");
            const oSmartTable = oView.byId(sTableId);
            const oInnerTable = oSmartTable && oSmartTable.getTable();
            const oSelected = oInnerTable && oInnerTable.getSelectedItem && oInnerTable.getSelectedItem();
            if (!oSelected) {
                MessageToast.show("Select a row to remove.");
                return;
            }
            const oCtx = oSelected.getBindingContext();
            if (!oCtx) return;
            const sEntitySet = oSmartTable.getEntitySet();
            const oMeta = this._getDraftRootMeta(sEntitySet);
            const oRow = oCtx.getObject() || {};
            const sChildId = oRow.ID;
            const oParentCtx = oView.getBindingContext();

            MessageBox.confirm("Remove the selected record?", {
                onClose: async (sAction) => {
                    if (sAction !== MessageBox.Action.OK) return;
                    if (oMeta && sChildId) {
                        const sRootId = oMeta.rootKey ? (oRow[oMeta.rootKey] || (oParentCtx && oParentCtx.getProperty("ID"))) : (oParentCtx && oParentCtx.getProperty(oMeta.grandKey));
                        const sDelUrl = `/odata/v4/${oMeta.svc}/${sEntitySet}(${sChildId})`;
                        oView.setBusy(true);
                        try {
                            await this._executeDraftChildWrite(oMeta, sRootId, sDelUrl, "DELETE");
                            MessageToast.show("Removed.");
                            if (oSmartTable.rebindTable) oSmartTable.rebindTable(true);
                        } catch (oErr) {
                            MessageBox.error(oErr.message || "Delete failed.");
                        } finally {
                            oView.setBusy(false);
                        }
                        return;
                    }
                    oView.setBusy(true);
                    oModel.remove(oCtx.getPath(), {
                        success: () => {
                            oView.setBusy(false);
                            MessageToast.show("Removed.");
                            if (oSmartTable.rebindTable) oSmartTable.rebindTable(true);
                        },
                        error: (oErr) => {
                            oView.setBusy(false);
                            MessageBox.error(this.extractODataError(oErr));
                        }
                    });
                }
            });
        },

        runWorkflowAction({ title, message, url, requireReason = false, extraInputs = [], onSuccess }) {
            const aItems = [new Text({ text: message || "Confirm this action?" })];
            const oReason = requireReason ? new TextArea({ placeholder: "Enter reason (required)...", rows: 3, width: "100%" }) : null;
            const mExtras = {};
            for (const inp of extraInputs) {
                aItems.push(new Label({ text: inp.label, required: !!inp.required }));
                const oCtrl = new Input({ type: inp.type || "Text", placeholder: inp.placeholder || "", width: "100%" });
                mExtras[inp.key] = { ctrl: oCtrl, cfg: inp };
                aItems.push(oCtrl);
            }
            if (oReason) {
                aItems.push(new Label({ text: "Reason", required: true }));
                aItems.push(oReason);
            }

            const oDlg = new Dialog({
                title: title || "Confirm Action",
                contentWidth: "28rem",
                content: new VBox({ items: aItems }).addStyleClass("sapUiSmallMargin"),
                beginButton: new Button({
                    text: "Confirm",
                    type: "Emphasized",
                    press: async () => {
                        const oPayload = {};
                        if (oReason) {
                            const sReason = (oReason.getValue() || "").trim();
                            if (!sReason) {
                                MessageBox.error("Please provide a reason.");
                                return;
                            }
                            oPayload.reason = sReason;
                        }
                        for (const [k, entry] of Object.entries(mExtras)) {
                            const val = (entry.ctrl.getValue() || "").trim();
                            if (entry.cfg.required && !val) {
                                MessageBox.error(`Please enter ${entry.cfg.label}.`);
                                return;
                            }
                            oPayload[k] = entry.cfg.type === "Number" ? Number(val) : val;
                        }
                        try {
                            this.getView().setBusy(true);
                            const sToken = localStorage.getItem("jwt_token") || "";
                            const res = await fetch(url, {
                                method: "POST",
                                headers: { "Content-Type": "application/json", Authorization: "Bearer " + sToken },
                                body: JSON.stringify(oPayload)
                            });
                            const data = await res.json().catch(() => ({}));
                            this.getView().setBusy(false);
                            if (!res.ok) {
                                throw new Error((data && data.error && data.error.message) || "Action failed.");
                            }
                            oDlg.close();
                            MessageToast.show(`${title} completed.`);
                            if (typeof onSuccess === "function") onSuccess(data);
                            const oModel = this.getView().getModel();
                            if (oModel && typeof oModel.refresh === "function") oModel.refresh(true);
                        } catch (err) {
                            this.getView().setBusy(false);
                            MessageBox.error((err && err.message) || "Action failed.");
                        }
                    }
                }),
                endButton: new Button({ text: "Cancel", press: () => oDlg.close() }),
                afterClose: () => oDlg.destroy()
            });
            oDlg.open();
        },

        onNavBack() {
            const sPreviousHash = History.getInstance().getPreviousHash();
            if (sPreviousHash !== undefined) {
                window.history.go(-1);
            } else {
                this.getRouter().navTo("dashboard", {}, true);
            }
        },

        logout() {
            const oUser = this.getUsrData();
            const sUsername = oUser && oUser.username;
            if (sUsername) {
                try {
                    localStorage.removeItem(`profile_pic_${sUsername}`);
                    localStorage.removeItem(`ciq_chats_${sUsername}`);
                } catch {
                    // ignore storage errors
                }
            }
            localStorage.removeItem("jwt_token");
            localStorage.removeItem("user_info");
            document.cookie = "jwt_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
            MessageToast.show("Logged out successfully.");
            this.getRouter().navTo("Login");
        }
    });
});
