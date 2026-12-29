sap.ui.define([
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast"
], function (BaseController, JSONModel, MessageToast) {
    "use strict";

    function escapeHtml(sText) {
        return String(sText)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function toHtml(sMarkdown, sBackendHtml) {
        if (sBackendHtml) {
            return `<div class="ciqAssistantBody">${sBackendHtml}</div>`;
        }
        if (!sMarkdown) return "";
        const sRaw = String(sMarkdown);
        // Fail closed: escape raw text when backend-sanitized HTML is not supplied
        return `<div class="ciqAssistantBody">${escapeHtml(sRaw).replace(/\n/g, "<br/>")}</div>`;
    }

    function fmtUpdated(nTs) {
        try {
            const d = new Date(nTs);
            return d.toLocaleDateString([], { month: "short", day: "numeric" }) + " · " +
                d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        } catch {
            return "";
        }
    }

    return BaseController.extend("contractmanagementui.controller.AiCopilot", {
        onInit() {
            BaseController.prototype.onInit.apply(this, arguments);
            const oUsr = this.getUsrData();
            const bIsConsultant = (oUsr && oUsr.Role ? String(oUsr.Role) : "").toUpperCase() === "CONSULTANT";
            const sSavedLang = localStorage.getItem("ciq_voice_lang") || navigator.language || "en-IN";
            const oModel = new JSONModel({
                isConsultant: bIsConsultant,
                lastMode: "Live",
                thinking: false,
                listening: false,
                voiceLang: sSavedLang,
                historyOpen: true,
                activeSessionId: null,
                draftPrompt: "",
                sessions: [],
                messages: []
            });
            this.getView().setModel(oModel, "aiModel");

            const oRoute = this.getRouter().getRoute("AiCopilot");
            if (oRoute) {
                oRoute.attachPatternMatched(this._loadSessions, this);
            }
        },

        onExit() {
            this._stopVoiceInput();
        },

        _storageKey() {
            const oUser = this.getUsrData();
            return `ciq_chats_${(oUser && oUser.username) || "guest"}`;
        },

        _loadSessions() {
            const oModel = this.getView().getModel("aiModel");
            const oUsr = this.getUsrData();
            oModel.setProperty("/isConsultant", (oUsr && oUsr.Role ? String(oUsr.Role) : "").toUpperCase() === "CONSULTANT");
            let aSessions = [];
            try {
                aSessions = JSON.parse(localStorage.getItem(this._storageKey()) || "[]");
                if (!Array.isArray(aSessions)) aSessions = [];
            } catch {
                aSessions = [];
            }
            aSessions.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            oModel.setProperty("/sessions", aSessions);

            const sCurId = oModel.getProperty("/activeSessionId");
            if (sCurId) {
                const oFound = aSessions.find(s => s.id === sCurId);
                if (oFound) {
                    oModel.setProperty("/messages", (oFound.messages || []).map(m => Object.assign({}, m, { htmlText: toHtml(m.rawText) })));
                }
            }
        },

        _persistCurrentSession(aMsgs, sLastMode) {
            const oModel = this.getView().getModel("aiModel");
            if (!aMsgs.length) return;

            let sId = oModel.getProperty("/activeSessionId");
            let aSessions = [...(oModel.getProperty("/sessions") || [])];
            const nNow = Date.now();
            const oFirstUser = aMsgs.find(m => m.isUser);
            const sTitle = ((oFirstUser && oFirstUser.rawText) || "New Chat").slice(0, 48);

            const aCleanMsgs = aMsgs.map(m => ({
                isUser: !!m.isUser,
                sender: m.sender,
                mode: m.mode,
                rawText: m.rawText,
                htmlText: m.htmlText || "",
                hasChart: !!m.hasChart,
                isPieChart: !!m.isPieChart,
                chartType: m.chartType || "column",
                chartTitle: m.chartTitle || "",
                chartItems: Array.isArray(m.chartItems) ? m.chartItems : []
            }));

            let oSession = sId ? aSessions.find(s => s.id === sId) : null;
            if (!oSession) {
                sId = "chat_" + nNow + "_" + Math.random().toString(36).slice(2, 6);
                oSession = { id: sId, title: sTitle, updatedAt: nNow, updatedLabel: fmtUpdated(nNow), mode: sLastMode || "Live", messages: aCleanMsgs };
                aSessions.unshift(oSession);
                oModel.setProperty("/activeSessionId", sId);
            } else {
                oSession.title = sTitle;
                oSession.updatedAt = nNow;
                oSession.updatedLabel = fmtUpdated(nNow);
                oSession.mode = sLastMode || oSession.mode;
                oSession.messages = aCleanMsgs;
                aSessions.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            }

            // Keep last 40 conversations
            aSessions = aSessions.slice(0, 40);
            oModel.setProperty("/sessions", aSessions);
            try {
                localStorage.setItem(this._storageKey(), JSON.stringify(aSessions));
            } catch {
                // Storage quota guard
            }
        },

        onToggleHistory() {
            const oModel = this.getView().getModel("aiModel");
            oModel.setProperty("/historyOpen", !oModel.getProperty("/historyOpen"));
        },

        onSelectSession(oEvent) {
            const oCtx = oEvent.getSource().getBindingContext("aiModel");
            const oSession = oCtx && oCtx.getObject();
            if (!oSession) return;
            const oModel = this.getView().getModel("aiModel");
            oModel.setProperty("/activeSessionId", oSession.id);
            oModel.setProperty("/lastMode", oSession.mode || "Live");
            oModel.setProperty("/messages", (oSession.messages || []).map(m => Object.assign({}, m, { htmlText: toHtml(m.rawText) })));
            this._scrollToBottom();
        },

        onDeleteSession(oEvent) {
            oEvent.stopPropagation && oEvent.stopPropagation();
            const oCtx = oEvent.getSource().getBindingContext("aiModel");
            const oSession = oCtx && oCtx.getObject();
            if (!oSession) return;
            const oModel = this.getView().getModel("aiModel");
            const aNext = (oModel.getProperty("/sessions") || []).filter(s => s.id !== oSession.id);
            oModel.setProperty("/sessions", aNext);
            try {
                localStorage.setItem(this._storageKey(), JSON.stringify(aNext));
            } catch { }
            if (oModel.getProperty("/activeSessionId") === oSession.id) {
                oModel.setProperty("/activeSessionId", null);
                oModel.setProperty("/messages", []);
            }
            MessageToast.show("Chat deleted.");
        },

        _stopVoiceInput() {
            if (this._oRecognition) {
                try { this._oRecognition.stop(); } catch { }
            }
            const oModel = this.getView().getModel("aiModel");
            if (oModel) oModel.setProperty("/listening", false);
        },

        onVoiceLangChange(oEvent) {
            const sLang = oEvent.getParameter("selectedItem").getKey();
            localStorage.setItem("ciq_voice_lang", sLang);
            this.getView().getModel("aiModel").setProperty("/voiceLang", sLang);
            if (this._oRecognition) {
                this._oRecognition.lang = sLang;
            }
            MessageToast.show(`Voice language set to ${oEvent.getParameter("selectedItem").getText()}.`);
        },

        onToggleVoiceInput() {
            const oAiModel = this.getView().getModel("aiModel");
            if (oAiModel.getProperty("/listening")) {
                this._stopVoiceInput();
                return;
            }

            const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (!SpeechRec) {
                MessageToast.show("Speech-to-text is not supported in this browser. Try Chrome or Edge.");
                return;
            }

            const sLang = oAiModel.getProperty("/voiceLang") || navigator.language || "en-IN";
            if (!this._oRecognition) {
                const oRec = new SpeechRec();
                oRec.lang = sLang;
                oRec.interimResults = true;
                oRec.continuous = false;

                oRec.onstart = () => {
                    this._sVoiceBase = (oAiModel.getProperty("/draftPrompt") || "").trim();
                    oAiModel.setProperty("/listening", true);
                };
                oRec.onresult = (event) => {
                    let sTranscript = "";
                    for (let i = 0; i < event.results.length; i++) {
                        sTranscript += event.results[i][0].transcript;
                    }
                    const sCombined = (this._sVoiceBase ? this._sVoiceBase + " " : "") + sTranscript.trim();
                    oAiModel.setProperty("/draftPrompt", sCombined);
                };
                oRec.onerror = (event) => {
                    oAiModel.setProperty("/listening", false);
                    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
                        MessageToast.show("Microphone access blocked. Please allow microphone permission in your browser.");
                    } else if (event.error !== "aborted" && event.error !== "no-speech") {
                        MessageToast.show(`Voice input error: ${event.error}`);
                    }
                };
                oRec.onend = () => {
                    oAiModel.setProperty("/listening", false);
                };
                this._oRecognition = oRec;
            }

            this._oRecognition.lang = sLang;
            try {
                this._oRecognition.start();
            } catch {
                oAiModel.setProperty("/listening", false);
            }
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
            const oModel = this.getView().getModel("aiModel");
            oModel.setProperty("/activeSessionId", null);
            oModel.setProperty("/messages", []);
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

            const aHistory = aMsgs
                .slice(-10)
                .map(m => ({ role: m.isUser ? "user" : "assistant", content: m.rawText || "" }))
                .filter(m => m.content.trim());

            aMsgs.push({
                isUser: true,
                sender: (oUser && oUser.username) || "You",
                mode: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                rawText: sPrompt,
                htmlText: toHtml(sPrompt)
            });
            oAiModel.setProperty("/messages", aMsgs);
            oAiModel.setProperty("/thinking", true);
            this._persistCurrentSession(aMsgs, oAiModel.getProperty("/lastMode"));
            this._scrollToBottom();

            try {
                const oRes = await fetch("/api/assistant/stream", {
                    method: "POST",
                    headers: this.getAuthHeaders(),
                    body: JSON.stringify({ prompt: sPrompt, history: aHistory })
                });

                if (!oRes.ok) {
                    const oErrData = await oRes.json().catch(() => ({}));
                    throw new Error((oErrData && oErrData.error && oErrData.error.message) || "AI request failed");
                }

                // Append placeholder assistant bubble and stream SSE chunks live
                const iBotIdx = aMsgs.length;
                aMsgs.push({
                    isUser: false,
                    sender: "ContractIQ Assistant",
                    mode: "Streaming...",
                    rawText: "",
                    htmlText: "<div class=\"ciqAssistantBody\"></div>"
                });
                oAiModel.setProperty("/messages", aMsgs);

                let sFullText = "";
                let sMode = "Live";
                if (oRes.body && typeof oRes.body.getReader === "function") {
                    const oReader = oRes.body.getReader();
                    const oDecoder = new TextDecoder();
                    let sBuffer = "";

                    while (true) {
                        const { value, done } = await oReader.read();
                        if (done) break;
                        sBuffer += oDecoder.decode(value, { stream: true });
                        const aEvents = sBuffer.split("\n\n");
                        sBuffer = aEvents.pop() || "";

                        for (const sEvt of aEvents) {
                            const aLines = sEvt.split("\n");
                            const sEventLine = aLines.find(l => l.startsWith("event:"));
                            const sDataLine = aLines.find(l => l.startsWith("data:"));
                            if (!sDataLine) continue;
                            const sEventName = sEventLine ? sEventLine.slice(6).trim() : "message";
                            let oPayload = {};
                            try {
                                oPayload = JSON.parse(sDataLine.slice(5).trim());
                            } catch {
                                continue;
                            }
                            if (sEventName === "chunk" && oPayload.text) {
                                sFullText += oPayload.text;
                                oAiModel.setProperty(`/messages/${iBotIdx}/rawText`, sFullText);
                                oAiModel.setProperty(`/messages/${iBotIdx}/htmlText`, toHtml(sFullText, oPayload.html));
                                this._scrollToBottom();
                            } else if (sEventName === "done") {
                                if (oPayload.answer) sFullText = oPayload.answer;
                                if (oPayload.mode) sMode = oPayload.mode;
                                oAiModel.setProperty(`/messages/${iBotIdx}/rawText`, sFullText);
                                oAiModel.setProperty(`/messages/${iBotIdx}/htmlText`, toHtml(sFullText, oPayload.html));
                                oAiModel.setProperty(`/messages/${iBotIdx}/mode`, sMode);
                                if (oPayload.chart && Array.isArray(oPayload.chart.items) && oPayload.chart.items.length) {
                                    const sCT = oPayload.chart.chartType || "column";
                                    oAiModel.setProperty(`/messages/${iBotIdx}/hasChart`, true);
                                    oAiModel.setProperty(`/messages/${iBotIdx}/chartType`, sCT);
                                    oAiModel.setProperty(`/messages/${iBotIdx}/isPieChart`, sCT === "pie" || sCT === "donut");
                                    oAiModel.setProperty(`/messages/${iBotIdx}/chartTitle`, oPayload.chart.title || "Chart");
                                    oAiModel.setProperty(`/messages/${iBotIdx}/chartItems`, oPayload.chart.items);
                                }
                            }
                        }
                    }
                } else {
                    const oData = await oRes.json();
                    sFullText = oData.answer || "";
                    sMode = oData.mode || "Live";
                    oAiModel.setProperty(`/messages/${iBotIdx}/rawText`, sFullText);
                    oAiModel.setProperty(`/messages/${iBotIdx}/htmlText`, toHtml(sFullText, oData.html));
                    oAiModel.setProperty(`/messages/${iBotIdx}/mode`, sMode);
                    if (oData.chart && Array.isArray(oData.chart.items) && oData.chart.items.length) {
                        const sCT = oData.chart.chartType || "column";
                        oAiModel.setProperty(`/messages/${iBotIdx}/hasChart`, true);
                        oAiModel.setProperty(`/messages/${iBotIdx}/chartType`, sCT);
                        oAiModel.setProperty(`/messages/${iBotIdx}/isPieChart`, sCT === "pie" || sCT === "donut");
                        oAiModel.setProperty(`/messages/${iBotIdx}/chartTitle`, oData.chart.title || "Chart");
                        oAiModel.setProperty(`/messages/${iBotIdx}/chartItems`, oData.chart.items);
                    }
                }

                oAiModel.setProperty("/lastMode", sMode);
                this._persistCurrentSession(oAiModel.getProperty("/messages"), sMode);
            } catch (err) {
                MessageToast.show(err.message || "Failed to query ContractIQ Assistant");
            } finally {
                oAiModel.setProperty("/thinking", false);
                this._scrollToBottom();
            }
        }
    });
});
