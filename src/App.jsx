import React, { useEffect, useMemo, useState } from 'react';

const ROWS_PER_PAGE = 8;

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

    function updateSearch(event) {
        setSearch(event.target.value);
        setPage(1);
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
                            className="nav-item"
                            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                        >
                            <span aria-hidden="true">⌂</span>
                            Overview
                        </button>
                        <button type="button" className="nav-item active" aria-current="page" onClick={() => {
                            document.getElementById('inventory-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}>
                            <span aria-hidden="true">▦</span>
                            Inventory
                        </button>
                        <button type="button" className="nav-item" onClick={() => {
                            document.getElementById('inventory-summary')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}>
                            <span aria-hidden="true">↗</span>
                            Reports
                        </button>
                        <button type="button" className="nav-item" onClick={openAddForm}>
                            <span aria-hidden="true">＋</span>
                            Add record
                        </button>
                    </nav>
                    <div className="sidebar-footer">
                        <span className="status-dot" aria-hidden="true"></span>
                        <div>
                            <strong>System ready</strong>
                            <span>Local workspace</span>
                        </div>
                    </div>
                </aside>
                <main className="main-content">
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
                                onClick={openAddForm}
                            >
                                <span aria-hidden="true">+</span>
                                Add furniture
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

                    {!loading && !error && (
                        <nav className="pagination" aria-label="Inventory pages">
                            <button
                                type="button"
                                className="page-button"
                                aria-label="Previous page"
                                disabled={page === 1}
                                onClick={() => setPage((current) => Math.max(1, current - 1))}
                            >
                                ‹
                            </button>
                            <span className="page-indicator">
                                Page {page} of {totalPages}
                            </span>
                            <button
                                type="button"
                                className="page-button"
                                aria-label="Next page"
                                disabled={page === totalPages}
                                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                            >
                                ›
                            </button>
                        </nav>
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
