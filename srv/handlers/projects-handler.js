'use strict';

const cds = require('@sap/cds');
const { transitionStatus } = require('./workflow-helper');

function registerProjectsHandlers(srv) {
    const { Projects } = srv.entities;
    const dbProjects = cds.entities('contractmanagement').Projects;
    if (!Projects || !dbProjects) return;

    srv.on('start', Projects, async (req) => {
        const id = req.params?.[0]?.ID || req.params?.[0];
        return transitionStatus({
            req, dbEntity: dbProjects, entityName: 'Projects', id,
            allowedFrom: ['PLANNING', 'PLANNED', 'ON_HOLD'], toStatus: 'ACTIVE',
            allowedRoles: ['Admin'], reason: req.data?.reason
        });
    });

    srv.on('hold', Projects, async (req) => {
        const id = req.params?.[0]?.ID || req.params?.[0];
        return transitionStatus({
            req, dbEntity: dbProjects, entityName: 'Projects', id,
            allowedFrom: ['ACTIVE'], toStatus: 'ON_HOLD',
            allowedRoles: ['Admin'], reason: req.data?.reason
        });
    });

    srv.on('complete', Projects, async (req) => {
        const id = req.params?.[0]?.ID || req.params?.[0];
        return transitionStatus({
            req, dbEntity: dbProjects, entityName: 'Projects', id,
            allowedFrom: ['ACTIVE', 'ON_HOLD'], toStatus: 'COMPLETED',
            allowedRoles: ['Admin'], reason: req.data?.reason
        });
    });
}

module.exports = { registerProjectsHandlers };
