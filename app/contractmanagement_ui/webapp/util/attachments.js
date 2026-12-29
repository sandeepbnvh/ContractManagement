sap.ui.define([
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], function (MessageBox, MessageToast) {
    "use strict";

    const MAX_BYTES = 10 * 1024 * 1024;

    return {
        uploadAttachment(oCtrl, oEvent) {
            const oFile = oEvent.getParameter("files") && oEvent.getParameter("files")[0];
            if (!oFile || !oCtrl._sCurrentRefId) return;
            if (oFile.size > MAX_BYTES) {
                MessageBox.error(`File "${oFile.name}" is too large (${(oFile.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 10 MB.`);
                return;
            }
            const oUser = oCtrl.getUsrData() || {};
            const oCollab = oCtrl.getView().getModel("collab");
            const oReader = new FileReader();
            oReader.onload = async (e) => {
                if (oCollab) oCollab.setProperty("/loading", true);
                try {
                    const sBase64 = (e.target.result || "").split(",")[1] || "";
                    const oRes = await fetch("/odata/v4/collaboration/Attachments", {
                        method: "POST",
                        headers: oCtrl.getAuthHeaders(),
                        body: JSON.stringify({
                            refId: oCtrl._sCurrentRefId,
                            refType: oCtrl._sCollabRefType,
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
                        oCtrl.loadCollaborationData(oCtrl._sCurrentRefId);
                    } else {
                        const sErrText = await oRes.text().catch(() => "");
                        const sMsg = oCtrl.extractODataError({ responseText: sErrText, message: `Upload failed (HTTP ${oRes.status}).` });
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

        async deleteAttachment(oCtrl, oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("collab");
            const sId = oCtx && oCtx.getProperty("ID");
            if (!sId) return;
            const oRes = await fetch(`/odata/v4/collaboration/Attachments(${sId})`, {
                method: "DELETE",
                headers: oCtrl.getAuthHeaders(false)
            });
            if (oRes.ok) {
                MessageToast.show("Attachment removed.");
                oCtrl.loadCollaborationData(oCtrl._sCurrentRefId);
            } else {
                MessageBox.error("Could not delete attachment.");
            }
        }
    };
});
