'use strict';

const cds = require('@sap/cds');
const cron = require('node-cron');
const { sendEmail } = require('./email-helper');
const { logError } = require('./logger');
const { isUniqueConstraintError } = require('../lib/errors');

const DAY_MS = 24 * 60 * 60 * 1000;

function getBusinessDate(timeZone = process.env.BUSINESS_TIMEZONE || 'UTC', now = new Date()) {
    const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    return fmt.format(now);
}

async function expireOverdueContractsJob({ timeZone, changedBy = 'system-scheduler', reasonPrefix = 'Auto-expired' } = {}) {
    const tz = timeZone || process.env.BUSINESS_TIMEZONE || 'UTC';
    const today = getBusinessDate(tz);
    const { CustomerContracts, VendorContracts, StatusHistory } = cds.entities('contractmanagement');
    let expiredCount = 0;

    for (const [entityName, entity] of [
        ['CustomerContracts', CustomerContracts],
        ['VendorContracts', VendorContracts]
    ]) {
        if (!entity) continue;
        const rows = await SELECT.from(entity)
            .columns('ID')
            .where({ status_code: 'ACTIVE', endDate: { '<': today } });
        for (const r of rows) {
            const changed = await UPDATE(entity)
                .set({ status_code: 'EXPIRED' })
                .where({ ID: r.ID, status_code: 'ACTIVE' });
            if (changed) {
                expiredCount++;
                if (StatusHistory) {
                    await INSERT.into(StatusHistory).entries({
                        ID: cds.utils.uuid(),
                        entityName,
                        entityId: r.ID,
                        fromStatus: 'ACTIVE',
                        toStatus: 'EXPIRED',
                        changedBy,
                        changedAt: new Date().toISOString(),
                        reason: `${reasonPrefix} (${tz}: ${today})`
                    });
                }
            }
        }
    }
    return { expiredCount, date: today, timeZone: tz };
}

async function markOverdueInvoicesJob({ timeZone, changedBy = 'system-scheduler', reasonPrefix = 'Auto-marked overdue' } = {}) {
    const tz = timeZone || process.env.BUSINESS_TIMEZONE || 'UTC';
    const today = getBusinessDate(tz);
    const { CustomerInvoices, StatusHistory } = cds.entities('contractmanagement');
    let overdueCount = 0;

    if (CustomerInvoices) {
        const overdue = await SELECT.from(CustomerInvoices)
            .columns('ID', 'status_code')
            .where({
                status_code: { in: ['SENT', 'PARTIALLY_PAID'] },
                dueDate: { '<': today }
            });
        for (const inv of overdue) {
            const changed = await UPDATE(CustomerInvoices)
                .set({ status_code: 'OVERDUE' })
                .where({ ID: inv.ID, status_code: inv.status_code });
            if (changed) {
                overdueCount++;
                if (StatusHistory) {
                    await INSERT.into(StatusHistory).entries({
                        ID: cds.utils.uuid(),
                        entityName: 'CustomerInvoices',
                        entityId: inv.ID,
                        fromStatus: inv.status_code,
                        toStatus: 'OVERDUE',
                        changedBy,
                        changedAt: new Date().toISOString(),
                        reason: `${reasonPrefix} (${tz}: ${today})`
                    });
                }
            }
        }
    }
    return { overdueCount, date: today, timeZone: tz };
}

