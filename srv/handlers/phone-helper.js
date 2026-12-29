'use strict';

const { parsePhoneNumberFromString } = require('libphonenumber-js');

const DIAL_CODE_RE = /^\+[1-9][0-9]{0,4}$/;

/**
 * Validates and normalizes `phoneCountryCode` and `phone` on CREATE / UPDATE / PATCH.
 * Uses `libphonenumber-js` (`isPossible()`) so valid international numbers and
 * fictional test numbers (e.g. +1-555-0199) pass while malformed numbers fail.
 */
function validateAndNormalizePhone(req) {
    const d = req.data;
    if (!d) return;

    if (d.phoneCountryCode !== undefined && d.phoneCountryCode !== null) {
        const cc = String(d.phoneCountryCode).trim();
        if (cc !== '') {
            if (!DIAL_CODE_RE.test(cc)) {
                return req.error(400, `Invalid phone country code '${d.phoneCountryCode}'. Expected format like +91 or +1.`);
            }
            d.phoneCountryCode = cc;
        } else {
            d.phoneCountryCode = null;
        }
    } else if (req.event === 'CREATE' && d.phone) {
        const raw = String(d.phone).trim();
        if (raw.startsWith('+')) {
            const parsed = parsePhoneNumberFromString(raw);
            if (parsed && parsed.countryCallingCode) {
                d.phoneCountryCode = `+${parsed.countryCallingCode}`;
            }
        }
        if (!d.phoneCountryCode) {
            d.phoneCountryCode = '+91';
        }
    }

    if (d.phone !== undefined && d.phone !== null && String(d.phone).trim() !== '') {
        const rawPhone = String(d.phone).trim();
        const cc = d.phoneCountryCode || '+91';
        const candidate = rawPhone.startsWith('+') ? rawPhone : `${cc} ${rawPhone}`;
        const parsed = parsePhoneNumberFromString(candidate);
        if (!parsed || !parsed.isPossible()) {
            return req.error(400, `Invalid phone number '${rawPhone}' for country code '${cc}'.`);
        }
        d.phone = rawPhone;
    }
}

module.exports = { validateAndNormalizePhone, DIAL_CODE_RE };
