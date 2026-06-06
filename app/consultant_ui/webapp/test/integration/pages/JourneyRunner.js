sap.ui.define([
    "sap/fe/test/JourneyRunner",
	"consultantui/test/integration/pages/ConsultantsList",
	"consultantui/test/integration/pages/ConsultantsObjectPage"
], function (JourneyRunner, ConsultantsList, ConsultantsObjectPage) {
    'use strict';

    var runner = new JourneyRunner({
        launchUrl: sap.ui.require.toUrl('consultantui') + '/test/flp.html#app-preview',
        pages: {
			onTheConsultantsList: ConsultantsList,
			onTheConsultantsObjectPage: ConsultantsObjectPage
        },
        async: true
    });

    return runner;
});