async function sendExpiryRemindersJob({ timeZone, emailSender = sendEmail } = {}) {
    const tz = timeZone || process.env.BUSINESS_TIMEZONE || 'UTC';
    const today = getBusinessDate(tz);
    const todayMs = new Date(`${today}T00:00:00Z`).getTime();
    const {
        CustomerContracts,
        VendorContracts,
        ContractExpiryReminders,
        BusinessPartners,
        Users
    } = cds.entities('contractmanagement');
    let sentCount = 0;
    let reminderFailures = 0;

    if (!ContractExpiryReminders) return { sentCount, reminderFailures, date: today, timeZone: tz };

    const admins = Users
        ? await SELECT.from(Users).columns('email').where({ userType_code: 'ADMIN', isDisabled: { '!=': true } })
        : [];
    const adminEmails = [...new Set(admins.map(a => a.email).filter(Boolean))];
    const thresholds = [7, 30, 60];

    for (const [contractType, entity, bpField] of [
        ['CUSTOMER', CustomerContracts, 'customer_ID'],
        ['VENDOR', VendorContracts, 'vendor_ID']
    ]) {
        if (!entity) continue;
        const active = await SELECT.from(entity).where({ status_code: 'ACTIVE' });
        for (const c of active) {
            if (!c.endDate) continue;
            const daysLeft = Math.ceil((new Date(`${c.endDate}T00:00:00Z`).getTime() - todayMs) / DAY_MS);
            if (daysLeft < 0) continue;

            const matchedWindow = thresholds.find(w => daysLeft <= w);
            if (!matchedWindow) continue;

            const already = await SELECT.one.from(ContractExpiryReminders).columns('ID').where({
                contractType, contractId: c.ID, daysBefore: matchedWindow
            });
            if (already) continue;

            const bp = (c[bpField] && BusinessPartners)
                ? await SELECT.one.from(BusinessPartners).columns('email').where({ ID: c[bpField] })
                : null;
            const recipients = [...new Set([
                ...(bp && bp.email ? [bp.email] : []),
                ...adminEmails
            ])];
            if (recipients.length === 0) recipients.push('admin@localhost');

            const delivered = [];
            for (const recipient of recipients) {
                try {
                    await emailSender({
                        to: recipient,
                        subject: `Contract ${c.contractNumber} expires in ${daysLeft} days`,
                        template: 'contract-expiry-reminder',
                        text: `Reminder: ${contractType} contract ${c.contractNumber} expires on ${c.endDate} (${daysLeft} days remaining).`
                    });
                    delivered.push(recipient);
                } catch (mailErr) {
                    reminderFailures++;
                    logError('daily-jobs.reminder-email', mailErr, { contractType, contractId: c.ID, daysBefore: matchedWindow, recipient });
                }
            }
            if (delivered.length === 0) continue;
            const sentTo = delivered.join(', ');

            try {
                await INSERT.into(ContractExpiryReminders).entries({
                    ID: cds.utils.uuid(),
                    contractType,
                    contractId: c.ID,
                    daysBefore: matchedWindow,
                    sentTo,
                    sentAt: new Date().toISOString()
                });
                sentCount++;
            } catch (dbErr) {
                if (!isUniqueConstraintError(dbErr)) throw dbErr;
            }
        }
    }

    return { sentCount, reminderFailures, date: today, timeZone: tz };
}

/**
 * Runs daily maintenance safely & idempotently across multiple instances:
 *  1. Auto-expires ACTIVE contracts whose endDate < today (in business time zone)
 *  2. Marks SENT / PARTIALLY_PAID customer invoices OVERDUE when dueDate < today
 *  3. Sends 60/30/7-day contract expiry reminders — marking sent ONLY AFTER email succeeds
 */
async function runDailyMaintenance({ timeZone, emailSender = sendEmail } = {}) {
    const exp = await expireOverdueContractsJob({ timeZone });
    const inv = await markOverdueInvoicesJob({ timeZone });
    const rem = await sendExpiryRemindersJob({ timeZone, emailSender });

    return {
        date: exp.date,
        timeZone: exp.timeZone,
        expiredCount: exp.expiredCount,
        overdueCount: inv.overdueCount,
        sentReminders: rem.sentCount,
        reminderFailures: rem.reminderFailures
    };
}

function startDailyScheduler() {
    if (
        process.env.DISABLE_SCHEDULER === 'true' ||
        process.env.NODE_ENV === 'test' ||
        process.execArgv.includes('--test')
    ) {
        return null;
    }
    const timezone = process.env.BUSINESS_TIMEZONE || 'UTC';
    const cronExpr = process.env.DAILY_JOB_CRON || '5 0 * * *';
    return cron.schedule(
        cronExpr,
        () => {
            runDailyMaintenance().catch((err) => logError('daily-jobs.scheduler', err));
        },
        { timezone }
    );
}

module.exports = {
    getBusinessDate,
    expireOverdueContractsJob,
    markOverdueInvoicesJob,
    sendExpiryRemindersJob,
    runDailyMaintenance,
    startDailyScheduler
};
