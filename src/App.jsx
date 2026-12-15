import React, { useEffect, useMemo, useRef, useState } from 'react';

const ROWS_PER_PAGE = 8;

function parseCsv(text) {
    const rows = [];
    let row = [];
    let value = '';
    let quoted = false;

    for (let index = 0; index < text.length; index += 1) {
        const character = text[index];
        if (character === '"') {
            if (quoted && text[index + 1] === '"') {
                value += '"';
                index += 1;
            } else {
                quoted = !quoted;
            }
        } else if (character === ',' && !quoted) {
            row.push(value.trim());
            value = '';
        } else if ((character === '\n' || character === '\r') && !quoted) {
            if (character === '\r' && text[index + 1] === '\n') index += 1;
            row.push(value.trim());
            if (row.some((cell) => cell !== '')) rows.push(row);
            row = [];
            value = '';
        } else {
            value += character;
        }
    }

    row.push(value.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
    return rows;
}

function normalizeHeader(header) {
    return header
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

function formatNumber(value, decimals = 0) {
    if (value === null || value === undefined) return '—';

    return new Intl.NumberFormat(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    }).format(Number(value));
}

export default function App() {
    const [furniture, setFurniture] = useState([]);
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [reloadKey, setReloadKey] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [formMode, setFormMode] = useState(null);
    const [editingItem, setEditingItem] = useState(null);
    const [formOptions, setFormOptions] = useState(null);
    const [optionsLoading, setOptionsLoading] = useState(false);
    const [optionsError, setOptionsError] = useState('');
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState('');
    const [deletingKey, setDeletingKey] = useState('');
    const [actionError, setActionError] = useState('');
    const [notice, setNotice] = useState('');
    const [editingKey, setEditingKey] = useState('');
    const [editDraft, setEditDraft] = useState(null);
    const [editSaving, setEditSaving] = useState(false);
    const [backendStatus, setBackendStatus] = useState('checking');
    const [activeView, setActiveView] = useState('inventory');
    const [activityFilter, setActivityFilter] = useState('all');
    const [activityHistory, setActivityHistory] = useState(() => {
        try {
            const saved = localStorage.getItem('furnitureActivityHistory');
            return saved ? JSON.parse(saved) : [];
        } catch {
            return [];
        }
    });
    const importInputRef = useRef(null);
    const [importModalOpen, setImportModalOpen] = useState(false);
    const [importFileName, setImportFileName] = useState('');
    const [importPreview, setImportPreview] = useState([]);
    const [importError, setImportError] = useState('');
    const [importing, setImporting] = useState(false);

    function recordHistory(action, item) {
        const entry = {
            id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            action,
            item: item?.departmentStoreId && item?.productId
                ? `${item.departmentStoreId} / ${item.productId}`
                : 'Furniture record',
            details: item?.brand ? `${item.brand} · ${item.category || ''}`.trim() : '',
            timestamp: new Date().toISOString()
        };

        setActivityHistory((current) => {
            const next = [entry, ...current].slice(0, 200);
            localStorage.setItem('furnitureActivityHistory', JSON.stringify(next));
            return next;
        });
    }

    useEffect(() => {
        const controller = new AbortController();

        async function loadFurniture() {
            setLoading(true);
            setError('');

            try {
                const response = await fetch('/api/furniture', {
                    signal: controller.signal
                });
                const result = await response.json();

                if (!response.ok) {
                    throw new Error(result.error || 'Unable to load furniture inventory.');
                }
                if (!Array.isArray(result)) {
                    throw new Error('The inventory API returned an unexpected response.');
                }

                setFurniture(result);
            } catch (loadError) {
                if (loadError.name !== 'AbortError') {
                    setError(loadError.message || 'Unable to load furniture inventory.');
                }
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }

        loadFurniture();
        return () => controller.abort();
    }, [reloadKey]);

    const filteredFurniture = useMemo(() => {
        const query = search.trim().toLowerCase();
        if (!query) return furniture;

        return furniture.filter((item) =>
            Object.values(item).some((value) =>
                String(value ?? '').toLowerCase().includes(query)
            )
        );
    }, [furniture, search]);

    const totalPages = Math.max(1, Math.ceil(filteredFurniture.length / ROWS_PER_PAGE));
    const visiblePageNumbers = useMemo(() => {
        const start = Math.max(1, Math.min(page - 2, totalPages - 4));
        const end = Math.min(totalPages, start + 4);
        return Array.from({ length: end - start + 1 }, (_, index) => start + index);
    }, [page, totalPages]);
    const visibleFurniture = filteredFurniture.slice(
        (page - 1) * ROWS_PER_PAGE,
        page * ROWS_PER_PAGE
    );

    useEffect(() => {
        if (page > totalPages) setPage(totalPages);
    }, [page, totalPages]);

    useEffect(() => {
        if (!notice) return undefined;

        const timeout = window.setTimeout(() => setNotice(''), 4000);
        return () => window.clearTimeout(timeout);
    }, [notice]);

    useEffect(() => {
        let active = true;

        async function checkBackend() {
            try {
                const response = await fetch('/api/health');
                if (!response.ok) throw new Error('Backend unavailable');
                const result = await response.json();
                if (active) setBackendStatus(result.status === 'connected' ? 'connected' : 'disconnected');
            } catch {
                if (active) setBackendStatus('disconnected');
            }
        }

        checkBackend();
        const interval = window.setInterval(checkBackend, 15000);
        return () => {
            active = false;
            window.clearInterval(interval);
        };
    }, []);

    function updateSearch(event) {
        setSearch(event.target.value);
        setPage(1);
    }

    function openImportPicker() {
        setImportError('');
        setImportFileName('');
        setImportPreview([]);
        importInputRef.current?.click();
    }

    async function handleImportFile(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        if (!file.name.toLowerCase().endsWith('.csv')) {
            setImportError('Please select a CSV (.csv) file.');
            setImportModalOpen(true);
            return;
        }

        try {
            const text = await file.text();
            const rows = parseCsv(text);
            if (rows.length < 2) throw new Error('The CSV file does not contain any data rows.');

            const headers = rows[0].map(normalizeHeader);
            const headerIndex = (names) => headers.findIndex((header) => names.includes(header));
            const indexes = {
                departmentStoreId: headerIndex(['departmentstoreid', 'storeid', 'departmentstore', 'store']),
                productId: headerIndex(['productid', 'product']),
                brandId: headerIndex(['brandid', 'brand']),
                categoryId: headerIndex(['categoryid', 'category']),
                materialId: headerIndex(['materialid', 'material']),
                colorId: headerIndex(['colorid', 'color']),
                inventory: headerIndex(['inventory', 'stock']),
                cost: headerIndex(['cost']),
                price: headerIndex(['price']),
                sales: headerIndex(['sales'])
            };

            if (Object.values(indexes).some((index) => index < 0)) {
                throw new Error(
                    'Required columns: DepartmentStoreID, ProductID, Brand, Category, Material, Color, Inventory, Cost, Price, Sales.'
                );
            }

            const options = formOptions || await (async () => {
                const response = await fetch('/api/furniture/options');
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || 'Unable to load furniture options.');
                setFormOptions(result);
                return result;
            })();

            const resolveOption = (optionsList, value) => {
                const normalizedValue = String(value).trim();
                return optionsList.find((option) =>
                    option.id.toLowerCase() === normalizedValue.toLowerCase()
                    || option.name.toLowerCase() === normalizedValue.toLowerCase()
                )?.id;
            };

            const preview = rows.slice(1).map((cells) => {
                const value = (field) => cells[indexes[field]]?.trim() || '';
                return {
                    departmentStoreId: value('departmentStoreId').toUpperCase(),
                    productId: value('productId').toUpperCase(),
                    brandId: resolveOption(options.brands, value('brandId')) || '',
                    categoryId: resolveOption(options.categories, value('categoryId')) || '',
                    materialId: resolveOption(options.materials, value('materialId')) || '',
                    colorId: resolveOption(options.colors, value('colorId')) || '',
                    inventory: Number(value('inventory')),
                    cost: Number(value('cost')),
                    price: Number(value('price')),
                    sales: Number(value('sales')),
                    brand: value('brandId'),
                    category: value('categoryId'),
                    material: value('materialId'),
                    color: value('colorId')
                };
            }).filter((row) => row.departmentStoreId || row.productId);

            if (preview.length === 0) throw new Error('The CSV file does not contain any usable records.');
            setImportFileName(file.name);
            setImportPreview(preview);
            setImportModalOpen(true);
        } catch (importCatchError) {
            setImportFileName(file.name);
            setImportPreview([]);
            setImportError(importCatchError.message || 'Unable to read the CSV file.');
            setImportModalOpen(true);
        }
    }

    async function submitImport() {
        setImporting(true);
        setImportError('');

        try {
            const response = await fetch('/api/furniture/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    records: importPreview.map(({ brand, category, material, color, ...record }) => record)
                })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Unable to import furniture records.');

            setImportModalOpen(false);
            setImportFileName('');
            setImportPreview([]);
            setNotice(result.message || `${importPreview.length} furniture records imported.`);
            recordHistory('add', {
                departmentStoreId: 'CSV',
                productId: `${result.imported || importPreview.length} records`
            });
            setReloadKey((key) => key + 1);
        } catch (importCatchError) {
            setImportError(importCatchError.message || 'Unable to import furniture records.');
        } finally {
            setImporting(false);
        }
    }

    async function openForm(mode, item = null) {
        setFormMode(mode);
        setEditingItem(item);
        setFormOptions(null);
        setOptionsError('');
        setFormError('');
        setOptionsLoading(true);

        try {
            const response = await fetch('/api/furniture/options');
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.error || 'Unable to load furniture form options.');
            }
            if (!['brands', 'categories', 'materials', 'colors'].every((key) => Array.isArray(result[key]))) {
                throw new Error('The furniture options API returned an unexpected response.');
            }
            setFormOptions(result);
        } catch (loadError) {
            setOptionsError(loadError.message || 'Unable to load furniture form options.');
        } finally {
            setOptionsLoading(false);
        }
    }

    function openAddForm() {
        openForm('add');
    }

    async function openEditForm(item) {
        setEditingKey(`${item.departmentStoreId}-${item.productId}`);
        setEditDraft({
            brandId: item.brandId,
            categoryId: item.categoryId,
            materialId: item.materialId,
            colorId: item.colorId,
            inventory: item.inventory,
            cost: item.cost,
            price: item.price,
            sales: item.sales
        });
        setActionError('');

        if (!formOptions) {
            try {
                const response = await fetch('/api/furniture/options');
                const result = await response.json();
                if (!response.ok) {
                    throw new Error(result.error || 'Unable to load furniture form options.');
                }
                setFormOptions(result);
            } catch (loadError) {
                setActionError(loadError.message || 'Unable to load furniture form options.');
            }
        }
    }

    function cancelInlineEdit() {
        setEditingKey('');
        setEditDraft(null);
        setEditSaving(false);
    }

    async function saveInlineEdit(item) {
        if (!editDraft) return;

        setEditSaving(true);
        setActionError('');

        try {
            const response = await fetch(
                `/api/furniture/${encodeURIComponent(item.departmentStoreId)}/${encodeURIComponent(item.productId)}`,
                {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ...editDraft,
                        inventory: Number(editDraft.inventory),
                        cost: Number(editDraft.cost),
                        price: Number(editDraft.price),
                        sales: Number(editDraft.sales)
                    })
                }
            );
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.error || 'Unable to update furniture.');
            }

            cancelInlineEdit();
            setNotice('Changes saved.');
            recordHistory('update', item);
            setReloadKey((key) => key + 1);
        } catch (saveError) {
            setActionError(saveError.message || 'Unable to update furniture.');
        } finally {
            setEditSaving(false);
        }
    }

    async function handleFormSubmit(event) {
        event.preventDefault();
        setSaving(true);
        setFormError('');

        const fields = new FormData(event.currentTarget);
        const payload = {
            brandId: fields.get('brandId'),
            categoryId: fields.get('categoryId'),
            materialId: fields.get('materialId'),
            colorId: fields.get('colorId'),
            inventory: Number(fields.get('inventory')),
            cost: Number(fields.get('cost')),
            price: Number(fields.get('price')),
            sales: Number(fields.get('sales'))
        };
        if (!editingItem) {
            payload.departmentStoreId = fields.get('departmentStoreId');
            payload.productId = fields.get('productId');
        }

        try {
            const url = editingItem
                ? `/api/furniture/${encodeURIComponent(editingItem.departmentStoreId)}/${encodeURIComponent(editingItem.productId)}`
                : '/api/furniture';
            const response = await fetch(url, {
                method: editingItem ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.error || `Unable to ${editingItem ? 'update' : 'add'} furniture.`);
            }

            setFormMode(null);
            setEditingItem(null);
            if (!editingItem) {
                setSearch('');
                setPage(1);
            }
            setActionError('');
            setNotice(editingItem ? 'Furniture details updated.' : 'Furniture added successfully.');
            recordHistory(editingItem ? 'update' : 'add', {
                departmentStoreId: editingItem?.departmentStoreId || payload.departmentStoreId,
                productId: editingItem?.productId || payload.productId,
                brand: result.brand || editingItem?.brand,
                category: result.category || editingItem?.category
            });
            setReloadKey((key) => key + 1);
        } catch (saveError) {
            setFormError(saveError.message || `Unable to ${editingItem ? 'update' : 'add'} furniture.`);
        } finally {
            setSaving(false);
        }
    }

    async function handleDelete(item) {
        const key = `${item.departmentStoreId}-${item.productId}`;
        setDeletingKey(key);
        setActionError('');

        try {
            const response = await fetch(
                `/api/furniture/${encodeURIComponent(item.departmentStoreId)}/${encodeURIComponent(item.productId)}`,
                { method: 'DELETE' }
            );
            if (!response.ok) {
                const result = await response.json();
                throw new Error(result.error || 'Unable to delete furniture.');
            }

            setReloadKey((current) => current + 1);
            setNotice('Furniture record deleted.');
            recordHistory('delete', item);
        } catch (deleteError) {
            setActionError(deleteError.message || 'Unable to delete furniture.');
        } finally {
            setDeletingKey('');
        }
    }

    const inventoryTotal = furniture.reduce(
        (total, item) => total + (Number(item.inventory) || 0),
        0
    );
    const salesTotal = furniture.reduce(
        (total, item) => total + (Number(item.sales) || 0),
        0
    );
    const brandCount = new Set(
        furniture.map((item) => item.brand).filter(Boolean)
    ).size;

    return (
        <div className="page-wrapper">
            <input
                ref={importInputRef}
                type="file"
                accept=".csv,text/csv"
                className="visually-hidden"
                onChange={handleImportFile}
            />
            <div className="inventory-app">
                <aside className="sidebar" aria-label="Primary navigation">
                    <div className="sidebar-brand">
                        <span className="sidebar-mark" aria-hidden="true">F</span>
                        <div>
                            <strong>Furniture</strong>
                            <span>Data workspace</span>
                        </div>
                    </div>
                    <nav className="sidebar-nav">
                        <button
                            type="button"
                            className={`nav-item ${activeView === 'inventory' ? 'active' : ''}`}
                            aria-current={activeView === 'inventory' ? 'page' : undefined}
                            onClick={() => {
                                setActiveView('inventory');
                                window.setTimeout(() => {
                                    document.getElementById('inventory-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                }, 0);
                            }}
                        >
                            <span aria-hidden="true">▦</span>
                            Inventory
                        </button>
                        <button
                            type="button"
                            className={`nav-item ${activeView === 'reports' ? 'active' : ''}`}
                            aria-current={activeView === 'reports' ? 'page' : undefined}
                            onClick={() => {
                                setActiveView('reports');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                        >
                            <span aria-hidden="true">↗</span>
                            Reports
                        </button>
                        <button type="button" className="nav-item" onClick={openAddForm}>
                            <span aria-hidden="true">＋</span>
                            Add record
                        </button>
                    </nav>
                    <div className="sidebar-footer">
                        <span
                            className={`status-dot ${backendStatus}`}
                            aria-hidden="true"
                        ></span>
                        <div>
                            <strong>
                                {backendStatus === 'connected'
                                    ? 'MySQL connected'
                                    : backendStatus === 'checking'
                                        ? 'Checking database'
                                        : 'Backend offline'}
                            </strong>
                            <span>{backendStatus === 'connected' ? 'Changes synchronized' : 'Local preview only'}</span>
                        </div>
                    </div>
                </aside>
                <main className="main-content">
                    {activeView === 'reports' ? (
                        <section className="reports-view" aria-labelledby="reportsTitle">
                            <header className="reports-header">
                                <div>
                                    <p className="section-eyebrow">Activity log</p>
                                    <h1 id="reportsTitle" className="section-title">Reports</h1>
                                    <p className="inventory-count">
                                        {activityHistory.length} recorded changes
                                    </p>
                                </div>
                                <button type="button" className="action-button" onClick={() => {
                                    setActivityHistory([]);
                                    localStorage.removeItem('furnitureActivityHistory');
                                }}>
                                    Clear history
                                </button>
                            </header>

                            <div className="history-summary">
                                {[
                                    ['add', 'Added'],
                                    ['update', 'Updated'],
                                    ['delete', 'Deleted']
                                ].map(([action, label]) => (
                                    <article className="history-stat" key={action}>
                                        <span className={`history-stat-icon ${action}`} aria-hidden="true">
                                            {action === 'add' ? '+' : action === 'update' ? '↻' : '×'}
                                        </span>
                                        <div>
                                            <p>{label}</p>
                                            <strong>{activityHistory.filter((entry) => entry.action === action).length}</strong>
                                        </div>
                                    </article>
                                ))}
                            </div>

                            <div className="history-panel">
                                <div className="history-toolbar">
                                    <h2>Data activity</h2>
                                    <select
                                        className="history-filter"
                                        value={activityFilter}
                                        onChange={(event) => setActivityFilter(event.target.value)}
                                        aria-label="Filter activity history"
                                    >
                                        <option value="all">All activity</option>
                                        <option value="add">Added</option>
                                        <option value="update">Updated</option>
                                        <option value="delete">Deleted</option>
                                    </select>
                                </div>

                                <div className="history-list">
                                    {activityHistory
                                        .filter((entry) => activityFilter === 'all' || entry.action === activityFilter)
                                        .map((entry) => (
                                            <article className="history-row" key={entry.id}>
                                                <span className={`history-action-icon ${entry.action}`} aria-hidden="true">
                                                    {entry.action === 'add' ? '+' : entry.action === 'update' ? '↻' : '×'}
                                                </span>
                                                <div className="history-record">
                                                    <strong>
                                                        {entry.action === 'add'
                                                            ? 'Furniture added'
                                                            : entry.action === 'update'
                                                                ? 'Furniture updated'
                                                                : 'Furniture deleted'}
                                                    </strong>
                                                    <span>{entry.item}{entry.details ? ` · ${entry.details}` : ''}</span>
                                                </div>
                                                <time dateTime={entry.timestamp}>
                                                    {new Intl.DateTimeFormat(undefined, {
                                                        dateStyle: 'medium',
                                                        timeStyle: 'short'
                                                    }).format(new Date(entry.timestamp))}
                                                </time>
                                            </article>
                                        ))}
                                    {activityHistory.filter((entry) => activityFilter === 'all' || entry.action === activityFilter).length === 0 && (
                                        <div className="history-empty">
                                            <strong>No activity yet</strong>
                                            <span>Add, update, or delete a furniture record to create history.</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </section>
                    ) : (
                        <>
                    <header className="topbar">
                        <div>
                            <p className="section-eyebrow">Inventory overview</p>
                            <h1 className="section-title">Furniture inventory</h1>
                            <p className="inventory-count">
                                {loading ? 'Loading inventory…' : `${filteredFurniture.length} records shown`}
                            </p>
                        </div>
                        <div className="topbar-actions">
                            <button
                                type="button"
                                className="action-button"
                                onClick={openImportPicker}
                            >
                                <span aria-hidden="true">⇧</span>
                                Import record
                            </button>
                            <button
                                type="button"
                                className="icon-button"
                                onClick={() => setReloadKey((key) => key + 1)}
                                disabled={loading}
                                aria-label="Refresh inventory"
                                title="Refresh inventory"
                            >
                                <span aria-hidden="true">↻</span>
                            </button>
                        </div>
                    </header>

                    <section id="inventory-summary" className="overview-grid" aria-label="Inventory summary">
                        <article className="summary-card">
                            <div className="summary-icon peach" aria-hidden="true">▦</div>
                            <div>
                                <p>Total items</p>
                                <strong>{formatNumber(furniture.length)}</strong>
                                <span>Inventory records</span>
                            </div>
                        </article>
                        <article className="summary-card">
                            <div className="summary-icon blue" aria-hidden="true">◫</div>
                            <div>
                                <p>Stock available</p>
                                <strong>{formatNumber(inventoryTotal)}</strong>
                                <span>Units in inventory</span>
                            </div>
                        </article>
                        <article className="summary-card">
                            <div className="summary-icon green" aria-hidden="true">◎</div>
                            <div>
                                <p>Total sales</p>
                                <strong>{formatNumber(salesTotal)}</strong>
                                <span>Completed units</span>
                            </div>
                        </article>
                        <article className="summary-card">
                            <div className="summary-icon lilac" aria-hidden="true">◆</div>
                            <div>
                                <p>Brands</p>
                                <strong>{formatNumber(brandCount)}</strong>
                                <span>Active brands</span>
                            </div>
                        </article>
                    </section>

                    <section className="table-toolbar" aria-label="Inventory controls">
                        <label className="search-box">
                            <span className="search-icon" aria-hidden="true">⌕</span>
                            <input
                                type="search"
                                className="search-input"
                                placeholder="Search store, product, brand..."
                                value={search}
                                onChange={updateSearch}
                                aria-label="Search furniture inventory"
                            />
                        </label>
                        {search && (
                            <button type="button" className="clear-search" onClick={() => {
                                setSearch('');
                                setPage(1);
                            }}>
                                Clear
                            </button>
                        )}
                    </section>

                    {actionError && <p className="action-error" role="alert">{actionError}</p>}
                    {notice && (
                        <div className="notice" role="status">
                            <span aria-hidden="true">✓</span>
                            {notice}
                            <button type="button" onClick={() => setNotice('')} aria-label="Dismiss">×</button>
                        </div>
                    )}

                    {!loading && (
                        <nav className="pagination pagination-top" aria-label="Inventory pages">
                            <button
                                type="button"
                                className="page-button"
                                aria-label="First page"
                                disabled={page === 1}
                                onClick={() => setPage(1)}
                            >
                                «
                            </button>
                            <button
                                type="button"
                                className="page-button"
                                aria-label="Previous page"
                                disabled={page === 1}
                                onClick={() => setPage((current) => Math.max(1, current - 1))}
                            >
                                ‹
                            </button>
                            {visiblePageNumbers.map((pageNumber) => (
                                <button
                                    type="button"
                                    className={`page-number ${pageNumber === page ? 'active' : ''}`}
                                    aria-label={`Page ${pageNumber}`}
                                    aria-current={pageNumber === page ? 'page' : undefined}
                                    onClick={() => setPage(pageNumber)}
                                    key={pageNumber}
                                >
                                    {pageNumber}
                                </button>
                            ))}
                            <button
                                type="button"
                                className="page-button"
                                aria-label="Next page"
                                disabled={page === totalPages}
                                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                            >
                                ›
                            </button>
                            <button
                                type="button"
                                className="page-button"
                                aria-label="Last page"
                                disabled={page === totalPages}
                                onClick={() => setPage(totalPages)}
                            >
                                »
                            </button>
                            <span className="page-indicator">
                                Page {page} of {totalPages}
                            </span>
                        </nav>
                    )}

                    <section id="inventory-table" className="table-section" aria-label="Furniture inventory">
                        <div className="table-wrapper">
                            <table className="inventory-table">
                                <thead>
                                    <tr>
                                        <th>Store / Product</th>
                                        <th>Brand</th>
                                        <th>Category</th>
                                        <th>Material</th>
                                        <th>Color</th>
                                        <th>Inventory</th>
                                        <th>Cost</th>
                                        <th>Price</th>
                                        <th>Sales</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {loading && (
                                        <tr>
                                            <td colSpan="10" className="empty-state" role="status">
                                                Loading inventory…
                                            </td>
                                        </tr>
                                    )}
                                    {!loading && error && (
                                        <tr>
                                            <td colSpan="10" className="empty-state error-state" role="alert">
                                                {error} Check the API and MySQL connection, then refresh.
                                            </td>
                                        </tr>
                                    )}
                                    {!loading && !error && visibleFurniture.length === 0 && (
                                        <tr>
                                            <td colSpan="10" className="empty-state">
                                                {search ? 'No matching furniture found.' : 'No furniture records found.'}
                                            </td>
                                        </tr>
                                    )}
                                    {!loading && !error && visibleFurniture.map((item) => {
                                        const key = `${item.departmentStoreId}-${item.productId}`;
                                        const isEditing = editingKey === key;
                                        return (
                                            <tr key={key} className={isEditing ? 'editing-row' : ''}>
                                                <td>{item.departmentStoreId} / {item.productId}</td>
                                                {isEditing ? (
                                                    <>
                                                        <td>
                                                            <select
                                                                className="inline-control"
                                                                value={editDraft?.brandId || ''}
                                                                onChange={(event) => setEditDraft((draft) => ({ ...draft, brandId: event.target.value }))}
                                                            >
                                                                {formOptions?.brands?.map((option) => (
                                                                    <option key={option.id} value={option.id}>{option.name}</option>
                                                                ))}
                                                            </select>
                                                        </td>
                                                        <td>
                                                            <select
                                                                className="inline-control"
                                                                value={editDraft?.categoryId || ''}
                                                                onChange={(event) => setEditDraft((draft) => ({ ...draft, categoryId: event.target.value }))}
                                                            >
                                                                {formOptions?.categories?.map((option) => (
                                                                    <option key={option.id} value={option.id}>{option.name}</option>
                                                                ))}
                                                            </select>
                                                        </td>
                                                        <td>
                                                            <select
                                                                className="inline-control"
                                                                value={editDraft?.materialId || ''}
                                                                onChange={(event) => setEditDraft((draft) => ({ ...draft, materialId: event.target.value }))}
                                                            >
                                                                {formOptions?.materials?.map((option) => (
                                                                    <option key={option.id} value={option.id}>{option.name}</option>
                                                                ))}
                                                            </select>
                                                        </td>
                                                        <td>
                                                            <select
                                                                className="inline-control"
                                                                value={editDraft?.colorId || ''}
                                                                onChange={(event) => setEditDraft((draft) => ({ ...draft, colorId: event.target.value }))}
                                                            >
                                                                {formOptions?.colors?.map((option) => (
                                                                    <option key={option.id} value={option.id}>{option.name}</option>
                                                                ))}
                                                            </select>
                                                        </td>
                                                        {[
                                                            ['inventory', '0'],
                                                            ['cost', '0.01'],
                                                            ['price', '0.01'],
                                                            ['sales', '0']
                                                        ].map(([field, step]) => (
                                                            <td key={field}>
                                                                <input
                                                                    className="inline-control inline-number"
                                                                    type="number"
                                                                    min="0"
                                                                    step={step}
                                                                    value={editDraft?.[field] ?? ''}
                                                                    onChange={(event) => setEditDraft((draft) => ({ ...draft, [field]: event.target.value }))}
                                                                />
                                                            </td>
                                                        ))}
                                                    </>
                                                ) : (
                                                    <>
                                                        <td>{item.brand}</td>
                                                        <td>{item.category}</td>
                                                        <td>{item.material}</td>
                                                        <td>{item.color}</td>
                                                        <td>{formatNumber(item.inventory)}</td>
                                                        <td>{formatNumber(item.cost, 2)}</td>
                                                        <td>{formatNumber(item.price, 2)}</td>
                                                        <td>{formatNumber(item.sales)}</td>
                                                    </>
                                                )}
                                                <td>
                                                    <div className="table-action-buttons">
                                                        {isEditing ? (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    className="table-save-button"
                                                                    disabled={editSaving}
                                                                    onClick={() => saveInlineEdit(item)}
                                                                >
                                                                    {editSaving ? 'Saving…' : 'Save'}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="table-edit-button"
                                                                    disabled={editSaving}
                                                                    onClick={cancelInlineEdit}
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    className="table-edit-button"
                                                                    aria-label={`Edit ${item.departmentStoreId} / ${item.productId}`}
                                                                    onClick={() => openEditForm(item)}
                                                                >
                                                                    Edit
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="table-delete-button"
                                                                    aria-label={`Delete ${item.departmentStoreId} / ${item.productId}`}
                                                                    disabled={deletingKey === key}
                                                                    onClick={() => handleDelete(item)}
                                                                >
                                                                    {deletingKey === key ? 'Deleting…' : 'Delete'}
                                                                </button>
                                                            </>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    </>
                    )}
                    {importModalOpen && (
                        <div
                            className="modal-overlay show"
                            onClick={(event) => {
                                if (event.target === event.currentTarget && !importing) setImportModalOpen(false);
                            }}
                        >
                            <section
                                className="modal-card import-modal"
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="importTitle"
                            >
                                <header className="modal-header">
                                    <div>
                                        <p className="section-eyebrow">CSV file</p>
                                        <h2 id="importTitle">Import furniture records</h2>
                                    </div>
                                    <button
                                        type="button"
                                        className="modal-close"
                                        disabled={importing}
                                        aria-label="Close import"
                                        onClick={() => setImportModalOpen(false)}
                                    >
                                        ×
                                    </button>
                                </header>

                                {importFileName && (
                                    <div className="import-file">
                                        <span aria-hidden="true">▤</span>
                                        <div>
                                            <strong>{importFileName}</strong>
                                            <p>{importPreview.length} records detected</p>
                                        </div>
                                    </div>
                                )}

                                {importError && <p className="form-error" role="alert">{importError}</p>}

                                {importPreview.length > 0 && (
                                    <div className="import-preview">
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th>Store / Product</th>
                                                    <th>Brand</th>
                                                    <th>Category</th>
                                                    <th>Inventory</th>
                                                    <th>Cost</th>
                                                    <th>Price</th>
                                                    <th>Sales</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {importPreview.slice(0, 5).map((row, index) => (
                                                    <tr key={`${row.departmentStoreId}-${row.productId}-${index}`}>
                                                        <td>{row.departmentStoreId} / {row.productId}</td>
                                                        <td>{row.brand || '—'}</td>
                                                        <td>{row.category || '—'}</td>
                                                        <td>{row.inventory}</td>
                                                        <td>{row.cost}</td>
                                                        <td>{row.price}</td>
                                                        <td>{row.sales}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}

                                <div className="form-actions">
                                    <button
                                        type="button"
                                        className="action-button"
                                        disabled={importing}
                                        onClick={() => setImportModalOpen(false)}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        className="action-button primary-action"
                                        disabled={importing || importPreview.length === 0}
                                        onClick={submitImport}
                                    >
                                        {importing ? 'Importing…' : `Import ${importPreview.length} records`}
                                    </button>
                                </div>
                            </section>
                        </div>
                    )}
                    {formMode && (
                        <div
                            className="modal-overlay show"
                            onClick={(event) => {
                                if (event.target === event.currentTarget && !saving) setFormMode(null);
                            }}
                        >
                            <section
                                className="modal-card add-furniture-modal"
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="addFurnitureTitle"
                            >
                                <header className="modal-header">
                                    <h2 id="addFurnitureTitle">
                                        {editingItem ? 'Update furniture' : 'Add furniture'}
                                    </h2>
                                    <button
                                        type="button"
                                        className="modal-close"
                                        aria-label="Close"
                                        disabled={saving}
                                        onClick={() => setFormMode(null)}
                                    >
                                        ×
                                    </button>
                                </header>

                                {optionsLoading && <p role="status">Loading form options…</p>}
                                {!optionsLoading && optionsError && (
                                    <div className="form-error" role="alert">
                                        <p>{optionsError}</p>
                                        <button
                                            type="button"
                                            className="action-button"
                                            onClick={() => openForm(formMode, editingItem)}
                                        >
                                            Retry
                                        </button>
                                    </div>
                                )}
                                {!optionsLoading && formOptions && (
                                    <form className="inventory-form" onSubmit={handleFormSubmit}>
                                        <p className="form-help">
                                            {editingItem
                                                ? `Editing ${editingItem.departmentStoreId} / ${editingItem.productId}. The store/product IDs cannot be changed.`
                                                : 'Store/product IDs must be unique together and use formats D001 and P001.'}
                                        </p>
                                        <div className="form-grid">
                                            {!editingItem && (
                                                <>
                                                    <div className="form-group">
                                                        <label htmlFor="departmentStoreId">Department store ID</label>
                                                        <input
                                                            id="departmentStoreId"
                                                            name="departmentStoreId"
                                                            required
                                                            maxLength="4"
                                                            pattern="D[0-9]{3}"
                                                            placeholder="D201"
                                                            title="Use D followed by three digits, for example D201."
                                                        />
                                                    </div>
                                                    <div className="form-group">
                                                        <label htmlFor="productId">Product ID</label>
                                                        <input
                                                            id="productId"
                                                            name="productId"
                                                            required
                                                            maxLength="4"
                                                            pattern="P[0-9]{3}"
                                                            placeholder="P201"
                                                            title="Use P followed by three digits, for example P201."
                                                        />
                                                    </div>
                                                </>
                                            )}
                                            {[
                                                ['brandId', 'Brand', formOptions.brands],
                                                ['categoryId', 'Category', formOptions.categories],
                                                ['materialId', 'Material', formOptions.materials],
                                                ['colorId', 'Color', formOptions.colors]
                                            ].map(([name, label, options]) => (
                                                <div className="form-group" key={name}>
                                                    <label htmlFor={name}>{label}</label>
                                                    <select
                                                        id={name}
                                                        name={name}
                                                        required
                                                        defaultValue={editingItem?.[name] ?? ''}
                                                    >
                                                        <option value="" disabled>Select {label.toLowerCase()}</option>
                                                        {options.map((option) => (
                                                            <option value={option.id} key={option.id}>
                                                                {option.id} - {option.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            ))}
                                            <div className="form-group">
                                                <label htmlFor="inventory">Inventory</label>
                                                <input
                                                    id="inventory"
                                                    name="inventory"
                                                    type="number"
                                                    min="0"
                                                    max="2147483647"
                                                    step="1"
                                                    required
                                                    defaultValue={editingItem?.inventory ?? ''}
                                                />
                                            </div>
                                            <div className="form-group">
                                                <label htmlFor="cost">Cost</label>
                                                <input
                                                    id="cost"
                                                    name="cost"
                                                    type="number"
                                                    min="0"
                                                    max="99999999.99"
                                                    step="0.01"
                                                    required
                                                    defaultValue={editingItem?.cost ?? ''}
                                                />
                                            </div>
                                            <div className="form-group">
                                                <label htmlFor="price">Price</label>
                                                <input
                                                    id="price"
                                                    name="price"
                                                    type="number"
                                                    min="0"
                                                    max="99999999.99"
                                                    step="0.01"
                                                    required
                                                    defaultValue={editingItem?.price ?? ''}
                                                />
                                            </div>
                                            <div className="form-group">
                                                <label htmlFor="sales">Sales</label>
                                                <input
                                                    id="sales"
                                                    name="sales"
                                                    type="number"
                                                    min="0"
                                                    max="2147483647"
                                                    step="1"
                                                    required
                                                    defaultValue={editingItem?.sales ?? 0}
                                                />
                                            </div>
                                        </div>
                                        {formError && <p className="form-error" role="alert">{formError}</p>}
                                        <div className="form-actions">
                                            <button
                                                type="button"
                                                className="action-button"
                                                disabled={saving}
                                                onClick={() => setFormMode(null)}
                                            >
                                                Cancel
                                            </button>
                                            <button type="submit" className="action-button primary-action" disabled={saving}>
                                                {saving ? 'Saving…' : editingItem ? 'Save changes' : 'Add furniture'}
                                            </button>
                                        </div>
                                    </form>
                                )}
                            </section>
                        </div>
                    )}
                </main>
            </div>
        </div>
    );
}
