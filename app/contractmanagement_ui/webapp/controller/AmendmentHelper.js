sap.ui.define([
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/m/Dialog",
    "sap/m/Button",
    "sap/m/Input",
    "sap/m/Text",
    "sap/m/TextArea",
    "sap/m/Label",
    "sap/m/Select",
    "sap/m/VBox",
    "sap/m/SelectDialog",
    "sap/m/StandardListItem",
    "sap/ui/core/Item",
    "sap/ui/model/json/JSONModel"
], function (MessageBox, MessageToast, Dialog, Button, Input, Text, TextArea, Label, Select, VBox, SelectDialog, StandardListItem, CoreItem, JSONModel) {
    "use strict";

    function formatSnapshotText(oAmd) {
        try {
            const oBefore = oAmd.beforeSnapshot ? JSON.parse(oAmd.beforeSnapshot) : null;
            const oAfter = oAmd.afterSnapshot ? JSON.parse(oAmd.afterSnapshot) : null;
            if (oBefore && oAfter) {
                const nBeforeVal = oBefore.header?.totalValue ?? oBefore.header?.valueLimit ?? "-";
                const nAfterVal = oAfter.header?.totalValue ?? oAfter.header?.valueLimit ?? "-";
                const sBeforeEnd = oBefore.header?.endDate || "-";
                const sAfterEnd = oAfter.header?.endDate || "-";
                return `Value: ${nBeforeVal} → ${nAfterVal} | End: ${sBeforeEnd} → ${sAfterEnd} | Items: ${oBefore.items?.length ?? 0} → ${oAfter.items?.length ?? 0}`;
            }
        } catch {
            // Fall through to summary fields when snapshots are unavailable
        }
        const aParts = [];
        if (oAmd.proposedValue != null) aParts.push(`Proposed Value: ${oAmd.proposedValue}`);
        if (oAmd.proposedEndDate) aParts.push(`Proposed End: ${oAmd.proposedEndDate}`);
        if (oAmd.proposedDescription) aParts.push(`Description: ${oAmd.proposedDescription}`);
        return aParts.length ? aParts.join(" | ") : "No header changes";
    }

    function formatItemsSummary(aItems) {
        if (!Array.isArray(aItems) || !aItems.length) return "No item changes";
        return aItems
            .slice()
            .sort((a, b) => (a.itemNumber || 0) - (b.itemNumber || 0))
            .map((it) => `[${it.actionType}] #${it.itemNumber || "-"} ${it.description || ""} (${it.targetValue ?? 0} ${it.currency_code || ""})`)
            .join("; ");
    }

    async function loadAmendments(oCtrl, sContractType, sContractId) {
        const oModel = oCtrl.getView().getModel("amendmentsModel");
        if (!oModel || !sContractId) return;
        try {
            const sUrl = `/odata/v4/contracts/ContractAmendments?$filter=contractType eq '${encodeURIComponent(sContractType)}' and contractId eq '${encodeURIComponent(sContractId)}'&$expand=items&$orderby=versionNumber desc`;
            const res = await fetch(sUrl, { headers: oCtrl.getAuthHeaders(false) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data?.error?.message || "Failed to load amendments.");
            }
            const aRows = (data.value || []).map((oAmd) => ({
                ...oAmd,
                items: (oAmd.items || []).slice().sort((a, b) => (a.itemNumber || 0) - (b.itemNumber || 0)),
                changeSummary: formatSnapshotText(oAmd),
                itemsSummary: formatItemsSummary(oAmd.items),
                statusState: oAmd.status === "APPLIED" ? "Success"
                    : oAmd.status === "APPROVED" ? "Information"
                    : oAmd.status === "REJECTED" ? "Error"
                    : "Warning"
            }));
            const bHasOpen = aRows.some((r) => ["DRAFT", "SUBMITTED", "APPROVED"].includes(r.status));
            oModel.setData({ items: aRows, hasOpenAmendment: bHasOpen });
        } catch (err) {
            MessageToast.show(err?.message || "Could not load amendment history.");
        }
    }

    function openAmendDialog(oCtrl, { contractType, contractId, valueKey, valueLabel, currentValue, currentEndDate, url }) {
        const sToday = new Date().toISOString().slice(0, 10);
        const oEffDate = new Input({ type: "Date", value: sToday, width: "100%" });
        const oValInput = new Input({ type: "Number", placeholder: currentValue != null ? `Current: ${currentValue}` : "Optional", width: "100%" });
        const oEndDate = new Input({ type: "Date", placeholder: currentEndDate || "Optional", width: "100%" });
        const oDescInput = new Input({ placeholder: "Optional new description", width: "100%" });
        const oReason = new TextArea({ placeholder: "Enter amendment reason (required)...", rows: 3, width: "100%" });

        const oDlg = new Dialog({
            title: "Create Contract Amendment Draft",
            contentWidth: "30rem",
            content: new VBox({
                items: [
                    new Text({ text: "Creates a versioned amendment draft without changing the active contract until approved and applied." }),
                    new Label({ text: "Effective Date", required: true }),
                    oEffDate,
                    new Label({ text: `New ${valueLabel}` }),
                    oValInput,
                    new Label({ text: "New End Date" }),
                    oEndDate,
                    new Label({ text: "New Description" }),
                    oDescInput,
                    new Label({ text: "Reason", required: true }),
                    oReason
                ]
            }).addStyleClass("sapUiSmallMargin"),
            beginButton: new Button({
                text: "Create Draft",
                type: "Emphasized",
                press: async () => {
                    const sEffectiveDate = (oEffDate.getValue() || "").trim();
                    const sReason = (oReason.getValue() || "").trim();
                    if (!sEffectiveDate) {
                        MessageBox.error("Effective Date is required.");
                        return;
                    }
                    if (!sReason) {
                        MessageBox.error("Please provide a reason.");
                        return;
                    }
                    const oPayload = { effectiveDate: sEffectiveDate, reason: sReason };
                    const sVal = (oValInput.getValue() || "").trim();
                    if (sVal !== "") oPayload[valueKey] = Number(sVal);
                    const sEnd = (oEndDate.getValue() || "").trim();
                    if (sEnd) oPayload.newEndDate = sEnd;
                    const sDesc = (oDescInput.getValue() || "").trim();
                    if (sDesc) oPayload.newDescription = sDesc;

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
                            throw new Error(data?.error?.message || "Failed to create amendment draft.");
                        }
                        oDlg.close();
                        MessageToast.show("Amendment draft created.");
                        await loadAmendments(oCtrl, contractType, contractId);
                        oCtrl.getView().getModel()?.refresh(true);
                    } catch (err) {
                        oCtrl.getView().setBusy(false);
                        MessageBox.error(err?.message || "Failed to create amendment draft.");
                    }
                }
            }),
            endButton: new Button({ text: "Cancel", press: () => oDlg.close() }),
            afterClose: () => oDlg.destroy()
        });
        oDlg.open();
    }

    function runAmendmentAction(oCtrl, { amdId, action, title, message, requireReason, contractType, contractId }) {
        if (!amdId) return;
        oCtrl.runWorkflowAction({
            title,
            message,
            requireReason: !!requireReason,
            url: `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.${action}`,
            onSuccess: () => loadAmendments(oCtrl, contractType, contractId)
        });
    }

    function openAmendmentItemDialog(oCtrl, { contractType, contractId, amendmentId, item }) {
        const bEdit = !!item;
        const oActionSelect = new Select({
            width: "100%",
            selectedKey: item?.actionType || "ADD",
            enabled: !bEdit || item?.actionType !== "ADD",
            items: [
                new CoreItem({ key: "ADD", text: "ADD" }),
                new CoreItem({ key: "MODIFY", text: "MODIFY" }),
                new CoreItem({ key: "REMOVE", text: "REMOVE" })
            ]
        });
        const oItemNum = new Input({ type: "Number", value: item?.itemNumber ? String(item.itemNumber) : "", enabled: !bEdit, placeholder: "Auto or e.g. 20", width: "100%" });
        const oDesc = new Input({ value: item?.description || "", placeholder: "Line item description", width: "100%" });
        const oBilling = new Select({
            width: "100%",
            selectedKey: item?.billingModel || "TIME_MATERIAL",
            items: [
                new CoreItem({ key: "TIME_MATERIAL", text: "TIME_MATERIAL" }),
                new CoreItem({ key: "FIXED_PRICE", text: "FIXED_PRICE" }),
                new CoreItem({ key: "MILESTONE", text: "MILESTONE" })
            ]
        });
        const oTargetVal = new Input({ type: "Number", value: item?.targetValue != null ? String(item.targetValue) : "", placeholder: "e.g. 250000", width: "100%" });
        const oCurrency = new Input({ value: item?.currency_code || "INR", width: "100%" });

        const oDlg = new Dialog({
            title: bEdit ? `Edit Amendment Item #${item.itemNumber || ""}` : "Add Amendment Line Item",
            contentWidth: "28rem",
            content: new VBox({
                items: [
                    new Label({ text: "Action Type", required: true }),
                    oActionSelect,
                    new Label({ text: "Item Number" }),
                    oItemNum,
                    new Label({ text: "Description", required: true }),
                    oDesc,
                    new Label({ text: "Billing Model", required: true }),
                    oBilling,
                    new Label({ text: "Target Value", required: true }),
                    oTargetVal,
                    new Label({ text: "Currency", required: true }),
                    oCurrency
                ]
            }).addStyleClass("sapUiSmallMargin"),
            beginButton: new Button({
                text: "Save",
                type: "Emphasized",
                press: async () => {
                    const sAction = oActionSelect.getSelectedKey();
                    const oPayload = {
                        actionType: sAction,
                        description: (oDesc.getValue() || "").trim(),
                        billingModel: oBilling.getSelectedKey(),
                        targetValue: Number(oTargetVal.getValue() || 0),
                        currency_code: (oCurrency.getValue() || "INR").trim().toUpperCase()
                    };
                    if (!bEdit) {
                        oPayload.amendment_ID = amendmentId;
                        const sNum = (oItemNum.getValue() || "").trim();
                        if (sNum) oPayload.itemNumber = Number(sNum);
                    }
                    try {
                        oCtrl.getView().setBusy(true);
                        const sUrl = bEdit
                            ? `/odata/v4/contracts/ContractAmendmentItems(${item.ID})`
                            : "/odata/v4/contracts/ContractAmendmentItems";
                        const res = await fetch(sUrl, {
                            method: bEdit ? "PATCH" : "POST",
                            headers: oCtrl.getAuthHeaders(),
                            body: JSON.stringify(oPayload)
                        });
                        const data = await res.json().catch(() => ({}));
                        oCtrl.getView().setBusy(false);
                        if (!res.ok) {
                            throw new Error(data?.error?.message || "Failed to save amendment item.");
                        }
                        oDlg.close();
                        MessageToast.show("Amendment item saved.");
                        await loadAmendments(oCtrl, contractType, contractId);
                    } catch (err) {
                        oCtrl.getView().setBusy(false);
                        MessageBox.error(err?.message || "Failed to save amendment item.");
                    }
                }
            }),
            endButton: new Button({ text: "Cancel", press: () => oDlg.close() }),
            afterClose: () => oDlg.destroy()
        });
        oDlg.open();
    }

    function handleEditAmendmentItem(oCtrl, sContractType, sContractId, oAmd) {
        const aItems = oAmd?.items || [];
        if (!aItems.length) return;
        if (aItems.length === 1) {
            openAmendmentItemDialog(oCtrl, { contractType: sContractType, contractId: sContractId, amendmentId: oAmd.ID, item: aItems[0] });
            return;
        }
        const oPickModel = new JSONModel(aItems);
        const oPickDlg = new SelectDialog({
            title: "Select Amendment Item to Edit",
            items: {
                path: "/",
                template: new StandardListItem({
                    title: `[${"{actionType}"}] #${"{itemNumber}"} ${"{description}"}`,
                    description: `${"{targetValue}"} ${"{currency_code}"}`
                })
            },
            confirm: (oEv) => {
                const oSelected = oEv.getParameter("selectedItem")?.getBindingContext()?.getObject();
                if (oSelected) {
                    openAmendmentItemDialog(oCtrl, { contractType: sContractType, contractId: sContractId, amendmentId: oAmd.ID, item: oSelected });
                }
                oPickDlg.destroy();
            },
            cancel: () => oPickDlg.destroy()
        });
        oPickDlg.setModel(oPickModel);
        oPickDlg.open();
    }

    return {
        loadAmendments,
        openAmendDialog,
        runAmendmentAction,
        openAmendmentItemDialog,
        handleEditAmendmentItem
    };
});
