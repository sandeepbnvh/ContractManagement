namespace contractmanagement;

using { cuid } from '@sap/cds/common';

/**
 * Immutable audit record for every workflow status transition.
 */
entity StatusHistory : cuid {
    entityName : String(60)  @mandatory;
    entityId   : UUID        @mandatory;
    fromStatus : String(30);
    toStatus   : String(30)  @mandatory;
    changedBy  : String(100) @mandatory;
    changedAt  : Timestamp   @mandatory;
    reason     : String(500);
}

/**
 * Snapshot history created whenever a contract is amended.
 */
@assert.unique: { contractVersion: [ contractType, contractId, versionNumber ] }
entity ContractVersions : cuid {
    contractType   : String(20)  @mandatory; // 'CUSTOMER' | 'VENDOR'
    contractId     : UUID        @mandatory;
    versionNumber  : Integer     @mandatory;
    snapshotJson   : LargeString @mandatory;
    reason         : String(500);
    changedBy      : String(100) @mandatory;
    changedAt      : Timestamp   @mandatory;
}

/**
 * Tracks sent contract expiry reminders (60/30/7 days) so each is sent at most once.
 */
@assert.unique: { oncePerWindow: [ contractType, contractId, daysBefore ] }
entity ContractExpiryReminders : cuid {
    contractType : String(20)  @mandatory; // 'CUSTOMER' | 'VENDOR'
    contractId   : UUID        @mandatory;
    daysBefore   : Integer     @mandatory; // 60 | 30 | 7
    sentTo       : String(255) @mandatory;
    sentAt       : Timestamp   @mandatory;
}

/**
 * Shared auth rate-limit buckets across server restarts and horizontal instances.
 */
entity RateLimitBuckets {
    key id    : String(255);
    points    : Integer   @mandatory;
    expiresAt : Timestamp @mandatory;
}

/**
 * Distributed lock & execution log for scheduled maintenance jobs.
 */
entity ScheduledJobRuns {
    key jobName : String(100);
    lockedBy    : String(100);
    lockedAt    : Timestamp;
    status      : String(20);
    summaryJson : LargeString;
}
