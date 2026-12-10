package com.acme.billing;

import java.sql.Connection;
import java.util.List;

public class InvoiceService {

    // BR: An invoice cannot exceed the customer's credit limit
    // BR: Invoices unpaid 30 days after due date incur a 2% late fee
    public void createInvoice(Connection c, long customerId, double amount) {
        String limit = "SELECT credit_limit FROM customers WHERE customer_id = ?";
        String ins = "INSERT INTO invoices (customer_id, amount, status) VALUES (?, ?, 'OPEN')";
    }

    public void applyLateFees(Connection c) {
        String sql = "UPDATE invoices SET amount = amount * 1.02 WHERE status = 'OPEN' AND due_date < CURRENT_DATE - 30";
    }

    public List<String> listOverdue(Connection c) {
        String sql = "SELECT i.invoice_id FROM invoices i JOIN customers cu ON cu.customer_id = i.customer_id";
        return null;
    }
}
