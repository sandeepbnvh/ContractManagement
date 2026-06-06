const assert = require('assert');

// Programmatically disable corporate proxy for local fetch requests
delete process.env.HTTP_PROXY;
delete process.env.HTTPS_PROXY;
delete process.env.http_proxy;
delete process.env.https_proxy;

const baseUrl = 'http://127.0.0.1:4004/odata/v4/contract';

async function runTests() {
    console.log("Starting API Tests for New Features...\n");

    // Helper for Basic Auth
    const adminHeaders = {
        'Content-Type': 'application/json',
        'Authorization': 'Basic ' + Buffer.from('admin_user:adminpassword').toString('base64')
    };

    const bobHeaders = {
        'Content-Type': 'application/json',
        'Authorization': 'Basic ' + Buffer.from('bob_consultant:securepassword123').toString('base64')
    };

    // Pre-requisites: Register Bob (Consultant) and Admin User
    console.log("Setup: Registering users if they don't exist...");
    try {
        await fetch(`${baseUrl}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: "bob_consultant",
                password: "securepassword123",
                email: "bob@example.com",
                userType: "CONSULTANT",
                firstName: "Bob",
                lastName: "Consultant"
            })
        });
        await fetch(`${baseUrl}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: "admin_user",
                password: "adminpassword",
                email: "admin@example.com",
                userType: "ADMIN",
                firstName: "System",
                lastName: "Admin"
            })
        });
        console.log("Setup: Users ready.");
    } catch (e) {
        console.log("Setup: Users might already exist, proceeding...");
    }

    // Clean up any leftovers from prior aborted tests before Test 1
    console.log("Setup: Cleaning up any stale test entities...");
    try {
        await fetch(`${baseUrl}/Consultants(ID=11111111-1111-1111-1111-111111111111,IsActiveEntity=false)`, { method: 'DELETE', headers: adminHeaders });
        await fetch(`${baseUrl}/Consultants(ID=11111111-1111-1111-1111-111111111111,IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
        await fetch(`${baseUrl}/Projects(ID=22222222-2222-2222-2222-222222222222,IsActiveEntity=false)`, { method: 'DELETE', headers: adminHeaders });
        await fetch(`${baseUrl}/Projects(ID=22222222-2222-2222-2222-222222222222,IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
        await fetch(`${baseUrl}/Contracts(ID=c0000000-0000-0000-0000-000000000001,IsActiveEntity=false)`, { method: 'DELETE', headers: adminHeaders });
        await fetch(`${baseUrl}/Contracts(ID=c0000000-0000-0000-0000-000000000001,IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
        await fetch(`${baseUrl}/TimesheetHeaders(ID=d0000000-0000-0000-0000-000000000001,IsActiveEntity=false)`, { method: 'DELETE', headers: adminHeaders });
        await fetch(`${baseUrl}/TimesheetHeaders(ID=d0000000-0000-0000-0000-000000000001,IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
        await fetch(`${baseUrl}/Attachments(f0000000-0000-0000-0000-000000000001)`, { method: 'DELETE', headers: bobHeaders });
        await fetch(`${baseUrl}/Users(99999999-9999-9999-9999-999999999999)`, { method: 'DELETE', headers: adminHeaders });
    } catch (err) {
        // Safe to ignore if they don't exist
    }

    // 1. Create Consultant Alice (if not exists)
    console.log("\nTest 1: Creating Consultant Alice...");
    const resAlice = await fetch(`${baseUrl}/Consultants`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "11111111-1111-1111-1111-111111111111",
            firstName: "Alice",
            lastName: "Smith",
            email: "alice.smith@example.com",
            phone: "+1-555-0199",
            dateOfBirth: "1990-05-15",
            employeeId: "EMP001",
            billingType: "HOURLY",
            designation: "Senior Consultant",
            dateOfJoining: "2026-06-01",
            status_code: "ACTIVE",
            buyRate: 100.00,
            sellRate: 180.00,
            currency_code: "USD",
            country_code: "US",
            bankName: "First National Bank",
            bankAccountNumber: "1234-5678-9012",
            bankRoutingNumber: "987654321",
            swiftCode: "FNBBUS33"
        })
    });
    console.log(`Status: ${resAlice.status}`);
    assert.strictEqual(resAlice.status, 201);

    // Activate Alice draft
    const resActivateAliceDraft = await fetch(`${baseUrl}/Consultants(ID=11111111-1111-1111-1111-111111111111,IsActiveEntity=false)/ContractService.draftActivate`, {
        method: 'POST',
        headers: adminHeaders
    });
    console.log(`Activate Alice Draft status: ${resActivateAliceDraft.status}`);
    assert.ok(resActivateAliceDraft.status === 200 || resActivateAliceDraft.status === 201);

    // 2. Create Note on Alice
    console.log("\nTest 2: Creating a Note on Consultant Alice...");
    const resNote = await fetch(`${baseUrl}/Notes`, {
        method: 'POST',
        headers: bobHeaders,
        body: JSON.stringify({
            refId: "11111111-1111-1111-1111-111111111111",
            refType: "Consultants",
            title: "Onboarding Review",
            content: "Consultant completed training successfully."
        })
    });
    console.log(`Status: ${resNote.status}`);
    const noteData = await resNote.json();
    assert.strictEqual(resNote.status, 201, `Failed to create note: ${JSON.stringify(noteData)}`);
    assert.strictEqual(noteData.author, 'bob_consultant', 'Author was not automatically populated');
    console.log(`Success: Note created with author: ${noteData.author}`);

    // 3. Read Consultant Notes via Association
    console.log("\nTest 3: Reading Consultant Notes via Association...");
    const resNotesGet = await fetch(`${baseUrl}/Consultants(ID=11111111-1111-1111-1111-111111111111,IsActiveEntity=true)/notes`, {
        headers: bobHeaders
    });
    console.log(`Status: ${resNotesGet.status}`);
    const notesList = await resNotesGet.json();
    assert.strictEqual(resNotesGet.status, 200);
    assert.ok(notesList.value.length > 0, 'No notes retrieved');
    console.log(`Success: Found ${notesList.value.length} notes associated with Alice.`);

    // 4. Create Attachment Metadata on Alice
    console.log("\nTest 4: Creating Attachment Metadata...");
    const resAttachMeta = await fetch(`${baseUrl}/Attachments`, {
        method: 'POST',
        headers: bobHeaders,
        body: JSON.stringify({
            ID: "f0000000-0000-0000-0000-000000000001",
            refId: "11111111-1111-1111-1111-111111111111",
            refType: "Consultants",
            fileName: "resume.pdf",
            mimeType: "application/pdf",
            size: 1024
        })
    });
    console.log(`Status: ${resAttachMeta.status}`);
    const attachMeta = await resAttachMeta.json();
    assert.strictEqual(resAttachMeta.status, 201);
    assert.strictEqual(attachMeta.uploadedBy, 'bob_consultant');
    console.log(`Success: Attachment metadata created for ${attachMeta.fileName}`);

    // 5. Upload Attachment Content
    console.log("\nTest 5: Uploading Attachment Content...");
    const resUpload = await fetch(`${baseUrl}/Attachments(f0000000-0000-0000-0000-000000000001)/content`, {
        method: 'PUT',
        headers: {
            'Authorization': 'Basic ' + Buffer.from('bob_consultant:securepassword123').toString('base64'),
            'Content-Type': 'application/pdf'
        },
        body: Buffer.from('%PDF-1.4 mock pdf data content')
    });
    console.log(`Status: ${resUpload.status}`);
    assert.ok(resUpload.status === 204 || resUpload.status === 200);
    console.log("Success: Content uploaded.");

    // 6. Download Attachment Content
    console.log("\nTest 6: Downloading Attachment Content...");
    const resDownload = await fetch(`${baseUrl}/Attachments(f0000000-0000-0000-0000-000000000001)/content`, {
        headers: { 'Authorization': 'Basic ' + Buffer.from('bob_consultant:securepassword123').toString('base64') }
    });
    console.log(`Status: ${resDownload.status}`);
    const downloadBody = await resDownload.text();
    assert.strictEqual(resDownload.status, 200);
    assert.ok(downloadBody.includes('mock pdf data content'));
    console.log(`Success: Downloaded content matches: "${downloadBody}"`);

    // 7. Security: Non-Admin reads all Users (Should be filtered)
    console.log("\nTest 7: Bob (non-admin) reads Users list...");
    const resBobUsers = await fetch(`${baseUrl}/Users`, { headers: bobHeaders });
    console.log(`Status: ${resBobUsers.status}`);
    const bobUsersList = await resBobUsers.json();
    assert.strictEqual(resBobUsers.status, 200);
    // Should only contain Bob's user record
    assert.strictEqual(bobUsersList.value.length, 1);
    assert.strictEqual(bobUsersList.value[0].username, 'bob_consultant');
    console.log(`Success: Read filtered. Returned 1 record matching logged-in user.`);

    // 8. Security: Admin reads all Users (Should get all)
    console.log("\nTest 8: Admin reads Users list...");
    const resAdminUsers = await fetch(`${baseUrl}/Users`, { headers: adminHeaders });
    console.log(`Status: ${resAdminUsers.status}`);
    const adminUsersList = await resAdminUsers.json();
    assert.strictEqual(resAdminUsers.status, 200);
    assert.ok(adminUsersList.value.length > 1, 'Admin should see all users');
    console.log(`Success: Admin sees all ${adminUsersList.value.length} users.`);

    // 9. Admin creates user Charlie
    console.log("\nTest 9: Admin creates user Charlie directly...");
    const resCreateCharlie = await fetch(`${baseUrl}/Users`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "99999999-9999-9999-9999-999999999999",
            username: "charlie_vendor",
            password: "charliepass123",
            email: "charlie@example.com",
            userType_code: "VENDOR"
        })
    });
    console.log(`Status: ${resCreateCharlie.status}`);
    const charlieData = await resCreateCharlie.json();
    assert.strictEqual(resCreateCharlie.status, 201, `Failed to create Charlie: ${JSON.stringify(charlieData)}`);
    console.log("Success: Charlie created.");

    // 10. Security: Non-Admin attempts to delete Charlie (Expected: 403 Forbidden)
    console.log("\nTest 10: Non-Admin attempts to delete Charlie...");
    const resDeleteCharlie = await fetch(`${baseUrl}/Users(99999999-9999-9999-9999-999999999999)`, {
        method: 'DELETE',
        headers: bobHeaders
    });
    console.log(`Status: ${resDeleteCharlie.status}`);
    assert.strictEqual(resDeleteCharlie.status, 403);
    console.log("Success: Deletion blocked with 403 Forbidden.");

    // 11. Admin resets Charlie's password via custom action
    console.log("\nTest 11: Admin resets Charlie's password...");
    const resResetPass = await fetch(`${baseUrl}/resetPassword`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            userId: "99999999-9999-9999-9999-999999999999",
            newPassword: "charlieResetNewPass!"
        })
    });
    console.log(`Status: ${resResetPass.status}`);
    const resetResult = await resResetPass.json();
    assert.strictEqual(resResetPass.status, 200);
    assert.ok(resetResult.value.includes('successfully reset'));
    console.log(`Success: Password reset result: "${resetResult.value}"`);

    // 12. Upload Profile Picture for Charlie
    console.log("\nTest 12: Uploading Profile Picture for Charlie...");
    const resProfilePic = await fetch(`${baseUrl}/Users(99999999-9999-9999-9999-999999999999)/profilePic`, {
        method: 'PUT',
        headers: {
            'Authorization': 'Basic ' + Buffer.from('admin_user:adminpassword').toString('base64'),
            'Content-Type': 'image/png'
        },
        body: Buffer.from('MOCK_IMAGE_BINARY_DATA')
    });
    console.log(`Status: ${resProfilePic.status}`);
    assert.ok(resProfilePic.status === 204 || resProfilePic.status === 200);

    // Download and verify profile picture
    const resProfilePicGet = await fetch(`${baseUrl}/Users(99999999-9999-9999-9999-999999999999)/profilePic`, {
        headers: adminHeaders
    });
    console.log(`Download Status: ${resProfilePicGet.status}`);
    const profilePicContent = await resProfilePicGet.text();
    assert.strictEqual(profilePicContent, 'MOCK_IMAGE_BINARY_DATA');
    console.log("Success: Profile picture uploaded and retrieved successfully.");

    // 13. Create Project Alpha (if not exists)
    console.log("\nTest 13: Creating Project Alpha for validity checks...");
    const resProj = await fetch(`${baseUrl}/Projects`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "22222222-2222-2222-2222-222222222222",
            name: "Project Alpha",
            description: "Enterprise ERP roll out",
            startDate: "2026-06-01",
            endDate: "2026-12-31",
            status_code: "ACTIVE"
        })
    });
    console.log(`Project status: ${resProj.status}`);
    assert.strictEqual(resProj.status, 201);

    // Activate Project Alpha Draft
    const resActivateProj = await fetch(`${baseUrl}/Projects(ID=22222222-2222-2222-2222-222222222222,IsActiveEntity=false)/ContractService.draftActivate`, {
        method: 'POST',
        headers: adminHeaders
    });
    console.log(`Activate Project status: ${resActivateProj.status}`);
    assert.ok(resActivateProj.status === 200 || resActivateProj.status === 201);

    // Map Bob to Project Alpha (needed for timesheet logging)
    // Map Bob to Project Alpha (needed for timesheet logging)
    console.log("\nTest 13: Starting draft edit on Alice to add Project Assignment...");
    const resEditAlice = await fetch(`${baseUrl}/Consultants(ID=11111111-1111-1111-1111-111111111111,IsActiveEntity=true)/ContractService.draftEdit`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ PreserveChanges: true })
    });
    console.log(`Draft Edit status: ${resEditAlice.status}`);
    assert.strictEqual(resEditAlice.status, 201);

    const resAssignBob = await fetch(`${baseUrl}/Consultants(ID=11111111-1111-1111-1111-111111111111,IsActiveEntity=false)/assignments`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "33333333-3333-3333-3333-333333333333",
            project_ID: "22222222-2222-2222-2222-222222222222",
            startDate: "2026-05-01",
            endDate: "2026-08-31",
            projectRate: 150.00,
            currency_code: "USD"
        })
    });
    console.log(`Assignment status: ${resAssignBob.status}`);
    assert.strictEqual(resAssignBob.status, 201);

    const resActivateAlice = await fetch(`${baseUrl}/Consultants(ID=11111111-1111-1111-1111-111111111111,IsActiveEntity=false)/ContractService.draftActivate`, {
        method: 'POST',
        headers: adminHeaders
    });
    console.log(`Activate Alice status: ${resActivateAlice.status}`);
    assert.strictEqual(resActivateAlice.status, 200);

    // 14. Try logging timesheet when no active contract exists (expect block)
    console.log("\nTest 14: Creating timesheet when no active contract exists...");
    const headerDraftId = "d0000000-0000-0000-0000-000000000001";
    
    // Create draft header
    const resHeaderDraft14 = await fetch(`${baseUrl}/TimesheetHeaders`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: headerDraftId,
            timesheetNumber: "TS-TEST-HEADER",
            consultant_ID: "11111111-1111-1111-1111-111111111111",
            billingType: "HOURLY"
        })
    });
    assert.strictEqual(resHeaderDraft14.status, 201);

    // Create draft item under header draft
    const resTSNoContract = await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=false)/items`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "55555555-5555-5555-5555-555555555555",
            project_ID: "22222222-2222-2222-2222-222222222222",
            date: "2026-06-15",
            hoursWorked: 8.00,
            description: "Work on ERP",
            taskDetails: "Initial ERP architecture drafting",
            type_code: "HOURLY"
        })
    });
    assert.strictEqual(resTSNoContract.status, 201);

    // Try to activate - should fail since no active contract exists
    const resActivate14 = await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=false)/ContractService.draftActivate`, {
        method: 'POST',
        headers: adminHeaders
    });
    console.log(`Status: ${resActivate14.status}`);
    const tsNoContractData = await resActivate14.json();
    assert.strictEqual(resActivate14.status, 400);
    assert.ok(tsNoContractData.error.message.includes('No active contracts found'));
    console.log(`Success: Blocked timesheet with message: "${tsNoContractData.error.message}"`);

    // Clean up draft header
    await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=false)`, {
        method: 'DELETE',
        headers: adminHeaders
    });

    // 15. Create Active Contract (Budget: 10,000, Date: 2026-06-01 to 2026-12-31)
    console.log("\nTest 15: Creating Active Contract...");
    const resContract = await fetch(`${baseUrl}/Contracts`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "c0000000-0000-0000-0000-000000000001",
            contractNumber: "CON-2026-001",
            description: "Standard service agreement for Project Alpha",
            startDate: "2026-06-01",
            endDate: "2026-12-31",
            value: 10000.00,
            currency_code: "USD",
            project_ID: "22222222-2222-2222-2222-222222222222",
            status_code: "ACTIVE"
        })
    });
    console.log(`Contract status: ${resContract.status}`);
    assert.strictEqual(resContract.status, 201);

    // Activate Contract Draft
    const resActivateContract = await fetch(`${baseUrl}/Contracts(ID=c0000000-0000-0000-0000-000000000001,IsActiveEntity=false)/ContractService.draftActivate`, {
        method: 'POST',
        headers: adminHeaders
    });
    console.log(`Activate Contract status: ${resActivateContract.status}`);
    assert.ok(resActivateContract.status === 200 || resActivateContract.status === 201);

    // 16. Log timesheet outside contract dates (e.g. 2026-05-15) - expect block
    console.log("\nTest 16: Creating timesheet outside Contract validity period...");
    
    // Create draft header
    const resHeaderDraft16 = await fetch(`${baseUrl}/TimesheetHeaders`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: headerDraftId,
            timesheetNumber: "TS-TEST-HEADER",
            consultant_ID: "11111111-1111-1111-1111-111111111111",
            billingType: "HOURLY"
        })
    });
    assert.strictEqual(resHeaderDraft16.status, 201);

    // Create draft item under header draft
    const resTSOutsideRange = await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=false)/items`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "55555555-5555-5555-5555-555555555555",
            project_ID: "22222222-2222-2222-2222-222222222222",
            date: "2026-05-15", // Before contract start
            hoursWorked: 8.00,
            description: "Pre-onboarding work",
            taskDetails: "Setup and prerequisites check",
            type_code: "HOURLY"
        })
    });
    assert.strictEqual(resTSOutsideRange.status, 201);

    // Try to activate - should fail
    const resActivate16 = await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=false)/ContractService.draftActivate`, {
        method: 'POST',
        headers: adminHeaders
    });
    console.log(`Status: ${resActivate16.status}`);
    const tsOutsideData = await resActivate16.json();
    assert.strictEqual(resActivate16.status, 400);
    assert.ok(tsOutsideData.error.message.includes('falls outside the validity period'));
    console.log(`Success: Blocked timesheet outside range: "${tsOutsideData.error.message}"`);

    // Clean up draft header
    await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=false)`, {
        method: 'DELETE',
        headers: adminHeaders
    });

    // 17. Create timesheet inside validity window (Expected: 201)
    console.log("\nTest 17: Creating timesheet inside Contract validity period...");
    
    // Create draft header
    const resHeaderDraft17 = await fetch(`${baseUrl}/TimesheetHeaders`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: headerDraftId,
            timesheetNumber: "TS-TEST-HEADER",
            consultant_ID: "11111111-1111-1111-1111-111111111111",
            billingType: "HOURLY"
        })
    });
    assert.strictEqual(resHeaderDraft17.status, 201);

    // Create draft item under header draft
    const resTSOk = await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=false)/items`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "55555555-5555-5555-5555-555555555555",
            project_ID: "22222222-2222-2222-2222-222222222222",
            date: "2026-06-15",
            hoursWorked: 8.00,
            description: "Initial task work",
            taskDetails: "Creating database structure modules and test validations",
            type_code: "HOURLY",
            status_code: "APPROVED" // Make sure it's approved for billing
        })
    });
    assert.strictEqual(resTSOk.status, 201);

    // Activate the header draft
    const resActivate17 = await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=false)/ContractService.draftActivate`, {
        method: 'POST',
        headers: adminHeaders
    });
    console.log(`Status: ${resActivate17.status}`);
    assert.ok(resActivate17.status === 200 || resActivate17.status === 201);
    console.log("Success: Timesheet logged and approved.");

    // 18. Create Receivable Purchase Order (Amount: 5,000)
    console.log("\nTest 18: Creating PO with limit 5,000...");
    const resPO = await fetch(`${baseUrl}/PurchaseOrders`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "p0000000-0000-0000-0000-000000000001",
            poNumber: "PO-9999",
            amount: 5000.00,
            currency_code: "USD",
            date: "2026-06-01",
            poType_code: "RECEIVABLE",
            contract_ID: "c0000000-0000-0000-0000-000000000001",
            status_code: "APPROVED"
        })
    });
    console.log(`PO status: ${resPO.status}`);
    assert.strictEqual(resPO.status, 201);

    // 19. Create Invoice Draft (Linked to Contract)
    console.log("\nTest 19: Creating Invoice Draft...");
    const resInvDraft = await fetch(`${baseUrl}/Invoices`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
            ID: "e0000000-0000-0000-0000-000000000001",
            invoiceNumber: "INV-001",
            invoiceDate: "2026-06-30",
            contract_ID: "c0000000-0000-0000-0000-000000000001",
            status_code: "DRAFT"
        })
    });
    console.log(`Invoice Draft status: ${resInvDraft.status}`);
    assert.strictEqual(resInvDraft.status, 201);

    // 20. Try to save Invoice with budget exceeding PO Limit (amount = 6000, exceeds PO limit of 5000)
    console.log("\nTest 20: Activating Invoice with amount exceeding PO limit (Amount: 6,000)...");
    const resInvExceed = await fetch(`${baseUrl}/Invoices(ID=e0000000-0000-0000-0000-000000000001,IsActiveEntity=true)`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({
            amount: 6000.00,
            status_code: "APPROVED"
        })
    });
    console.log(`Status: ${resInvExceed.status}`);
    const invExceedData = await resInvExceed.json();
    assert.strictEqual(resInvExceed.status, 400);
    assert.ok(invExceedData.error.message.includes('exceeds the total active Purchase Order limit'));
    console.log(`Success: Blocked invoice activation with message: "${invExceedData.error.message}"`);

    // 21. Activate Invoice with valid amount (Amount: 4,000, fits within PO 5,000 limit)
    console.log("\nTest 21: Activating Invoice with valid amount (Amount: 4,000)...");
    const resInvValid = await fetch(`${baseUrl}/Invoices(ID=e0000000-0000-0000-0000-000000000001,IsActiveEntity=true)`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({
            amount: 4000.00,
            status_code: "APPROVED"
        })
    });
    console.log(`Status: ${resInvValid.status}`);
    assert.ok(resInvValid.status === 200 || resInvValid.status === 204);
    console.log("Success: Invoice activated.");

    // Clean up
    console.log("\nCleanup: Deleting Charlie User and test Invoice...");
    await fetch(`${baseUrl}/Invoices(ID=e0000000-0000-0000-0000-000000000001,IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
    await fetch(`${baseUrl}/Users(99999999-9999-9999-9999-999999999999)`, { method: 'DELETE', headers: adminHeaders });
    await fetch(`${baseUrl}/TimesheetHeaders(ID=${headerDraftId},IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
    await fetch(`${baseUrl}/PurchaseOrders(p0000000-0000-0000-0000-000000000001)`, { method: 'DELETE', headers: adminHeaders });
    await fetch(`${baseUrl}/Contracts(ID=c0000000-0000-0000-0000-000000000001,IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
    await fetch(`${baseUrl}/Projects(ID=22222222-2222-2222-2222-222222222222,IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
    await fetch(`${baseUrl}/Consultants(ID=11111111-1111-1111-1111-111111111111,IsActiveEntity=true)`, { method: 'DELETE', headers: adminHeaders });
    console.log("Cleanup done.");

    console.log("\nAll new feature validation, security, and lifecycle tests passed successfully!");
}

runTests().catch(err => {
    console.error("\nTest execution failed: ", err);
    process.exit(1);
});
