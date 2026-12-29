sap.ui.define([
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/m/Dialog",
    "sap/m/Button",
    "sap/m/TextArea",
    "sap/m/Label",
    "sap/m/VBox"
], function (MessageBox, MessageToast, Dialog, Button, TextArea, Label, VBox) {
    "use strict";

    return {
        async postNote(oCtrl, sContent, sTitle = "Note") {
            const sTrimmed = (sContent || "").trim();
            if (!sTrimmed) return false;
            const oUser = oCtrl.getUsrData() || {};
            const oRes = await fetch("/odata/v4/collaboration/Notes", {
                method: "POST",
                headers: oCtrl.getAuthHeaders(),
                body: JSON.stringify({
                    refId: oCtrl._sCurrentRefId,
                    refType: oCtrl._sCollabRefType,
                    title: sTitle,
                    content: sTrimmed,
                    author: oUser.fullName || oUser.username || "User"
                })
            });
            if (oRes.ok) {
                MessageToast.show(`${sTitle} posted.`);
                oCtrl.loadCollaborationData(oCtrl._sCurrentRefId);
                return true;
            }
            MessageBox.error(`Could not post ${sTitle.toLowerCase()}.`);
            return false;
        },

        editNote(oCtrl, oEvent) {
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
                                headers: oCtrl.getAuthHeaders(),
                                body: JSON.stringify({ content: sContent })
                            });
                            if (oRes.ok) {
                                MessageToast.show("Note updated.");
                                oDialog.close();
                                oCtrl.loadCollaborationData(oCtrl._sCurrentRefId);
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
                endButton: new Button({ text: "Cancel", press: () => oDialog.close() }),
                afterClose: () => oDialog.destroy()
            });

            oCtrl.getView().addDependent(oDialog);
            oDialog.open();
        },

        deleteNote(oCtrl, oEvent) {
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
                            headers: oCtrl.getAuthHeaders(false)
                        });
                        if (oRes.ok) {
                            MessageToast.show("Note deleted.");
                            oCtrl.loadCollaborationData(oCtrl._sCurrentRefId);
                        } else {
                            MessageBox.error("Could not delete note.");
                        }
                    } catch (err) {
                        MessageBox.error(err.message || "Could not delete note.");
                    }
                }
            });
        }
    };
});
