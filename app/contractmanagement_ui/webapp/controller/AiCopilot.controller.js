sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast"
], function (BaseController, JSONModel, MessageToast) {
    "use strict";

    function toHtml(sMarkdown) {
        if (!sMarkdown) return "";
        return String(sMarkdown)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/\n- /g, "<br/>• ")
            .replace(/\n/g, "<br/>");
    }

    return BaseController.extend("contractmanagementui.controller.AiCopilot", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            const oModel = new JSONModel({
                lastMode: "Live",
                thinking: false,
                draftPrompt: "",
                messages: []
            });
            this.getView().setModel(oModel, "aiModel");
        },

        _scrollToBottom() {
            setTimeout(() => {
                const oScroll = this.byId("ciqScrollArea");
                const oDom = oScroll && oScroll.getDomRef();
                if (oDom) {
                    oDom.scrollTop = oDom.scrollHeight;
                }
            }, 80);
        },

        onPromptChipPress(oEvent) {
            const sText = oEvent.getSource().getText();
            this._askAssistant(sText);
        },

        onSendInput() {
            const oAiModel = this.getView().getModel("aiModel");
            const sValue = (oAiModel.getProperty("/draftPrompt") || "").trim();
            if (!sValue) return;
            oAiModel.setProperty("/draftPrompt", "");
            this._askAssistant(sValue);
        },

        onCopyMessage(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("aiModel");
            const sRaw = oCtx && oCtx.getProperty("rawText");
            if (!sRaw) return;
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(sRaw).then(() => MessageToast.show("Copied to clipboard."));
            } else {
                MessageToast.show("Clipboard not available.");
            }
        },

        onClearChat() {
            this.getView().getModel("aiModel").setProperty("/messages", []);
            MessageToast.show("Started new chat.");
        },

        onExportChat() {
            const aMsgs = this.getView().getModel("aiModel").getProperty("/messages") || [];
            if (!aMsgs.length) {
                MessageToast.show("No messages to export yet.");
                return;
            }
            const sText = aMsgs.map(m => `[${m.sender}] (${m.mode}):\n${m.rawText}`).join("\n\n---\n\n");
            const oBlob = new Blob([sText], { type: "text/plain;charset=utf-8" });
            const sUrl = URL.createObjectURL(oBlob);
            const oLink = document.createElement("a");
            oLink.href = sUrl;
            oLink.download = "ContractIQ_Assistant_Transcript.txt";
            document.body.appendChild(oLink);
            oLink.click();
            document.body.removeChild(oLink);
            URL.revokeObjectURL(sUrl);
        },

        async _askAssistant(sPrompt) {
            const oAiModel = this.getView().getModel("aiModel");
            const aMsgs = [...(oAiModel.getProperty("/messages") || [])];
            const oUser = this.getUsrData();

            aMsgs.push({
                isUser: true,
                sender: (oUser && oUser.username) || "You",
                mode: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                rawText: sPrompt,
                htmlText: toHtml(sPrompt)
            });
            oAiModel.setProperty("/messages", aMsgs);
            oAiModel.setProperty("/thinking", true);
            this._scrollToBottom();

            try {
                const oRes = await fetch("/odata/v4/analytics/askAssistant", {
                    method: "POST",
                    headers: this.getAuthHeaders(),
                    body: JSON.stringify({ prompt: sPrompt })
                });
                const oData = await oRes.json();
                if (!oRes.ok) {
                    throw new Error((oData && oData.error && oData.error.message) || "AI request failed");
                }

                aMsgs.push({
                    isUser: false,
                    sender: "ContractIQ Assistant",
                    mode: oData.mode || "Live",
                    rawText: oData.answer || "",
                    htmlText: toHtml(oData.answer || "")
                });
                oAiModel.setProperty("/messages", aMsgs);
                if (oData.mode) oAiModel.setProperty("/lastMode", oData.mode);
            } catch (err) {
                MessageToast.show(err.message || "Failed to query ContractIQ Assistant");
            } finally {
                oAiModel.setProperty("/thinking", false);
                this._scrollToBottom();
            }
        }
    });
});
