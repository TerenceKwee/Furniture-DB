# Furniture inventory

This project uses a React frontend and an Express API to read and manage the
MySQL furniture inventory. The API joins `main` to `brand`, `category`,
`material`, `color`, and `sales`. The store and product IDs together identify
each inventory row.

## Database setup

1. In MySQL/MariaDB, create or select the database where you want to import the
   provided `aol_kelompok5.sql` dump. The dump creates its tables but does not
   create or select a database itself.
2. Import the dump into that database using phpMyAdmin or another MySQL tool.
3. Copy `.env.example` to `.env`. Set `DB_NAME` to the database you imported
   the dump into, and set `DB_USER` and `DB_PASSWORD` for your local MySQL
   account. A blank `DB_PASSWORD` is valid if that account has no password.
   Keep `.env` private; it is excluded from Git.

The example configuration uses database name `aoldb`, MySQL on
`127.0.0.1:3306`, and API port `5500`. The SQL dump's comment names its
original database `aol_kelompok5`; use that name for `DB_NAME` if you imported
the dump into a database with that name instead.

## Run locally

Install dependencies once:

```sh
npm install
```

In VS Code, open the project folder, open **Terminal > New Terminal**, and run
the following commands in two separate terminals.

Start the API and React development server in separate terminals:

```sh
npm start
```

```sh
npm run dev
```

Open `http://127.0.0.1:5173/`. The React dev server proxies `/api` requests to
the Express API at `http://localhost:5500`. If you change the API `PORT` in
`.env`, update the proxy target in `vite.config.js` to match, then restart both
servers.

## Inventory actions

- **Add furniture** creates a row in `main` and its matching row in `sales`
  in one transaction. Select brand, category, material, and color from values
  already present in the database.
- **Edit** updates brand, category, material, color, inventory, cost, price,
  and sales. The store/product key is fixed.
- **Delete** removes a row by its store/product key after confirmation. The
  database cascades the delete to its matching `sales` row.

The API endpoints are:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/furniture` | List inventory |
| `GET` | `/api/furniture/options` | Load dropdown values for the form |
| `POST` | `/api/furniture` | Add furniture |
| `PUT` | `/api/furniture/:departmentStoreId/:productId` | Update item details |
| `DELETE` | `/api/furniture/:departmentStoreId/:productId` | Delete an item |

Build the production frontend with `npm run build`.
