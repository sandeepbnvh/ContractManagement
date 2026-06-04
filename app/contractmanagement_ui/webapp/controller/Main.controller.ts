import Controller from "sap/ui/core/mvc/Controller";
import JSONModel from "sap/ui/model/json/JSONModel";
import MessageToast from "sap/m/MessageToast";
import MessageBox from "sap/m/MessageBox";
import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";
import Event from "sap/ui/base/Event";

/**
 * @namespace com.contractmanagementui.controller
 */
export default class Main extends Controller {
    private _selectedId: string | null = null;
    private _selectedType: string | null = null;
    private _selectedUserIdForReset: string | null = null;
    private _activeToken: string | null = null;

    public onInit(): void {
        const oStatsModel = new JSONModel({
            consultants: 0,
            projects: 0,
            contracts: 0,
            invoices: 0
        });
        this.getView().setModel(oStatsModel, "stats");

        // Initialize session to anonymous by default
        this.updateAuthHeaders("anonymous");
    }

    private _getAuthHeaders(): Record<string, string> {
        const headers: Record<string, string> = {
            "Content-Type": "application/json"
        };
        if (this._activeToken) {
            headers["Authorization"] = "Bearer " + this._activeToken;
        }
        return headers;
    }

    public async updateAuthHeaders(sUserKey: string): Promise<void> {
        const oModel = this.getOwnerComponent().getModel() as any;
        
        if (sUserKey === "anonymous") {
            this._activeToken = null;
            oModel.changeHttpHeaders({});
            const oAdminTab = this.byId("userManagementTab") as any;
            if (oAdminTab) {
                oAdminTab.setVisible(false);
            }
            oModel.refresh();
            this.loadStats();
        } else {
            const username = sUserKey;
            const password = sUserKey === "admin_user" ? "adminpassword" : "securepassword123";
            
            try {
                const res = await fetch("/odata/v4/contract/login", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ username, password })
                });
                
