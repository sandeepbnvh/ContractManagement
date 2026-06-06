sap.ui.define([
    "sap/fe/test/JourneyRunner",
	"projectui/test/integration/pages/ProjectsList",
	"projectui/test/integration/pages/ProjectsObjectPage",
	"projectui/test/integration/pages/ProjectAssignmentsObjectPage"
], function (JourneyRunner, ProjectsList, ProjectsObjectPage, ProjectAssignmentsObjectPage) {
    'use strict';

    var runner = new JourneyRunner({
        launchUrl: sap.ui.require.toUrl('projectui') + '/test/flp.html#app-preview',
        pages: {
			onTheProjectsList: ProjectsList,
			onTheProjectsObjectPage: ProjectsObjectPage,
			onTheProjectAssignmentsObjectPage: ProjectAssignmentsObjectPage
        },
        async: true
    });

    return runner;
});

