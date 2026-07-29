sap.ui.define([
    "sap/fe/core/PageController",
    "sap/ui/core/routing/History",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/ui/core/Messaging"
], function (PageController, History, MessageBox, MessageToast, Messaging) {
    "use strict";

    return PageController.extend("contractmanagementui.controller.BaseController", {
        onInit() {
            PageController.prototype.onInit.apply(this, arguments);

            if (Messaging) {
                Messaging.registerObject(this.getView(), true);
            }
        },

        getRouter() {
            return this.getAppComponent().getRouter();
        },

        getModel(sName) {
            return this.getView().getModel(sName);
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
                } catch (e) {
                    return null;
                }
            }
            return null;
        },

        logout() {
            localStorage.removeItem("jwt_token");
            localStorage.removeItem("user_info");
            document.cookie = "jwt_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";

            MessageToast.show("Logged out successfully.");
            this.getRouter().navTo("Login");
        },

        async createEntityDocument(sEntitySet, sTargetRoute, sTableId) {
            const oView = this.getView();
            if (oView) {
                oView.setBusy(true);
            }
            try {
                const oModel = this.getModel();
                if (!oModel) {
                    throw new Error("OData Model is missing.");
                }

                // 1. Try native Fiori Elements editFlow.createDocument if available
                if (this.editFlow && typeof this.editFlow.createDocument === "function") {
                    try {
                        let oListBinding;
                        if (sTableId) {
                            const oTableControl = this.byId(sTableId);
                            if (oTableControl && typeof oTableControl.getBinding === "function") {
                                oListBinding = oTableControl.getBinding("items") || oTableControl.getBinding("rows") || oTableControl.getBinding();
                            }
                        }
                        if (!oListBinding) {
                            oListBinding = oModel.bindList(sEntitySet);
                        }
                        await this.editFlow.createDocument(oListBinding, { creationMode: "NewPage" });
                        if (oView) oView.setBusy(false);
                        return;
                    } catch (e) {
                        console.warn("editFlow.createDocument fallback to manual creation:", e);
                    }
                }

                // 2. Direct OData V4 draft context creation fallback
                const oListBinding = oModel.bindList(sEntitySet);
                const oContext = oListBinding.create({
                    IsActiveEntity: false
                });

                if (typeof oModel.submitBatch === "function") {
                    oModel.submitBatch("$auto");
                }

                await oContext.created();

                if (oView) {
                    oView.setBusy(false);
                }

                const sPath = oContext.getPath();
                let sKey = "";
                if (sPath && sPath.includes("(") && sPath.includes(")")) {
                    sKey = sPath.substring(sPath.indexOf("(") + 1, sPath.lastIndexOf(")"));
                }
                if (!sKey) {
                    const sId = oContext.getProperty("ID");
                    sKey = `ID=${sId},IsActiveEntity=false`;
                }

                MessageToast.show("Draft created successfully.");
                this.getRouter().navTo(sTargetRoute, { key: sKey });

            } catch (oError) {
                if (oView) {
                    oView.setBusy(false);
                }
                console.error("Draft Creation Error:", oError);
                let sMsg = "Could not create record.";
                if (oError && oError.message) sMsg = oError.message;
                MessageBox.error(sMsg);
            }
        },

        async deleteSelectedDocument(sTableId) {
            const oView = this.getView();
            const oMacroTable = this.byId(sTableId);
            if (!oMacroTable) return;

            let aContexts = [];
            if (typeof oMacroTable.getSelectedContexts === "function") {
                aContexts = oMacroTable.getSelectedContexts();
            } else if (oMacroTable.getControl && typeof oMacroTable.getControl === "function") {
                const oInnerTable = oMacroTable.getControl();
                if (oInnerTable && typeof oInnerTable.getSelectedContexts === "function") {
                    aContexts = oInnerTable.getSelectedContexts();
                }
            }

            if (!aContexts || aContexts.length === 0) {
                MessageToast.show("Please select at least one record to delete.");
                return;
            }

            MessageBox.confirm(`Are you sure you want to delete ${aContexts.length} selected item(s)?`, {
                onClose: async (sAction) => {
                    if (sAction === MessageBox.Action.OK) {
                        try {
                            if (oView) oView.setBusy(true);
                            for (const oContext of aContexts) {
                                await oContext.delete();
                            }
                            MessageToast.show("Selected item(s) deleted successfully.");
                        } catch (e) {
                            console.error("Delete error:", e);
                            MessageBox.error("Failed to delete selected item(s).");
                        } finally {
                            if (oView) oView.setBusy(false);
                        }
                    }
                }
            });
        },

        getMessageModel() {
            return Messaging.getMessageModel();
        },

        clearMessages() {
            Messaging.removeAllMessages();
        }
    });
});

