-- Migration 006: Localized tables & views for ContractingService.BillingModels (PostgreSQL)

CREATE TABLE IF NOT EXISTS contractmanagement_billingmodels_texts (
    locale VARCHAR(14) NOT NULL,
    name VARCHAR(255),
    descr VARCHAR(1000),
    code VARCHAR(20) NOT NULL,
    PRIMARY KEY (locale, code)
);

CREATE OR REPLACE VIEW contractmanagement_billingmodels_v AS
SELECT name, descr, code FROM contractmanagement_billingmodels;

CREATE OR REPLACE VIEW contractingservice_billingmodels AS
SELECT
    billingmodels_0.name,
    billingmodels_0.descr,
    billingmodels_0.code
FROM contractmanagement_billingmodels AS billingmodels_0;

CREATE OR REPLACE VIEW contractingservice_billingmodels_texts AS
SELECT
    texts_0.locale,
    texts_0.name,
    texts_0.descr,
    texts_0.code
FROM contractmanagement_billingmodels_texts AS texts_0;

CREATE OR REPLACE VIEW localized_contractmanagement_billingmodels AS
SELECT
    coalesce(localized_1.name, l_0.name) AS name,
    coalesce(localized_1.descr, l_0.descr) AS descr,
    l_0.code
FROM contractmanagement_billingmodels AS l_0
LEFT JOIN contractmanagement_billingmodels_texts AS localized_1
    ON localized_1.code = l_0.code AND localized_1.locale = current_setting('cap.locale', true);

CREATE OR REPLACE VIEW localized_contractingservice_billingmodels AS
SELECT
    billingmodels_0.name,
    billingmodels_0.descr,
    billingmodels_0.code
FROM localized_contractmanagement_billingmodels AS billingmodels_0;
