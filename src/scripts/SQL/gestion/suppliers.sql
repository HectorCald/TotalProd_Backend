CREATE TABLE suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(20),
    calification NUMERIC DEFAULT 1,
    quantity_products NUMERIC
    description TEXT,
    branch_id UUID REFERENCES branches(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT suppliers_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches (id)
);
