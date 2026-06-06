const cds = require('@sap/cds');

function registerAttachmentsHandlers(srv) {
    // Notes and Attachments author/uploadedBy auto-filling
    srv.before('CREATE', 'Notes', async (req) => {
        console.log("Notes CREATE req.user:", req.user);
        req.data.author = req.user ? req.user.id : 'anonymous';
    });

    srv.before('CREATE', 'Attachments', async (req) => {
        req.data.uploadedBy = req.user ? req.user.id : 'anonymous';
    });
}

module.exports = {
    registerAttachmentsHandlers
};
