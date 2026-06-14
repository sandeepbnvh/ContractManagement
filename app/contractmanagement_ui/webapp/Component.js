sap.ui.define([
    "sap/fe/core/AppComponent",
    "contractmanagementui/model/models",
    "sap/m/IllustrationPool",
    "sap/ui/core/IconPool"
], (AppComponent, models, IllustrationPool, IconPool) => {
    "use strict";

    return AppComponent.extend("contractmanagementui.Component", {
        metadata: {
            manifest: "json",
            interfaces: [
                "sap.ui.core.IAsyncContentCreation"
            ]
        },

        init() {
            // call the base component's init function
            AppComponent.prototype.init.apply(this, arguments);

            // set the device model
            this.setModel(models.createDeviceModel(), "device");

            // register tnt illustration set
            const oTntSet = {
                setFamily: "tnt",
                setURI: sap.ui.require.toUrl("sap/tnt/themes/base/illustrations")
            };
            IllustrationPool.registerIllustrationSet(oTntSet, false);

            // load all custom SAP icons
            this.loadAllSAPIcon();
        },

        loadAllSAPIcon() {
            // Fiori Theme font family and URI
            const t = {
                fontFamily: "SAP-icons-TNT",
                fontURI: sap.ui.require.toUrl("sap/tnt/themes/base/fonts/")
            };
            IconPool.registerFont(t);

            // SAP Business Suite Theme font family and URI
            const B = {
                fontFamily: "BusinessSuiteInAppSymbols",
                fontURI: sap.ui.require.toUrl("sap/ushell/themes/base/fonts/")
            };
            IconPool.registerFont(B);
        }
    });
});