                if (res.ok) {
                    const data = await res.json();
                    const oValue = data.value || data;
                    this._activeToken = oValue.token;
                    
                    oModel.changeHttpHeaders({
                        "Authorization": "Bearer " + this._activeToken
                    });
                    
                    const oAdminTab = this.byId("userManagementTab") as any;
                    if (oAdminTab) {
                        oAdminTab.setVisible(sUserKey === "admin_user");
                    }
                    
                    oModel.refresh();
                    this.loadStats();
                } else {
                    MessageToast.show("Authentication failed.");
                }
            } catch (e) {
                console.error("Login failed", e);
            }
        }
    }

    public onUserSimulatedChange(oEvent: Event): void {
        const sKey = (oEvent.getParameter("selectedItem") as any).getKey();
        this.updateAuthHeaders(sKey);
        MessageToast.show("Switched session role to: " + sKey);
    }

    public async loadStats(): Promise<void> {
        const headers = this._getAuthHeaders();
        const statsModel = this.getView().getModel("stats") as JSONModel;

        const fetchCount = async (entity: string): Promise<number> => {
            try {
                const res = await fetch(`/odata/v4/contract/${entity}/$count`, { headers });
                if (res.ok) {
                    const text = await res.text();
                    return parseInt(text, 10) || 0;
                }
            } catch (e) {
                console.error("Count fetch failed for " + entity, e);
            }
            return 0;
        };

        const [cCount, pCount, conCount, invCount] = await Promise.all([
            fetchCount("Consultants"),
            fetchCount("Projects"),
            fetchCount("Contracts"),
            fetchCount("Invoices")
        ]);

        statsModel.setProperty("/consultants", cCount);
        statsModel.setProperty("/projects", pCount);
        statsModel.setProperty("/contracts", conCount);
        statsModel.setProperty("/invoices", invCount);
    }

    // --- CONSULTANTS ---
    
    public onSearchConsultants(oEvent: Event): void {
        const sQuery = oEvent.getParameter("query") || oEvent.getParameter("newValue");
        const oTable = this.byId("consultantsTable") as any;
        const oBinding = oTable.getBinding("items");
        
        if (sQuery) {
            const oFilter = new Filter({
                filters: [
                    new Filter("firstName", FilterOperator.Contains, sQuery),
                    new Filter("lastName", FilterOperator.Contains, sQuery),
                    new Filter("designation", FilterOperator.Contains, sQuery)
                ],
                and: false
            });
            oBinding.filter(oFilter);
        } else {
            oBinding.filter([]);
        }
    }

    public async onConsultantSelect(oEvent: Event): Promise<void> {
        const oContext = oEvent.getParameter("listItem").getBindingContext();
        const oDialog = this.byId("consultantDialog") as any;
        oDialog.setBindingContext(oContext);

        const consultantId = oContext.getProperty("ID");
        this._selectedId = consultantId;
        this._selectedType = "Consultants";

        // Query linked user account to retrieve profile picture link
        try {
            const res = await fetch(`/odata/v4/contract/Users?$filter=consultant_ID eq ${consultantId}`, {
                headers: this._getAuthHeaders()
            });
            const data = await res.json();
            const oImage = this.byId("c_profilePic") as any;
            if (data.value && data.value.length > 0) {
                const userId = data.value[0].ID;
                oImage.setSrc(`/odata/v4/contract/Users(${userId})/profilePic?t=${Date.now()}`);
            } else {
                oImage.setSrc("");
            }
        } catch (e) {
            this.byId("c_profilePic").setSrc("");
        }

        oDialog.open();
    }

    public onAddConsultantPress(): void {
        const oTable = this.byId("consultantsTable") as any;
        const oBinding = oTable.getBinding("items");
        const oContext = oBinding.create({
            firstName: "",
            lastName: "",
            email: "",
            phone: "",
            status_code: "ACTIVE",
            sellRate: 0.00,
            buyRate: 0.00,
            currency_code: "USD",
            country_code: "US"
        });

        const oDialog = this.byId("consultantDialog") as any;
        oDialog.setBindingContext(oContext);
        this.byId("c_profilePic").setSrc("");
        this._selectedId = oContext.getProperty("ID");
        this._selectedType = "Consultants";

        oDialog.open();
    }

    public onSaveConsultant(): void {
        const oModel = this.getOwnerComponent().getModel() as any;
        oModel.submitBatch("$auto").then(() => {
            MessageToast.show("Consultant profile updated successfully.");
            this.byId("consultantDialog").close();
            this.loadStats();
        }).catch((err: any) => {
            MessageBox.error("Save Failed: " + err.message);
        });
    }

    public onCloseConsultantDialog(): void {
        const oDialog = this.byId("consultantDialog") as any;
        const oContext = oDialog.getBindingContext();
        if (oContext && oContext.isTransient()) {
            oContext.delete();
        }
        oDialog.close();
    }

    public async onProfilePicUpload(): Promise<void> {
        const fileUploader = this.byId("profilePicUploader") as any;
        const domRef = fileUploader.getFocusDomRef();
        const file = domRef.files ? domRef.files[0] : null;
        if (!file) {
            MessageToast.show("Please select a file first.");
            return;
        }

        // Fetch user linked to this consultant
        try {
            const res = await fetch(`/odata/v4/contract/Users?$filter=consultant_ID eq ${this._selectedId}`, {
                headers: this._getAuthHeaders()
            });
            const data = await res.json();
            if (!data.value || data.value.length === 0) {
                MessageToast.show("No User Account linked to this consultant. Please link/create a user account first.");
                return;
            }
            const userId = data.value[0].ID;

            const uploadRes = await fetch(`/odata/v4/contract/Users(${userId})/profilePic`, {
                method: "PUT",
                headers: {
                    ...this._getAuthHeaders(),
                    "Content-Type": file.type
                },
                body: file
            });

            if (uploadRes.ok) {
                MessageToast.show("Profile picture uploaded.");
                this.byId("c_profilePic").setSrc(`/odata/v4/contract/Users(${userId})/profilePic?t=${Date.now()}`);
            } else {
                const err = await uploadRes.json();
                MessageBox.error(err.error.message || "Failed to upload photo.");
            }
        } catch (e: any) {
            MessageBox.error("Upload error: " + e.message);
        }
    }

    // --- PROJECTS ---
    
    public onProjectSelect(oEvent: Event): void {
        const oContext = oEvent.getParameter("listItem").getBindingContext();
        const oDialog = this.byId("projectDialog") as any;
        oDialog.setBindingContext(oContext);
        this._selectedId = oContext.getProperty("ID");
        this._selectedType = "Projects";
        oDialog.open();
    }

    public onAddProjectPress(): void {
        const oTable = this.byId("projectsTable") as any;
        const oBinding = oTable.getBinding("items");
        const oContext = oBinding.create({
            name: "",
            description: "",
            startDate: new Date().toISOString().split("T")[0],
            endDate: new Date().toISOString().split("T")[0],
            status_code: "PLANNED"
        });

        const oDialog = this.byId("projectDialog") as any;
        oDialog.setBindingContext(oContext);
        this._selectedId = oContext.getProperty("ID");
        this._selectedType = "Projects";
        oDialog.open();
    }

    public onSaveProject(): void {
        const oModel = this.getOwnerComponent().getModel() as any;
        oModel.submitBatch("$auto").then(() => {
            MessageToast.show("Project details saved.");
            this.byId("projectDialog").close();
            this.loadStats();
        }).catch((err: any) => {
            MessageBox.error("Save Failed: " + err.message);
        });
    }

    public onCloseProjectDialog(): void {
        const oDialog = this.byId("projectDialog") as any;
        const oContext = oDialog.getBindingContext();
        if (oContext && oContext.isTransient()) {
            oContext.delete();
        }
        oDialog.close();
    }

    // --- CONTRACTS ---
    
    public onContractSelect(oEvent: Event): void {
        const oContext = oEvent.getParameter("listItem").getBindingContext();
        const oDialog = this.byId("contractDialog") as any;
        oDialog.setBindingContext(oContext);
        this._selectedId = oContext.getProperty("ID");
        this._selectedType = "Contracts";
        oDialog.open();
    }

    public onAddContractPress(): void {
        const oTable = this.byId("contractsTable") as any;
        const oBinding = oTable.getBinding("items");
        const oContext = oBinding.create({
            contractNumber: "CON-2026-",
            description: "",
            value: 0.00,
            currency_code: "USD",
            startDate: new Date().toISOString().split("T")[0],
            endDate: new Date().toISOString().split("T")[0],
            status_code: "DRAFT"
        });

        const oDialog = this.byId("contractDialog") as any;
        oDialog.setBindingContext(oContext);
        this._selectedId = oContext.getProperty("ID");
        this._selectedType = "Contracts";
        oDialog.open();
    }

    public onSaveContract(): void {
        const oModel = this.getOwnerComponent().getModel() as any;
        oModel.submitBatch("$auto").then(() => {
            MessageToast.show("Contract details saved.");
            this.byId("contractDialog").close();
            this.loadStats();
        }).catch((err: any) => {
            MessageBox.error("Save Failed: " + err.message);
        });
    }

    public onCloseContractDialog(): void {
        const oDialog = this.byId("contractDialog") as any;
        const oContext = oDialog.getBindingContext();
        if (oContext && oContext.isTransient()) {
            oContext.delete();
        }
        oDialog.close();
    }

    // --- TIMESHEETS ---
    
    public onLogTimePress(): void {
        this.byId("timesheetDialog").open();
    }

    public async onSaveTimesheet(): Promise<void> {
        const payload = {
            consultant_ID: this.byId("ts_consultant").getSelectedKey(),
            project_ID: this.byId("ts_project").getSelectedKey(),
            date: this.byId("ts_date").getValue(),
            hoursWorked: parseFloat(this.byId("ts_hours").getValue() || "0"),
            type_code: this.byId("ts_type").getSelectedKey(),
            description: this.byId("ts_description").getValue(),
            taskDetails: this.byId("ts_taskDetails").getValue(),
            status_code: "SUBMITTED"
        };

        if (!payload.consultant_ID || !payload.project_ID || !payload.date || !payload.hoursWorked) {
            MessageToast.show("Please fill out all required timesheet fields.");
            return;
        }

        try {
            const res = await fetch("/odata/v4/contract/Timesheets", {
                method: "POST",
                headers: this._getAuthHeaders(),
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                MessageToast.show("Timesheet logged successfully.");
                this.byId("timesheetDialog").close();
                this.byId("timesheetsTable").getBinding("items").refresh();
            } else {
                const err = await res.json();
                MessageBox.error(err.error.message || "Failed to log timesheet.");
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    public onCloseTimesheetDialog(): void {
        this.byId("timesheetDialog").close();
    }

    public async onApproveTimesheet(oEvent: Event): Promise<void> {
        const oContext = oEvent.getSource().getBindingContext();
        const timesheetId = oContext.getProperty("ID");

        try {
            const res = await fetch(`/odata/v4/contract/Timesheets(${timesheetId})`, {
                method: "PATCH",
                headers: this._getAuthHeaders(),
                body: JSON.stringify({ status_code: "APPROVED" })
            });

            if (res.ok) {
                MessageToast.show("Timesheet approved.");
                this.byId("timesheetsTable").getBinding("items").refresh();
            } else {
                const err = await res.json();
                MessageBox.error(err.error.message || "Failed to approve timesheet.");
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    // --- INVOICES ---
    
    public onCreateInvoiceDraftPress(): void {
        this.byId("invoiceDialog").open();
    }

    public async onSaveInvoiceDraft(): Promise<void> {
        const payload = {
            invoiceNumber: this.byId("inv_number").getValue(),
            contract_ID: this.byId("inv_contract").getSelectedKey(),
            invoiceDate: this.byId("inv_date").getValue(),
            status_code: "DRAFT"
        };

        if (!payload.invoiceNumber || !payload.contract_ID) {
            MessageToast.show("Invoice Number and Contract are required.");
            return;
        }

        try {
            const res = await fetch("/odata/v4/contract/Invoices", {
                method: "POST",
                headers: this._getAuthHeaders(),
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                MessageToast.show("Invoice draft created.");
                this.byId("invoiceDialog").close();
                this.byId("invoicesTable").getBinding("items").refresh();
                this.loadStats();
            } else {
                const err = await res.json();
                MessageBox.error(err.error.message || "Failed to create invoice draft.");
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    public onCloseInvoiceDialog(): void {
        this.byId("invoiceDialog").close();
    }

    public async onActivateInvoice(oEvent: Event): Promise<void> {
        const oContext = oEvent.getSource().getBindingContext();
        const invoiceId = oContext.getProperty("ID");

        try {
            const res = await fetch(`/odata/v4/contract/Invoices(${invoiceId})`, {
                method: "PATCH",
                headers: this._getAuthHeaders(),
                body: JSON.stringify({ status_code: "APPROVED" })
            });

            if (res.ok) {
                MessageToast.show("Invoice activated and approved.");
                this.byId("invoicesTable").getBinding("items").refresh();
                this.loadStats();
            } else {
                const err = await res.json();
                // This will trigger our contract budget limit and PO budget limit errors beautifully!
                MessageBox.error("Activation Blocked: " + (err.error.message || "Budget validation failed."));
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    // --- PURCHASE ORDERS ---
    
    public onAddPOPress(): void {
        this.byId("poDialog").open();
    }

    public async onSavePO(): Promise<void> {
        const payload = {
            poNumber: this.byId("po_number").getValue(),
            contract_ID: this.byId("po_contract").getSelectedKey(),
            amount: parseFloat(this.byId("po_amount").getValue() || "0"),
            currency_code: this.byId("po_currency").getValue() || "USD",
            poType_code: this.byId("po_type").getSelectedKey(),
            date: this.byId("po_date").getValue() || new Date().toISOString().split("T")[0],
            status_code: "APPROVED"
        };

        if (!payload.poNumber || !payload.contract_ID || !payload.amount) {
            MessageToast.show("Please fill out required fields.");
            return;
        }

        try {
            const res = await fetch("/odata/v4/contract/PurchaseOrders", {
                method: "POST",
                headers: this._getAuthHeaders(),
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                MessageToast.show("Purchase Order created successfully.");
                this.byId("poDialog").close();
                this.byId("poTable").getBinding("items").refresh();
            } else {
                const err = await res.json();
                MessageBox.error(err.error.message || "Failed to create PO.");
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    public onClosePODialog(): void {
        this.byId("poDialog").close();
    }

    // --- USER MANAGEMENT (ADMIN ONLY) ---
    
    public onAddUserPress(): void {
        this.byId("userDialog").open();
    }

    public async onSaveUser(): Promise<void> {
        const payload = {
            username: this.byId("u_username").getValue(),
            password: this.byId("u_password").getValue(),
            email: this.byId("u_email").getValue(),
            userType_code: this.byId("u_role").getSelectedKey(),
            consultant_ID: this.byId("u_consultant").getSelectedKey() || null
        };

        if (!payload.username || !payload.password || !payload.email) {
            MessageToast.show("Please fill in username, password, and email.");
            return;
        }

        try {
            const res = await fetch("/odata/v4/contract/Users", {
                method: "POST",
                headers: this._getAuthHeaders(),
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                MessageToast.show("User account created successfully.");
                this.byId("userDialog").close();
                this.byId("usersTable").getBinding("items").refresh();
            } else {
                const err = await res.json();
                MessageBox.error(err.error.message || "Failed to create user.");
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    public onCloseUserDialog(): void {
        this.byId("userDialog").close();
    }

    public onResetPasswordPress(oEvent: Event): void {
        const oContext = oEvent.getSource().getBindingContext();
        this._selectedUserIdForReset = oContext.getProperty("ID");
        this.byId("resetPasswordDialog").open();
    }

    public async onSaveResetPassword(): Promise<void> {
        const password = this.byId("u_resetNewPass").getValue();
        if (!password) {
            MessageToast.show("Password cannot be empty.");
            return;
        }

        try {
            const res = await fetch("/odata/v4/contract/resetPassword", {
                method: "POST",
                headers: this._getAuthHeaders(),
                body: JSON.stringify({
                    userId: this._selectedUserIdForReset,
                    newPassword: password
                })
            });

            if (res.ok) {
                MessageToast.show("Password successfully reset.");
                this.byId("resetPasswordDialog").close();
                this.byId("u_resetNewPass").setValue("");
                this._selectedUserIdForReset = null;
            } else {
                const err = await res.json();
                MessageBox.error(err.error.message || "Failed to reset password.");
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    public onCloseResetPasswordDialog(): void {
        this.byId("resetPasswordDialog").close();
        this._selectedUserIdForReset = null;
    }

    public async onDeleteUserPress(oEvent: Event): Promise<void> {
        const oContext = oEvent.getSource().getBindingContext();
        const userId = oContext.getProperty("ID");

        MessageBox.confirm("Are you sure you want to delete this user account?", {
            onClose: async (sAction: string) => {
                if (sAction === "OK") {
                    try {
                        const res = await fetch(`/odata/v4/contract/Users(${userId})`, {
                            method: "DELETE",
                            headers: this._getAuthHeaders()
                        });
                        if (res.ok) {
                            MessageToast.show("User deleted successfully.");
                            this.byId("usersTable").getBinding("items").refresh();
                        } else {
                            const err = await res.json();
                            MessageBox.error(err.error.message || "Failed to delete user.");
                        }
                    } catch (e: any) {
                        MessageBox.error("Network Error: " + e.message);
                    }
                }
            }
        });
    }

    // --- GENERIC NOTES ---
    
    public onNotesPress(oEvent: Event): void {
        const oContext = oEvent.getSource().getBindingContext();
        this._selectedId = oContext.getProperty("ID");
        const sPath = oContext.getPath();
        // Determine type from binding path
        if (sPath.includes("Timesheets")) {
            this._selectedType = "Timesheets";
        } else if (sPath.includes("Invoices")) {
            this._selectedType = "Invoices";
        }
        
        this.onManageNotesForSelected();
    }

    public onManageNotesForSelected(): void {
        this._loadNotes();
        this.byId("notesDialog").open();
    }

    private async _loadNotes(): Promise<void> {
        try {
            const res = await fetch(`/odata/v4/contract/Notes?$filter=refId eq ${this._selectedId} and refType eq '${this._selectedType}'`, {
                headers: this._getAuthHeaders()
            });
            const data = await res.json();
            const oNotesModel = new JSONModel({ notes: data.value || [] });
            this.getView().setModel(oNotesModel, "notesModel");
        } catch (e) {
            console.error("Notes load failed", e);
        }
    }

    public async onSaveNote(): Promise<void> {
        const title = this.byId("note_title").getValue();
        const content = this.byId("note_content").getValue();

        if (!title || !content) {
            MessageToast.show("Please fill out Title and Content.");
            return;
        }

        try {
            const res = await fetch("/odata/v4/contract/Notes", {
                method: "POST",
                headers: this._getAuthHeaders(),
                body: JSON.stringify({
                    refId: this._selectedId,
                    refType: this._selectedType,
                    title,
                    content
                })
            });

            if (res.ok) {
                MessageToast.show("Note added successfully.");
                this.byId("note_title").setValue("");
                this.byId("note_content").setValue("");
                this._loadNotes();
            } else {
                const err = await res.json();
                MessageBox.error(err.error.message || "Failed to save note.");
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    public onCloseNotesDialog(): void {
        this.byId("notesDialog").close();
    }

    // --- GENERIC ATTACHMENTS ---
    
    public onManageAttachmentsForSelected(): void {
        this._loadAttachments();
        this.byId("attachmentsDialog").open();
    }

    private async _loadAttachments(): Promise<void> {
        try {
            const res = await fetch(`/odata/v4/contract/Attachments?$filter=refId eq ${this._selectedId} and refType eq '${this._selectedType}'`, {
                headers: this._getAuthHeaders()
            });
            const data = await res.json();
            const oAttachModel = new JSONModel({ attachments: data.value || [] });
            this.getView().setModel(oAttachModel, "attachmentsModel");
        } catch (e) {
            console.error("Attachments load failed", e);
        }
    }

    public async onUploadAttachment(): Promise<void> {
        const fileUploader = this.byId("genericFileUploader") as any;
        const domRef = fileUploader.getFocusDomRef();
        const file = domRef.files ? domRef.files[0] : null;
        if (!file) {
            MessageToast.show("Please browse and select a file to upload.");
            return;
        }

        try {
            // 1. Create Attachment Metadata entry
            const metaRes = await fetch("/odata/v4/contract/Attachments", {
                method: "POST",
                headers: this._getAuthHeaders(),
                body: JSON.stringify({
                    refId: this._selectedId,
                    refType: this._selectedType,
                    fileName: file.name,
                    mimeType: file.type,
                    size: file.size
                })
            });

            if (!metaRes.ok) {
                const err = await metaRes.json();
                MessageBox.error(err.error.message || "Failed to create attachment metadata.");
                return;
            }

            const metaData = await metaRes.json();
            const attachmentId = metaData.ID;

            // 2. Upload binary payload via PUT to media resource content endpoint
            const binaryRes = await fetch(`/odata/v4/contract/Attachments(${attachmentId})/content`, {
                method: "PUT",
                headers: {
                    ...this._getAuthHeaders(),
                    "Content-Type": file.type
                },
                body: file
            });

            if (binaryRes.ok) {
                MessageToast.show("File uploaded successfully.");
                fileUploader.setValue("");
                this._loadAttachments();
            } else {
                const err = await binaryRes.json();
                MessageBox.error(err.error.message || "Failed to upload file content.");
            }
        } catch (e: any) {
            MessageBox.error("Network Error: " + e.message);
        }
    }

    public onDownloadAttachmentPress(oEvent: Event): void {
        const oContext = oEvent.getSource().getBindingContext("attachmentsModel");
        const attachmentId = oContext.getProperty("ID");
        const fileName = oContext.getProperty("fileName");

        // We can just open or trigger a download request in a new window/tab
        // under browser environment. It will fetch the binary data stream
        const sUrl = `/odata/v4/contract/Attachments(${attachmentId})/content`;
        
        // Simulating standard click on a dynamic link to force download with auth parameters
        const link = document.createElement("a");
        link.href = sUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        MessageToast.show("Downloading " + fileName);
    }

    public onCloseAttachmentsDialog(): void {
        this.byId("attachmentsDialog").close();
    }
}