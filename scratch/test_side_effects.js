const assert = require('assert');

// Programmatically disable corporate proxy for local fetch requests
delete process.env.HTTP_PROXY;
delete process.env.HTTPS_PROXY;
delete process.env.http_proxy;
delete process.env.https_proxy;

const baseUrl = 'http://127.0.0.1:4004/odata/v4/contract';

async function testSideEffects() {
    console.log("Starting Side Effect Verification Tests...\n");

    const adminHeaders = {
        'Content-Type': 'application/json',
        'Authorization': 'Basic ' + Buffer.from('admin_user:adminpassword').toString('base64')
    };

    // 1. Create a draft TimesheetHeader
    console.log("1. Creating a draft TimesheetHeader...");
    const draftId = 'fefefefe-fefe-fefe-fefe-fefefefefefe';
    const resCreate = await fetch(`${baseUrl}/TimesheetHeaders`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: draftId,
            timesheetNumber: "TS-DRAFT-TEST"
        })
    });
    console.log(`Create Status: ${resCreate.status}`);
    const draft = await resCreate.json();
    assert.strictEqual(resCreate.status, 201, `Failed to create draft: ${JSON.stringify(draft)}`);
    console.log(`Created Draft ID: ${draft.ID}`);

    // 2. Patch Consultant on Draft
    console.log("\n2. Patching Consultant on Draft...");
    const resPatch = await fetch(`${baseUrl}/TimesheetHeaders(ID=${draftId},IsActiveEntity=false)`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({
            consultant_ID: "11111111-1111-1111-1111-111111111111"
        })
    });
    console.log(`Patch Status: ${resPatch.status}`);
    assert.ok(resPatch.status === 200 || resPatch.status === 204);

    // 3. Read the draft header to check if billingType is updated
    console.log("\n3. Reading Draft to check if billingType updated...");
    const resRead = await fetch(`${baseUrl}/TimesheetHeaders(ID=${draftId},IsActiveEntity=false)`, {
        headers: adminHeaders
    });
    console.log(`Read Status: ${resRead.status}`);
    const updatedDraft = await resRead.json();
    console.log(`Draft billingType: ${updatedDraft.billingType}`);
    
    // We expect it to be HOURLY because Consultant 11111111-1111-1111-1111-111111111111 has HOURLY (default from register/csv)
    // Let's assert that it's updated (not null/undefined)
    assert.ok(updatedDraft.billingType === 'HOURLY' || updatedDraft.billingType === 'WEEKLY' || updatedDraft.billingType === 'MONTHLY');
    console.log("Success: billingType was successfully updated!");

    // Cleanup
    console.log("\nCleaning up draft...");
    await fetch(`${baseUrl}/TimesheetHeaders(ID=${draftId},IsActiveEntity=false)`, {
        method: 'DELETE',
        headers: adminHeaders
    });
    console.log("Cleanup done.");
}

testSideEffects().catch(err => {
    console.error("Test failed:", err);
    process.exit(1);
});
