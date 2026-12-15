require('dotenv').config();

const express = require('express');
const mysql = require('mysql2/promise');
const path = require('node:path');

const app = express();
const port = Number(process.env.PORT || 5500);

const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'aoldb',
    waitForConnections: true,
    connectionLimit: 10,
    decimalNumbers: true
});

const furnitureKeyFields = [
    ['departmentStoreId', /^D\d{3}$/, 'Department store ID must use the format D001.'],
    ['productId', /^P\d{3}$/, 'Product ID must use the format P001.']
];

const furnitureDetailIdFields = [
    ['brandId', /^BR\d{3}$/, 'Choose a valid brand.'],
    ['categoryId', /^CA\d{3}$/, 'Choose a valid category.'],
    ['materialId', /^M\d{3}$/, 'Choose a valid material.'],
    ['colorId', /^CL\d{3}$/, 'Choose a valid color.']
];

app.use(express.json({ limit: '10kb' }));

app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({ status: 'connected', database: process.env.DB_NAME || 'aoldb' });
    } catch (error) {
        console.error('Unable to connect to MySQL:', error);
        res.status(503).json({ status: 'disconnected', database: process.env.DB_NAME || 'aoldb' });
    }
});

function validateFurnitureDetails(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return 'Furniture data must be a JSON object.';
    }

    for (const [field, pattern, message] of furnitureDetailIdFields) {
        if (typeof body[field] !== 'string' || !pattern.test(body[field].trim())) {
            return message;
        }
    }

    if (!Number.isInteger(body.inventory) || body.inventory < 0 || body.inventory > 2147483647) {
        return 'Inventory must be a non-negative whole number.';
    }
    if (!Number.isInteger(body.sales) || body.sales < 0 || body.sales > 2147483647) {
        return 'Sales must be a non-negative whole number.';
    }

    for (const field of ['cost', 'price']) {
        const value = body[field];
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 99999999.99) {
            return `${field} must be a non-negative amount with at most two decimal places.`;
        }
        if (Math.abs(value * 100 - Math.round(value * 100)) >= 1e-8) {
            return `${field} must be a non-negative amount with at most two decimal places.`;
        }
    }

    return null;
}

app.get('/api/furniture', async (req, res) => {
    try {
        const [rows] = await pool.execute(`
            SELECT
                inventory.DepartmentStoreID AS departmentStoreId,
                inventory.ProductID AS productId,
                inventory.BrandID AS brandId,
                inventory.CategoryID AS categoryId,
                inventory.MaterialID AS materialId,
                inventory.ColorID AS colorId,
                brand.BrandName AS brand,
                category.CategoryName AS category,
                material.MaterialName AS material,
                color.ColorName AS color,
                inventory.Inventory AS inventory,
                inventory.Cost AS cost,
                inventory.Price AS price,
                sales.Sales AS sales
            FROM \`main\` AS inventory
            INNER JOIN brand ON brand.BrandID = inventory.BrandID
            INNER JOIN category ON category.CategoryID = inventory.CategoryID
            INNER JOIN material ON material.MaterialID = inventory.MaterialID
            INNER JOIN color ON color.ColorID = inventory.ColorID
            LEFT JOIN sales
                ON sales.DepartmentStoreID = inventory.DepartmentStoreID
                AND sales.ProductID = inventory.ProductID
            ORDER BY inventory.DepartmentStoreID, inventory.ProductID
        `);

        res.json(rows);
    } catch (error) {
        console.error('Unable to load furniture inventory:', error);
        res.status(500).json({ error: 'Unable to load furniture inventory from MySQL.' });
    }
});

