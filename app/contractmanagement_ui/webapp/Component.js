sap.ui.define([
    "sap/ui/core/UIComponent",
    "sap/ui/Device",
    "contractmanagementui/model/models",
    "sap/m/IllustrationPool",
    "sap/ui/core/IconPool"
], (UIComponent, Device, models, IllustrationPool, IconPool) => {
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

            // Apply compact density only on desktop; cozy on touch devices (tablet/phone)
            if (document && document.body) {
                document.body.classList.add(Device.system.desktop ? "sapUiSizeCompact" : "sapUiSizeCozy");
            }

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
