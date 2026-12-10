CREATE TABLE customers (
    customer_id BIGINT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150),
    credit_limit NUMERIC(12,2) NOT NULL
);

CREATE TABLE invoices (
    invoice_id BIGINT PRIMARY KEY,
    customer_id BIGINT NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    status VARCHAR(20) NOT NULL,
    due_date DATE,
    FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
);
