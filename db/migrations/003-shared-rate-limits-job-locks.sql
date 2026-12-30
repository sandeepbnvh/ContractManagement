-- Migration 003: Shared rate-limit buckets and scheduled job locks (PostgreSQL / SQLite)
CREATE TABLE IF NOT EXISTS contractmanagement_ratelimitbuckets (
    id VARCHAR(255) PRIMARY KEY,
    points INTEGER NOT NULL,
    expiresat TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS contractmanagement_scheduledjobruns (
    jobname VARCHAR(100) PRIMARY KEY,
    lockedby VARCHAR(100),
    lockedat TIMESTAMP,
    status VARCHAR(20),
    summaryjson TEXT
);
