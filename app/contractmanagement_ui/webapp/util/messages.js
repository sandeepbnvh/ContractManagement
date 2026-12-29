sap.ui.define([
    "sap/ui/core/Messaging"
], function (Messaging) {
    "use strict";

    return {
        clearMessages(oCtrl) {
            Messaging.removeAllMessages();
            oCtrl._iLastMessageCount = 0;
            if (oCtrl._oMessagePopover && oCtrl._oMessagePopover.isOpen()) {
                oCtrl._oMessagePopover.close();
            }
            const oView = oCtrl.getView();
            if (oView) {
                oView.setBusy(false);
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

        findBatchError(oData) {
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
        }
    };
});
