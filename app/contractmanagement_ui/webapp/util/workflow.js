sap.ui.define([
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/m/Dialog",
    "sap/m/Button",
    "sap/m/Input",
    "sap/m/Text",
    "sap/m/TextArea",
    "sap/m/Label",
    "sap/m/VBox"
], function (MessageBox, MessageToast, Dialog, Button, Input, Text, TextArea, Label, VBox) {
    "use strict";

    return {
        runWorkflowAction(oCtrl, { title, message, url, requireReason = false, extraInputs = [], onSuccess }) {
            const aItems = [new Text({ text: message || "Confirm this action?" })];
            const oReason = requireReason ? new TextArea({ placeholder: "Enter reason (required)...", rows: 3, width: "100%" }) : null;
            const mExtras = {};
            for (const inp of extraInputs) {
                aItems.push(new Label({ text: inp.label, required: !!inp.required }));
                const oCtrlInput = new Input({ type: inp.type || "Text", placeholder: inp.placeholder || "", width: "100%" });
                mExtras[inp.key] = { ctrl: oCtrlInput, cfg: inp };
                aItems.push(oCtrlInput);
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
                            oCtrl.getView().setBusy(true);
                            const res = await fetch(url, {
                                method: "POST",
                                headers: oCtrl.getAuthHeaders(),
                                body: JSON.stringify(oPayload)
                            });
                            const data = await res.json().catch(() => ({}));
                            oCtrl.getView().setBusy(false);
                            if (!res.ok) {
                                throw new Error((data && data.error && data.error.message) || "Action failed.");
                            }
                            oDlg.close();
                            MessageToast.show(`${title} completed.`);
                            if (typeof onSuccess === "function") onSuccess(data);
                            const oModel = oCtrl.getView().getModel();
                            if (oModel && typeof oModel.refresh === "function") oModel.refresh(true);
                        } catch (err) {
                            oCtrl.getView().setBusy(false);
                            MessageBox.error((err && err.message) || "Action failed.");
                        }
                    }
                }),
                endButton: new Button({ text: "Cancel", press: () => oDlg.close() }),
                afterClose: () => oDlg.destroy()
            });
            oDlg.open();
        }
    };
});
