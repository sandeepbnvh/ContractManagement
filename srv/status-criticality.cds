using { contractmanagement as db } from '../db/schema';

// Virtual criticality codes computed in srv/handlers/status-criticality-handler.js
// 3 = Positive (green + icon), 2 = Critical (amber + icon), 1 = Negative (red + icon), 0 = Neutral
extend entity db.BusinessPartners  with { virtual statusCriticality : Integer; };
extend entity db.Consultants       with { virtual statusCriticality : Integer; };
extend entity db.Projects          with { virtual statusCriticality : Integer; };
extend entity db.CustomerContracts with { virtual statusCriticality : Integer; };
extend entity db.VendorContracts   with { virtual statusCriticality : Integer; };
extend entity db.CustomerPOs       with { virtual statusCriticality : Integer; };
extend entity db.VendorPOs         with { virtual statusCriticality : Integer; };
extend entity db.TimesheetHeaders  with { virtual statusCriticality : Integer; };
extend entity db.Timesheets        with { virtual statusCriticality : Integer; };
extend entity db.CustomerInvoices  with { virtual statusCriticality : Integer; };
extend entity db.VendorInvoices    with { virtual statusCriticality : Integer; };
