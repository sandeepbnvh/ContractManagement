sap.ui.define([
    "sap/ui/core/UIComponent",
    "contractmanagementui/model/models",
    "sap/m/IllustrationPool",
    "sap/ui/core/IconPool"
], (UIComponent, models, IllustrationPool, IconPool) => {
    "use strict";

    return UIComponent.extend("contractmanagementui.Component", {
        metadata: {
            manifest: "json",
            interfaces: [
                "sap.ui.core.IAsyncContentCreation"
            ]
        },

        init() {
            UIComponent.prototype.init.apply(this, arguments);

            this.setModel(models.createDeviceModel(), "device");

            const oTntSet = {
                setFamily: "tnt",
                setURI: sap.ui.require.toUrl("sap/tnt/themes/base/illustrations")
            };
            IllustrationPool.registerIllustrationSet(oTntSet, false);

            this.loadAllSAPIcon();

            this.getRouter().initialize();
        },

        loadAllSAPIcon() {
            IconPool.registerFont({
                fontFamily: "SAP-icons-TNT",
                fontURI: sap.ui.require.toUrl("sap/tnt/themes/base/fonts/")
            });
            IconPool.registerFont({
                fontFamily: "BusinessSuiteInAppSymbols",
                fontURI: sap.ui.require.toUrl("sap/ushell/themes/base/fonts/")
            });
        }
    });
});
