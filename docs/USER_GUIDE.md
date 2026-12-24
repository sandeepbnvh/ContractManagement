# ContractIQ User Guide (Pilot Edition)

## 1. Administrator
- **First-time setup**: Bootstrap the first Admin using `scripts/create-admin.js` (no default password).
- **Inviting users**: Open a **Consultant** or **Business Partner** record → click **Invite to Log In**. The system generates a single-use link valid for 48 hours and emails it (or use **Copy Link**).
- **Managing users**: Open a **User** record to **Resend Invite**, **Revoke Invite**, or **Disable / Enable User**. Disabling a user revokes their active sessions immediately.
- **Projects**: Create projects (starts in `PLANNING`) → use **Start**, **Hold**, or **Complete** buttons to transition status.
- **Contracts**: Create Customer or Vendor contracts (Project is optional for master frame agreements) → use **Submit → Approve → Activate**. Once active, key financial fields are locked (use **Amend** or **Renew**). You can only delete empty `DRAFT` contracts without POs or invoices.
- **Purchase Orders**: Create POs under a contract (`DRAFT`) → **Approve** or **Close**. Allocations cannot exceed the contract limit.
- **Invoices & Payments**: Create Customer Invoices (works with or without a Project) → **Send Invoice** → **Record Payment** (supports partial & full payments) → or **Cancel Invoice** (releases linked timesheets). For Vendor Invoices: **Approve → Pay** (duplicate vendor invoice references are blocked).
- **Automation**: Contract expiry, 60/30/7-day expiry reminders, and overdue invoices run automatically once daily using `BUSINESS_TIMEZONE`.

## 2. Consultant
- **First login**: Click the invitation link from your email (`/#/set-password?token=...`), choose a strong password (10+ characters with uppercase, lowercase, digit, and special character), and sign in.
- **What you can access**: Your own profile (bank/contact details only), assigned projects, and your own timesheets. Contracts, invoices, and company totals are restricted.
- **Forgot password**: Click **Forgot password?** on the Sign In screen to receive a 1-hour single-use reset link.

## 3. Business Partner (Customer / Vendor)
- **First login**: Use the invitation link sent by the Administrator to set your password and sign in.
- **What you can access**: Your company's profile, your own contracts, purchase orders, and invoices. Other companies' records are strictly isolated and inaccessible.
- **Forgot password**: Click **Forgot password?** on the Sign In screen to receive a 1-hour reset link.