app.get('/api/furniture/options', async (req, res) => {
    try {
        const [brands, categories, materials, colors] = await Promise.all([
            pool.query('SELECT BrandID AS id, BrandName AS name FROM brand ORDER BY BrandID'),
            pool.query('SELECT CategoryID AS id, CategoryName AS name FROM category ORDER BY CategoryID'),
            pool.query('SELECT MaterialID AS id, MaterialName AS name FROM material ORDER BY MaterialID'),
            pool.query('SELECT ColorID AS id, ColorName AS name FROM color ORDER BY ColorID')
        ]);

        res.json({
            brands: brands[0],
            categories: categories[0],
            materials: materials[0],
            colors: colors[0]
        });
    } catch (error) {
        console.error('Unable to load furniture form options:', error);
        res.status(500).json({ error: 'Unable to load furniture form options from MySQL.' });
    }
});

app.post('/api/furniture', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ error: 'Furniture data must be a JSON object.' });
    }

    for (const [field, pattern, message] of furnitureKeyFields) {
        if (typeof body[field] !== 'string' || !pattern.test(body[field].trim())) {
            return res.status(400).json({ error: message });
        }
    }

    const validationError = validateFurnitureDetails(body);
    if (validationError) {
        return res.status(400).json({ error: validationError });
    }

    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        await connection.execute(
            `INSERT INTO \`main\`
                (DepartmentStoreID, ProductID, BrandID, CategoryID, MaterialID, ColorID, Inventory, Cost, Price)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                body.departmentStoreId.trim(),
                body.productId.trim(),
                body.brandId.trim(),
                body.categoryId.trim(),
                body.materialId.trim(),
                body.colorId.trim(),
                body.inventory,
                body.cost,
                body.price
            ]
        );
        await connection.execute(
            `INSERT INTO sales (DepartmentStoreID, ProductID, Sales)
             VALUES (?, ?, ?)`,
            [body.departmentStoreId.trim(), body.productId.trim(), body.sales]
        );
        await connection.commit();

        res.status(201).json({ message: 'Furniture added.' });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back furniture insert:', rollbackError);
            }
        }

        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'That store and product ID combination already exists.' });
        }
        if (error.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ error: 'Choose existing brand, category, material, and color values.' });
        }

        console.error('Unable to add furniture:', error);
        res.status(500).json({ error: 'Unable to add furniture to MySQL.' });
    } finally {
        if (connection) connection.release();
    }
});

app.post('/api/furniture/import', async (req, res) => {
    if (!req.body || !Array.isArray(req.body.records) || req.body.records.length === 0) {
        return res.status(400).json({ error: 'Select at least one furniture record to import.' });
    }

    let connection;
    let imported = 0;
    let skipped = 0;

    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();

        for (const body of req.body.records) {
            if (!body || typeof body !== 'object') {
                await connection.rollback();
                return res.status(400).json({ error: 'A CSV record is invalid.' });
            }

            for (const [field, pattern, message] of furnitureKeyFields) {
                if (typeof body[field] !== 'string' || !pattern.test(body[field].trim())) {
                    await connection.rollback();
                    return res.status(400).json({ error: message });
                }
            }

            const validationError = validateFurnitureDetails(body);
            if (validationError) {
                await connection.rollback();
                return res.status(400).json({ error: validationError });
            }

            const [existingRows] = await connection.execute(
                'SELECT 1 FROM `main` WHERE DepartmentStoreID = ? AND ProductID = ?',
                [body.departmentStoreId.trim(), body.productId.trim()]
            );
            if (existingRows.length > 0) {
                skipped += 1;
                continue;
            }

            await connection.execute(
                `INSERT INTO \`main\`
                    (DepartmentStoreID, ProductID, BrandID, CategoryID, MaterialID, ColorID, Inventory, Cost, Price)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    body.departmentStoreId.trim(),
                    body.productId.trim(),
                    body.brandId.trim(),
                    body.categoryId.trim(),
                    body.materialId.trim(),
                    body.colorId.trim(),
                    body.inventory,
                    body.cost,
                    body.price
                ]
            );
            await connection.execute(
                `INSERT INTO sales (DepartmentStoreID, ProductID, Sales)
                 VALUES (?, ?, ?)`,
                [body.departmentStoreId.trim(), body.productId.trim(), body.sales]
            );
            imported += 1;
        }

        await connection.commit();
        const message = skipped > 0
            ? `Imported ${imported} records. Skipped ${skipped} duplicate records.`
            : `Imported ${imported} furniture records.`;
        res.status(201).json({ message, imported, skipped });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back furniture import:', rollbackError);
            }
        }
        if (error.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ error: 'A CSV record contains an invalid brand, category, material, or color.' });
        }
        console.error('Unable to import furniture records:', error);
        res.status(500).json({ error: 'Unable to import furniture records into MySQL.' });
    } finally {
        if (connection) connection.release();
    }
});

app.put('/api/furniture/:departmentStoreId/:productId', async (req, res) => {
    const { departmentStoreId, productId } = req.params;
    for (const [field, pattern, message] of furnitureKeyFields) {
        const value = field === 'departmentStoreId' ? departmentStoreId : productId;
        if (!pattern.test(value)) {
            return res.status(400).json({ error: message });
        }
    }

    const validationError = validateFurnitureDetails(req.body);
    if (validationError) {
        return res.status(400).json({ error: validationError });
    }

    const body = req.body;
    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();

        const [existingRows] = await connection.execute(
            'SELECT 1 FROM `main` WHERE DepartmentStoreID = ? AND ProductID = ? FOR UPDATE',
            [departmentStoreId, productId]
        );
        if (existingRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: 'Furniture record not found.' });
        }

        await connection.execute(
            `UPDATE \`main\`
             SET BrandID = ?, CategoryID = ?, MaterialID = ?, ColorID = ?,
                 Inventory = ?, Cost = ?, Price = ?
             WHERE DepartmentStoreID = ? AND ProductID = ?`,
            [
                body.brandId.trim(),
                body.categoryId.trim(),
                body.materialId.trim(),
                body.colorId.trim(),
                body.inventory,
                body.cost,
                body.price,
                departmentStoreId,
                productId
            ]
        );
        await connection.execute(
            `INSERT INTO sales (DepartmentStoreID, ProductID, Sales)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE Sales = ?`,
            [departmentStoreId, productId, body.sales, body.sales]
        );
        await connection.commit();

        res.json({ message: 'Furniture updated.' });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back furniture update:', rollbackError);
            }
        }

        if (error.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ error: 'Choose existing brand, category, material, and color values.' });
        }

        console.error('Unable to update furniture:', error);
        res.status(500).json({ error: 'Unable to update furniture in MySQL.' });
    } finally {
        if (connection) connection.release();
    }
});

