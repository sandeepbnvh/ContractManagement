sap.ui.define([
    "sap/fe/test/JourneyRunner",
	"timesheetui/test/integration/pages/TimesheetHeadersList",
	"timesheetui/test/integration/pages/TimesheetHeadersObjectPage",
	"timesheetui/test/integration/pages/TimesheetsObjectPage"
], function (JourneyRunner, TimesheetHeadersList, TimesheetHeadersObjectPage, TimesheetsObjectPage) {
    'use strict';

    var runner = new JourneyRunner({
        launchUrl: sap.ui.require.toUrl('timesheetui') + '/test/flp.html#app-preview',
        pages: {
			onTheTimesheetHeadersList: TimesheetHeadersList,
			onTheTimesheetHeadersObjectPage: TimesheetHeadersObjectPage,
			onTheTimesheetsObjectPage: TimesheetsObjectPage
        },
        async: true
    });

    return runner;
});

