sap.ui.define([], function () {
    "use strict";

    return {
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

        getNoteDateGroup(oContext) {
            const sIso = oContext && oContext.getProperty("createdAt");
            const sKey = sIso
                ? new Date(sIso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" })
                : "Recent";
            return { key: sKey, text: sKey };
        }
    };
});