app.delete('/api/furniture/:departmentStoreId/:productId', async (req, res) => {
    const { departmentStoreId, productId } = req.params;
    if (!/^D\d{3}$/.test(departmentStoreId) || !/^P\d{3}$/.test(productId)) {
        return res.status(400).json({ error: 'Store and product IDs have an invalid format.' });
    }

    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();

        const [result] = await connection.execute(
            'DELETE FROM `main` WHERE DepartmentStoreID = ? AND ProductID = ?',
            [departmentStoreId, productId]
        );

        if (result.affectedRows === 0) {
            await connection.rollback();
            return res.status(404).json({ error: 'Furniture record not found.' });
        }

        await connection.execute(
            'DELETE FROM sales WHERE DepartmentStoreID = ? AND ProductID = ?',
            [departmentStoreId, productId]
        );
        await connection.commit();

        res.status(204).end();
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Unable to roll back furniture delete:', rollbackError);
            }
        }
        console.error('Unable to delete furniture:', error);
        res.status(500).json({ error: 'Unable to delete furniture from MySQL.' });
    } finally {
        if (connection) connection.release();
    }
});

const distPath = path.join(__dirname, 'dist');
app.use(express.static(distPath));

app.listen(port, () => {
    console.log(`Furniture API listening on http://127.0.0.1:${port}`);
});
